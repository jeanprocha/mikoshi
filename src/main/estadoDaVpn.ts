/**
 * O estado da VPN do projeto, só para LER (decisão do Jean, 2026-10-26, bloco 4 do checklist).
 *
 * Caso real (21/10): a Arquiteta disse "a VPN só o Jean liga" sem saber que estava ligada — não havia onde olhar. A
 * mikoshi-web descobre o estado pelo script (`vpn-openvpn3.sh <perfil> estado`, `vpn.sh estado`); aqui a leitura é
 * mais direta e NUNCA passa por um script que sobe ou derruba: o `openvpn3 sessions-list` (lista as sessões do usuário)
 * e, para a snx-rs, a existência da interface `snx-tun` (o mesmo teste do `vpn.sh estado`).
 *
 * REGRA ABSOLUTA: nada aqui chama `vpn-rein`, `vpn.sh`, `vpn-openvpn3.sh`, `openvpn3 session-start` ou `disconnect`, nem
 * `sudo`. Derrubar a VPN da REIN na VPS já derrubou a rede inteira dela (23/10). Os comandos que esta leitura roda são
 * os quatro da lista `COMANDOS_DE_LEITURA`, e o teste confere que nenhum outro é chamado.
 *
 * "Até quando": o desligamento automático das duas VPNs é uma unidade do systemd (`mikoshi-vpn-morto` na snx-rs). Para
 * o openvpn3 o nome da unidade vem do script, que não está neste repositório; a leitura procura QUALQUER timer com
 * "vpn" no nome e, se não achar, diz que não achou (pode não haver limite).
 */
import { execFileSync } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

/** Lê a saída de um comando de leitura; `null` quando não rodou (comando ausente, erro, tempo). Só o teste troca. */
export type LeitorDeComando = (cmd: string, args: string[]) => string | null

/** Tudo o que esta leitura executa, e nada mais. */
export const COMANDOS_DE_LEITURA: readonly string[] = ['openvpn3 sessions-list', 'ip -o link show', 'systemctl list-timers --all --no-pager --no-legend', 'systemctl --user list-timers --all --no-pager --no-legend']

export type EstadoDaVpn =
  | { tipo: 'nenhuma'; apelido: string }
  | { tipo: 'invalida'; apelido: string; motivo: string }
  | {
      tipo: 'openvpn3' | 'snx-rs'
      apelido: string
      perfil?: string
      estado: 'ligada' | 'desligada' | 'subindo' | 'desconhecido'
      detalhe?: string
      desde?: string
      ate?: string
      timer?: string
      limiteNaoEncontrado?: boolean
      semLimite?: boolean
      /** 13/12: o projeto liga a VPN quando a atividade abre (`ligarNaAtividade` na ficha). */
      ligaNaAbertura?: boolean
      /** 13/12: o Jean a desligou à mão com atividade viva; nada a religa sozinho até ele religar ou a atividade acabar. */
      desligadaAMao?: { quando: string | null; atividades: string[] }
    }

/** O nome da unidade do desligamento automático que `vpn-openvpn3.sh` arma (a mesma conta do script). */
export const unidadeDoOpenvpn3 = (perfil: string): string => `vpn-${perfil.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-limite`

/**
 * A marca que o `vpn-openvpn3.sh subir` com `VPN_LIMITE=0` grava: a VPN da atividade, sem timer, que cai no fim da atividade
 * (decisão do Jean, 09/11; ponte/ambiente.mjs `garantirVpnDaAtividade`).
 */
export const marcaSemLimite = (home: string, perfil: string): string => join(home, '.cache', `${unidadeDoOpenvpn3(perfil)}.sem-limite`)

const PERFIL_VALIDO = /^[A-Za-z0-9._-]{1,40}$/
/** Projetos de antes das fichas de VPN continuam na VPN que sempre usaram (como em `ponte/ambiente.mjs`). */
const LEGADO_SNX = new Set(['dkt'])

/**
 * A marca que o `vpn.sh subir-atividade` grava: a snx-rs de pé é a VPN de uma atividade (06/12; o mesmo caminho de `MARCA_ATIVIDADE` no
 * script e de `MARCA_SNX` em ponte/ambiente.mjs). Só o teste troca.
 */
export const marcaDaSnx = (): string => process.env.AMBIENTE_MARCA_SNX || '/run/mikoshi-vpn-snx.atividade'

/**
 * A plataforma tem VPN para cuidar neste projeto? A ficha da tela Rede, ou o projeto de antes das fichas (a DKT, na snx-rs). Quem liga e
 * derruba a VPN da atividade pergunta isto antes de carregar o `ambiente.mjs`: só "a ficha existe" deixava a DKT sem ficha de fora.
 */
export const projetoPodeTerVpn = (pastaDosAcessos: string, apelido: string): boolean => existsSync(join(pastaDosAcessos, apelido, 'vpn', 'config.json')) || LEGADO_SNX.has(apelido)

/** O caminho da marca "desligada à mão": o mesmo de `marcaDesligadaAMao` em ponte/ambiente.mjs e do `console-banco.ts` da web. */
export const marcaDesligadaAMao = (home: string, tipo: 'openvpn3' | 'snx-rs', perfil?: string): string =>
  join(home, '.cache', `mikoshi-vpn-${tipo === 'openvpn3' ? `openvpn3-${(perfil ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '-')}` : 'snx-rs'}.desligada-a-mao.json`)

const SLUG_VALIDO = /^[a-z0-9][a-z0-9._-]{0,200}$/i

/** A marca de desligada à mão que ainda vale: só as atividades dela que seguem vivas (a mesma regra de ponte/ambiente.mjs). */
function lerDesligadaAMao(home: string, tipo: 'openvpn3' | 'snx-rs', perfil?: string): { quando: string | null; atividades: string[] } | undefined {
  try {
    const m = JSON.parse(readFileSync(marcaDesligadaAMao(home, tipo, perfil), 'utf8')) as { quando?: unknown; atividades?: Array<{ slug?: unknown }> }
    const vivas = (Array.isArray(m?.atividades) ? m.atividades : [])
      .map((a) => a?.slug)
      .filter((slug): slug is string => {
        if (typeof slug !== 'string' || !SLUG_VALIDO.test(slug)) return false
        try {
          const a = JSON.parse(readFileSync(join(home, 'atividades', slug, 'atividade.json'), 'utf8')) as { estado?: string }
          return !['registrada', 'concluida', 'cancelada'].includes(String(a?.estado))
        } catch {
          return false
        }
      })
    return vivas.length ? { quando: typeof m.quando === 'string' ? m.quando : null, atividades: vivas } : undefined
  } catch {
    return undefined
  }
}

export function lerEstadoDaVpn(home: string, apelido: string, ler: LeitorDeComando): EstadoDaVpn {
  const e = lerEstadoCru(home, apelido, ler)
  if (e.tipo !== 'openvpn3' && e.tipo !== 'snx-rs') return e
  // 13/12: a opção do projeto e a marca do Jean entram no estado — é por elas que a Arquiteta sabe se a VPN volta sozinha.
  let ligaNaAbertura = false
  try {
    ligaNaAbertura = (JSON.parse(readFileSync(join(home, 'acessos', apelido, 'vpn', 'config.json'), 'utf8')) as { ligarNaAtividade?: unknown })?.ligarNaAtividade === true
  } catch {
    // sem ficha (a DKT de antes das fichas): a opção não existe
  }
  const aMao = e.estado === 'ligada' ? undefined : lerDesligadaAMao(home, e.tipo, e.perfil)
  return { ...e, ...(ligaNaAbertura ? { ligaNaAbertura } : {}), ...(aMao ? { desligadaAMao: aMao } : {}) }
}

function lerEstadoCru(home: string, apelido: string, ler: LeitorDeComando): EstadoDaVpn {
  const arq = join(home, 'acessos', apelido, 'vpn', 'config.json')
  let tipo: string
  let perfil: string | undefined
  if (!existsSync(arq)) {
    tipo = LEGADO_SNX.has(apelido) ? 'snx-rs' : 'nenhuma'
  } else {
    try {
      const cfg = JSON.parse(readFileSync(arq, 'utf8')) as { tipo?: unknown; perfil?: unknown }
      tipo = String(cfg?.tipo)
      if (tipo === 'openvpn3') {
        if (typeof cfg.perfil !== 'string' || !PERFIL_VALIDO.test(cfg.perfil)) return { tipo: 'invalida', apelido, motivo: 'a ficha de VPN é openvpn3 sem um perfil válido' }
        perfil = cfg.perfil
      } else if (tipo !== 'nenhuma' && tipo !== 'snx-rs') {
        return { tipo: 'invalida', apelido, motivo: `a ficha de VPN tem um tipo desconhecido: ${JSON.stringify(cfg?.tipo)}` }
      }
    } catch {
      return { tipo: 'invalida', apelido, motivo: 'a ficha de VPN (vpn/config.json) não é um JSON válido' }
    }
  }
  if (tipo === 'nenhuma') return { tipo: 'nenhuma', apelido }
  return tipo === 'openvpn3' ? estadoDoOpenvpn3(apelido, perfil!, ler, home) : estadoDaSnx(apelido, ler)
}

/** O horário que o `openvpn3` imprime ("Sun Oct 25 06:53:00 2026") é o do relógio desta máquina, o mesmo do processo. */
const paraIso = (texto: string): string | undefined => {
  const t = Date.parse(texto)
  return Number.isNaN(t) ? undefined : new Date(t).toISOString()
}

function estadoDoOpenvpn3(apelido: string, perfil: string, ler: LeitorDeComando, home: string): EstadoDaVpn {
  const saida = ler('openvpn3', ['sessions-list'])
  if (saida === null) return { tipo: 'openvpn3', apelido, perfil, estado: 'desconhecido', detalhe: 'não consegui rodar `openvpn3 sessions-list`' }
  // Uma sessão por bloco, separado por uma linha de traços.
  const blocos = saida.split(/^-{10,}\s*$/m)
  for (const bloco of blocos) {
    const campo = (nome: string) => new RegExp(`^\\s*${nome}:\\s*(.+?)\\s*$`, 'm').exec(bloco)?.[1]
    const config = campo('Config name')?.split(/\s+/)[0]
    if (config !== perfil) continue
    const status = campo('Status') ?? ''
    const ligada = /Client connected/i.test(status)
    const desde = paraIso((campo('Created') ?? '').replace(/\s+PID:.*$/, ''))
    return {
      tipo: 'openvpn3',
      apelido,
      perfil,
      estado: ligada ? 'ligada' : 'subindo',
      detalhe: status || undefined,
      desde,
      ...(existsSync(marcaSemLimite(home, perfil)) ? { semLimite: true } : limiteDeDesligamento(ler, `${unidadeDoOpenvpn3(perfil)}.timer`))
    }
  }
  return { tipo: 'openvpn3', apelido, perfil, estado: 'desligada' }
}

function estadoDaSnx(apelido: string, ler: LeitorDeComando): EstadoDaVpn {
  const links = ler('ip', ['-o', 'link', 'show'])
  if (links === null) return { tipo: 'snx-rs', apelido, estado: 'desconhecido', detalhe: 'não consegui rodar `ip -o link show`' }
  if (!/snx-tun:/.test(links)) return { tipo: 'snx-rs', apelido, estado: 'desligada' }
  // Com a marca, o timer que existe é a rede de segurança de 12 h: mostrá-lo faria a Arquiteta tratar um prazo que não é o da atividade.
  return { tipo: 'snx-rs', apelido, estado: 'ligada', ...(existsSync(marcaDaSnx()) ? { semLimite: true } : limiteDeDesligamento(ler, 'mikoshi-vpn-morto.timer')) }
}

/**
 * O desligamento automático: o primeiro timer do systemd com "vpn" no nome. A linha de `list-timers --no-legend` começa
 * pelo próximo disparo ("Sun 2026-10-25 20:32:18 UTC"). Sem timer: o limite não foi encontrado (não é erro).
 */
function limiteDeDesligamento(ler: LeitorDeComando, unidade: string): { ate?: string; timer?: string; limiteNaoEncontrado?: boolean } {
  const saidas = [ler('systemctl', ['list-timers', '--all', '--no-pager', '--no-legend']), ler('systemctl', ['--user', 'list-timers', '--all', '--no-pager', '--no-legend'])]
  for (const saida of saidas) {
    for (const linha of (saida ?? '').split('\n')) {
      // Só o timer DESTA VPN (09/11): qualquer timer com "vpn" no nome pegava o homem-morto da snx-rs do DKT, que o vigia
      // rearma a cada 5 min — a Arquiteta leu "o horário anda a cada leitura" e pediu ao Jean, três vezes, que desligasse
      // um timer da REIN que já estava desligado.
      if (!linha.includes(unidade)) continue
      const m = /^\s*\w{3}\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s+(\w+)/.exec(linha)
      if (!m) continue
      const t = Date.parse(`${m[1]}T${m[2]}${m[3] === 'UTC' || m[3] === 'GMT' ? 'Z' : ''}`)
      if (!Number.isNaN(t)) return { ate: new Date(t).toISOString(), timer: /(\S+\.timer)/.exec(linha)?.[1] }
    }
  }
  return { limiteNaoEncontrado: true }
}

const hora = (iso: string): string =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date(iso)).replace(',', '')

/** A linha que a Arquiteta lê no `estado_da_atividade`. */
export function textoDoEstadoDaVpn(e: EstadoDaVpn): string {
  // Decisão do Jean (09/11): a VPN é do projeto e os agentes têm autonomia para ligá-la — pela plataforma, nunca por comando.
  const aviso =
    'Você só LÊ este estado. A VPN é da plataforma: numa atividade viva, as ferramentas de ambiente e o preview com "vpn" ligam a VPN sozinhos, sem timer, e ela cai no fim da atividade. Nunca peça ao Jean para ligar a VPN nem para desligar timer.'
  if (e.tipo === 'nenhuma') return `VPN do projeto: o projeto ${e.apelido} não usa VPN.`
  if (e.tipo === 'invalida') return `VPN do projeto: ficha inválida — ${e.motivo}. ${aviso}`
  const nome = e.tipo === 'openvpn3' ? `openvpn3, perfil ${e.perfil}` : 'snx-rs'
  // 13/12: o Jean desligou à mão, confirmando, com a atividade viva. É a única hora em que pedir a VPN a ele é o caminho certo.
  if (e.desligadaAMao && e.estado !== 'ligada')
    return (
      `VPN do projeto (${nome}): DESLIGADA À MÃO pelo Jean${e.desligadaAMao.quando ? ` às ${hora(e.desligadaAMao.quando)}` : ''}, com a atividade ${e.desligadaAMao.atividades.join(', ')} viva. ` +
      'Nada a religa sozinho até ele religar (botão VPN da web ou ligar_vpn) ou a atividade acabar: as ferramentas que precisam dela vão recusar. ' +
      'Se o trabalho precisa da VPN, diga a ele para que precisa e espere ele religar; não tente contornar.'
    )
  // 13/12: no projeto com a opção, a VPN sobe quando a atividade abre e o vigia a religa se cair.
  const naAbertura = e.ligaNaAbertura ? ' Neste projeto ela sobe quando a atividade abre e, se cair, o vigia de 5 min a religa.' : ''
  if (e.estado === 'desconhecido') return `VPN do projeto (${nome}): não consegui ler o estado — ${e.detalhe ?? 'sem detalhe'}. Não afirme que está ligada nem desligada.${naAbertura} ${aviso}`
  if (e.estado === 'desligada') return `VPN do projeto (${nome}): DESLIGADA agora. As ferramentas de ambiente a sobem sozinhas quando precisam.${naAbertura} ${aviso}`
  const desde = e.desde ? `, desde ${hora(e.desde)}` : ''
  // Na snx-rs a VPN da atividade ainda tem a rede de segurança de 12 h: "sem desligamento automático" seria falso para ela.
  const daAtividade = e.tipo === 'snx-rs' ? ', é a VPN da atividade: fica de pé até o fim dela' : ', sem desligamento automático (a VPN da atividade: cai no fim dela)'
  const ate = e.semLimite ? daAtividade : e.ate ? `, o desligamento automático dispara às ${hora(e.ate)}${e.timer ? ` (timer ${e.timer})` : ''}` : e.limiteNaoEncontrado ? ', limite de tempo: não encontrei timer de desligamento' : ''
  return `VPN do projeto (${nome}): ${e.estado === 'ligada' ? 'LIGADA' : `SUBINDO (${e.detalhe ?? 'sem detalhe'})`}${desde}${ate}. Uma consulta ao ambiente a deixa como está.${naAbertura} ${aviso}`
}

/** O leitor de verdade: roda o comando de leitura, com tempo curto, e devolve a saída (ou `null`). */
export function leitorDeComandoReal(): LeitorDeComando {
  return (cmd, args) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch {
      return null
    }
  }
}
