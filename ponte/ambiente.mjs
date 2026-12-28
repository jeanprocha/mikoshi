#!/usr/bin/env node
/**
 * A ponte dos TRÊS AMBIENTES do DKT (docs/G8.8-AMBIENTE-DKT.md,
 * docs/G8.8-LEVANTAMENTO.md — Fase 3 do plano G.8.8a).
 *
 * Um só caminho para homologação/produção: este arquivo é a ÚNICA coisa que
 * sobe VPN, faz SSH nos servidores do DKT e consulta o banco deles. Dois
 * pontos de entrada, uma implementação:
 *
 *  - a ferramenta `consultar_ambiente` da ARQUITETA (src/main/arquiteta.ts),
 *    que já roda dentro da VPS, importa as funções abaixo e chama em
 *    processo — sem SSH nenhum, ela já está na máquina certa;
 *  - a ferramenta homônima da Mikoshi LOCAL (src/main/ferramentas.ts, via
 *    trabalho.ts) chama por `ssh mikoshi node ~/mikoshi-ponte/ambiente.mjs
 *    <pastaProjeto> <subcomando> ...` — o bloco de CLI no fim deste arquivo.
 *
 * Nunca roda direto contra homologação/produção sem passar por
 * `comandoRemotoPermitido`/`guardaSql` (de `ambientes.bundle.mjs`, gerado de
 * src/main/ambientes.ts por `npm run build:ponte`): a mesma guarda vale nos
 * dois pontos de entrada.
 *
 * NENHUM SEGREDO sai por stdout, stderr ou no JSON de retorno — nem a string
 * de conexão do banco. `.env.ambientes` é lido só pelo `consulta.php` (para o
 * SQL); a VPN não passa mais credencial nenhuma por aqui — desde a Fase 4 o
 * `/etc/snx-rs/dkt.conf` da VPS já tem usuário/senha embutidos (gerados uma
 * vez, fora deste caminho), então `vpn.sh subir` não recebe nada por STDIN.
 *
 * A REGRA DA FASE 4 (G.8.8a): a VPN não fica de pé — cada operação que
 * precisa alcançar homologação/produção sobe a VPN, faz UMA coisa, e
 * derruba, sempre (mesmo se a operação falhar). Se a VPN já estava de pé
 * quando a chamada começou (alguém subiu à mão), ela é deixada como estava —
 * quem subiu, derruba. Ver `comVpn` abaixo.
 *
 * A VPN É A DO PROJETO (2026-10-21). Nasceu só para o DKT, e até esta data
 * `comVpn` subia SEMPRE a VPN do DKT (`vpn.sh`, snx-rs), fosse qual fosse o
 * projeto: na REIN, cada consulta ligaria a rede errada. Agora a VPN vem da
 * ficha que a tela Conexão da mikoshi-web grava, `~/acessos/<apelido>/vpn/
 * config.json` (`{ tipo, perfil }`, sem segredo): `openvpn3` pelo
 * `~/acessos/bin/vpn-openvpn3.sh`, `snx-rs` pelo `vpn.sh`, `nenhuma` direto.
 * Sem ficha, só o DKT (anterior às fichas) continua na snx-rs; os outros não
 * sobem VPN nenhuma — nunca a de outro projeto.
 *
 * A VPN DA ATIVIDADE (09/11 para a openvpn3, 06/12 para a snx-rs da DKT): a regra
 * da Fase 4 vale FORA de atividade. Com uma atividade viva do projeto, a VPN
 * sobe na primeira operação e fica de pé até o fim da atividade
 * (`garantirVpnDaAtividade`, `vpnFimDaAtividade`, e o vigia de 5 min em
 * `fecharVpnsSemAtividade`). A DKT ficou de fora em 09/11 por decisão do Jean
 * ("o DKT mantém as regras de antes") e entrou em 06/12, também por decisão
 * dele: com o "sobe, opera, derruba" a prova de tela na homologação não se
 * sustentava.
 *
 * DENTRO DE UMA INSTÂNCIA DO EXECUTOR (`MIKOSHI_ACAO_BASE` no ambiente, 18/12): não há VPN, `segredos.env` nem ssh do cliente ali. `sql` e
 * `comando` (a LEITURA) pedem à VPS pelo canal de `ambiente-por-procuracao.mjs`, que roda a CLI deste mesmo arquivo lá e devolve o resultado;
 * o comando de ESCRITA (`comandoEscrita`, lote B3a) também vai à VPS, com o cartão do dono como autorização, e o lote B3b faz o mesmo com o envio de arquivos (`enviarParaAmbiente`), os dados de teste (`dadosDeTesteNaVps`) e o legado (`lerLegadoPelaVps`); o plano de publicação e o resto ainda recusam cedo (`recusaNaInstancia`). Fora da instância nada muda. A CLI no fim
 * IGNORA a variável de propósito: é ela que o executor chama na VPS, e um ambiente herdado não pode fazer a VPS pedir a si mesma.
 */
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { lerAmbientes, guardaSql, mascararSegredosNaSaida, comandoRemotoPermitido, comandoRemotoDeEscrita, caminhosRelativosDeEscrita, naInstancia, origemDoEnvioRelativaACasa, motivoDoDestinoDoEnvioNaInstancia, AMBIENTE_NOME_DO_EXECUTOR_OK, lerNomesDoAmbiente, ARQUIVO_NOMES_DO_AMBIENTE } from './ambientes.bundle.mjs'
import { pedirAoAmbientePelaVps, tamanhoDoPedidoEmBytes, PREFIXO_SEM_ACESSO_PELA_VPS, TETO_DO_PEDIDO_BYTES } from './ambiente-por-procuracao.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const VPN_SH = process.env.AMBIENTE_VPN_SH || join(AQUI, 'vpn.sh')
const CONSULTA_PHP = process.env.AMBIENTE_CONSULTA_PHP || join(AQUI, 'consulta.php')
/** As fichas de acesso (`~/acessos/<apelido>/`) e a lista de projetos da mikoshi-web — override só para teste. */
const ACESSOS = process.env.AMBIENTE_ACESSOS_DIR || join(homedir(), 'acessos')
const PROJETOS_JSON = process.env.AMBIENTE_PROJETOS_JSON || join(homedir(), 'mikoshi-web', 'projetos.json')
const OPENVPN3_SH = process.env.AMBIENTE_OPENVPN3_SH || join(ACESSOS, 'bin', 'vpn-openvpn3.sh')
/** O mesmo nome de perfil que a mikoshi-web aceita (`servidor/rede.ts`): vai para o argv do script. */
const PERFIL_VALIDO = /^[A-Za-z0-9._-]{1,40}$/
/** Projetos de antes das fichas de VPN: sem `vpn/config.json`, continuam na VPN que sempre usaram. */
const LEGADO_SNX = new Set(['dkt'])
/**
 * A marca que o `vpn.sh subir-atividade` grava (MARCA_ATIVIDADE no script): a snx-rs de pé é a de uma atividade. Em /run, que some no
 * reinício da máquina junto com a VPN. Override só para teste.
 */
const MARCA_SNX = process.env.AMBIENTE_MARCA_SNX || '/run/mikoshi-vpn-snx.atividade'
/**
 * Nome/caminho de `ssh` e `php` — override só para teste
 * (`scripts/testar-ambientes.mjs`). Em produção (VPS, Linux) nunca setadas, e
 * o valor continua sendo o binário do sistema resolvido pelo PATH.
 *
 * Por que existe: nesta máquina de desenvolvimento (Windows) já existem um
 * `ssh.exe` real (Git/OpenSSH) e um `sudo.exe` nativo do próprio Windows —
 * e a busca por PATH no Windows resolve por EXTENSÃO antes de por
 * DIRETÓRIO (checa .exe em toda pasta do PATH antes de olhar .cmd em
 * qualquer pasta), então um dublê `ssh.cmd`/`sudo.cmd` num diretório
 * PREPENDED ao PATH ainda perde para o `.exe` real que já estava lá.
 * Testável só apontando para o dublê por caminho absoluto.
 */
const SSH_CMD = process.env.AMBIENTE_SSH_CMD || 'ssh'
const TAR_CMD = process.env.AMBIENTE_TAR_CMD || 'tar'
const PHP_CMD = process.env.AMBIENTE_PHP_CMD || 'php'
/** O cliente do MariaDB/MySQL — o mesmo que o "Testar conexão" da tela usa (a VPS não tem `pdo_mysql`). */
const MARIADB_CMD = process.env.AMBIENTE_MARIADB_CMD || 'mariadb'

/**
 * Um dublê de teste pode ser um `.mjs`/`.js` (não um executável de verdade,
 * em nenhum SO): quando é, spawna o `node` deste processo com o script como
 * primeiro argumento, em vez de tentar rodar o arquivo direto — o que
 * funciona igual em Windows e Linux, sem precisar de shell nem de PATHEXT.
 * Em produção `cmd` é sempre `ssh`/`php`/`sudo` do sistema, e esta função
 * devolve exatamente o que entrou.
 */
function normalizarComando(cmd, args) {
  if (/\.m?js$/i.test(cmd)) return { cmd: process.execPath, args: [cmd, ...args] }
  return { cmd, args }
}

/** Comando é leitura, mas alcança outra máquina — 60s é generoso sem ser eterno. */
const TIMEOUT_COMANDO_MS = Number(process.env.AMBIENTE_TIMEOUT_COMANDO_MS) || 60_000
/** Subir/derrubar VPN é mais lento que um comando comum, mas também não pode travar para sempre. */
const TIMEOUT_VPN_MS = Number(process.env.AMBIENTE_TIMEOUT_VPN_MS) || 45_000
/** O `vpn-openvpn3.sh subir` espera até 60 s a conexão e mais 20 s o túnel: o mesmo teto da mikoshi-web. */
const TIMEOUT_OPENVPN3_MS = Number(process.env.AMBIENTE_TIMEOUT_OPENVPN3_MS) || 90_000
/** 200 KB — o bastante para um log útil, pouco o bastante para não estourar o JSONL. */
const LIMITE_SAIDA = 200 * 1024

function agora() {
  return Date.now()
}

/**
 * Mantém só as ÚLTIMAS linhas até caber no limite — é o fim de um comando ou
 * log longo que carrega a informação (o erro, o resultado), não o começo.
 */
/**
 * 05/11 (6.1 da REIN): o script de prova imprimiu até o teto de 300 s e foi morto. Como havia saída, o aviso sumia, e o caderno atribuiu a falha a outra causa.
 * O aviso vai no fim porque `truncarNoFim` guarda a cauda.
 */
export function textoDaSaida(bruta, matou, tetoMs) {
  if (!matou) return bruta || '(sem saída)'
  const aviso = `(o comando não terminou em ${tetoMs}ms e foi morto${bruta ? ': a saída acima é parcial' : ''})`
  return bruta ? `${bruta}\n\n${aviso}` : aviso
}

function truncarNoFim(texto, limite = LIMITE_SAIDA) {
  const buf = Buffer.from(texto, 'utf8')
  if (buf.length <= limite) return { saida: texto, truncado: false }
  const cauda = buf.subarray(buf.length - limite)
  // Corta na fronteira de linha mais próxima, para não abrir com meio-caractere/meia-linha.
  const texto2 = cauda.toString('utf8')
  const nl = texto2.indexOf('\n')
  return { saida: nl >= 0 && nl < texto2.length - 1 ? texto2.slice(nl + 1) : texto2, truncado: true }
}

function execFileP(cmdBruto, argsBrutos, opts = {}) {
  const { cmd, args } = normalizarComando(cmdBruto, argsBrutos)
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...opts },
      (err, stdout, stderr) => {
        resolve({
          codigo: err && typeof err.code === 'number' ? err.code : err ? -1 : 0,
          matou: Boolean(err && err.killed),
          stdout: stdout ?? '',
          stderr: stderr ?? '',
          erroSpawn: err && !('code' in err) ? err : null
        })
      }
    )
  })
}

/**
 * Roda `vpn.sh <subcomando>`. Nenhum segredo passa por aqui (a Fase 4 tirou
 * a credencial da VPN deste caminho — ela já mora em `/etc/snx-rs/dkt.conf`
 * na VPS), mas o parâmetro `stdin` continua existindo para o caso de um
 * subcomando futuro precisar — nunca em argv, onde apareceria em `ps`/log.
 *
 * `subir`/`subir-atividade`/`descer` mexem na rede da máquina e passam por
 * `sudo -n` (a VPS já tem sudo sem senha para o usuário —
 * docs/G8.8-LEVANTAMENTO.md §1.3). `estado` só lê e não precisa de root.
 */
function rodarVpnSh(subcomando, { stdin, timeout = TIMEOUT_VPN_MS } = {}) {
  const usaSudo = subcomando === 'subir' || subcomando === 'subir-atividade' || subcomando === 'descer'
  // Override só para teste (`scripts/testar-ambientes.mjs`): esta máquina de
  // desenvolvimento é Windows e alguns Windows já trazem um `sudo.exe`
  // próprio, que resolve pelo PATH ANTES do dublê — dando o comando certo
  // por caminho absoluto o teste deixa de depender de quem mais está no
  // PATH. Em produção (VPS, Linux) a variável nunca é setada e o valor
  // continua sendo o `sudo` do sistema.
  const cmdBruto = usaSudo ? process.env.AMBIENTE_SUDO_CMD || 'sudo' : VPN_SH
  const argsBrutos = usaSudo ? ['-n', VPN_SH, subcomando] : [subcomando]
  return rodarProcesso(cmdBruto, argsBrutos, { stdin, timeout, rotulo: `vpn.sh ${subcomando}` })
}

/**
 * `vpn-openvpn3.sh <perfil> <subcomando>`: sem sudo (o openvpn3 sobe a sessão
 * como o próprio usuário) e sem segredo (a autenticação mora no perfil
 * importado no openvpn3 da VPS).
 */
function rodarOpenvpn3(perfil, subcomando, env) {
  return rodarProcesso(OPENVPN3_SH, [perfil, subcomando], {
    timeout: TIMEOUT_OPENVPN3_MS,
    rotulo: `vpn-openvpn3.sh ${perfil} ${subcomando}`,
    env
  })
}

function rodarProcesso(cmdBruto, argsBrutos, { stdin, timeout, rotulo, env }) {
  const { cmd, args } = normalizarComando(cmdBruto, argsBrutos)
  return new Promise((resolve) => {
    let proc
    try {
      proc = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], ...(env ? { env: { ...process.env, ...env } } : {}) })
    } catch (e) {
      resolve({ codigo: -1, stdout: '', stderr: String(e?.message ?? e) })
      return
    }
    let out = ''
    let err = ''
    let resolvido = false
    const finalizar = (r) => {
      if (resolvido) return
      resolvido = true
      clearTimeout(t)
      resolve(r)
    }
    const t = setTimeout(() => {
      try {
        proc.kill('SIGKILL')
      } catch {
        // já pode ter morrido
      }
      finalizar({ codigo: -1, stdout: out, stderr: `${err}\n(${rotulo} não terminou em ${timeout}ms)`.trim() })
    }, timeout)
    proc.stdout?.on('data', (d) => (out += d))
    proc.stderr?.on('data', (d) => (err += d))
    proc.on('close', (codigo) => finalizar({ codigo: codigo ?? -1, stdout: out, stderr: err }))
    proc.on('error', (e) => finalizar({ codigo: -1, stdout: out, stderr: String(e?.message ?? e) }))
    if (stdin !== undefined) proc.stdin?.write(stdin)
    proc.stdin?.end()
  })
}

/** O apelido do projeto pela lista da mikoshi-web (a pasta do `pessoal` não termina no apelido); sem ela, o nome da pasta. */
export function apelidoDe(pastaProjeto) {
  try {
    const lista = JSON.parse(readFileSync(PROJETOS_JSON, 'utf8'))
    const p = Array.isArray(lista) ? lista.find((x) => x && x.pasta === pastaProjeto) : null
    if (p && typeof p.apelido === 'string') return p.apelido
  } catch {
    // sem a lista (máquina sem mikoshi-web): cai no nome da pasta
  }
  return basename(pastaProjeto)
}

/**
 * Qual VPN este projeto usa, pela ficha `~/acessos/<apelido>/vpn/config.json`.
 * Devolve `{ tipo: 'openvpn3', perfil, alvos } | { tipo: 'snx-rs', alvos } | { tipo: 'nenhuma' }`
 * ou `{ tipo: 'invalida', motivo }` — ficha estragada nunca vira "sobe a do DKT".
 */
export function vpnDoProjeto(pastaProjeto) {
  return vpnDoApelido(apelidoDe(pastaProjeto))
}

/** `vpnDoProjeto` pelo apelido e por uma pasta de fichas qualquer: `ficha-para-instancia.mjs` lê a de `--home`, que não é a `ACESSOS` do processo. */
export function vpnDoApelido(apelido, acessos = ACESSOS) {
  const arquivo = join(acessos, apelido, 'vpn', 'config.json')
  if (!existsSync(arquivo)) return LEGADO_SNX.has(apelido) ? { tipo: 'snx-rs', apelido, alvos: [] } : { tipo: 'nenhuma', apelido }
  let cfg
  try {
    cfg = JSON.parse(readFileSync(arquivo, 'utf8'))
  } catch {
    return { tipo: 'invalida', apelido, motivo: `a ficha de VPN de ${apelido} (vpn/config.json) não é um JSON válido` }
  }
  if (cfg?.tipo === 'nenhuma') return { tipo: 'nenhuma', apelido }
  // `alvos` (05/12): os endereços que o Jean declarou como "atrás desta VPN" na tela Rede (host ou host:porta). Até aqui só o botão
  // "Testar conexão" os usava; agora dizem também quando uma chamada de API ou de tela precisa da VPN da atividade.
  const alvos = Array.isArray(cfg?.alvos) ? cfg.alvos.filter((a) => typeof a === 'string' && a.trim()) : []
  // `ligarNaAtividade` (13/12, decisão do Jean, por projeto na tela Rede): a VPN sobe quando a atividade ABRE e o vigia a religa se cair,
  // até o fim dela. Sem a opção, fica como antes: a atividade liga a VPN só quando uma ferramenta precisa, e aí também a segura até o fim.
  const ligarNaAtividade = cfg?.ligarNaAtividade === true
  if (cfg?.tipo === 'snx-rs') return { tipo: 'snx-rs', apelido, alvos, ligarNaAtividade }
  if (cfg?.tipo === 'openvpn3') {
    if (typeof cfg.perfil === 'string' && PERFIL_VALIDO.test(cfg.perfil)) return { tipo: 'openvpn3', perfil: cfg.perfil, apelido, alvos, ligarNaAtividade }
    return { tipo: 'invalida', apelido, motivo: `a ficha de VPN de ${apelido} é openvpn3 sem um perfil válido` }
  }
  return { tipo: 'invalida', apelido, motivo: `a ficha de VPN de ${apelido} tem um tipo desconhecido: ${JSON.stringify(cfg?.tipo)}` }
}

/** Sem projeto (chamada antiga, só a CLI e os testes do DKT): a snx-rs de sempre. */
const vpnDe = (pastaProjeto) => (pastaProjeto ? vpnDoProjeto(pastaProjeto) : { tipo: 'snx-rs', alvos: [], ligarNaAtividade: false })

/** As VPNs que uma atividade viva segura de pé (a `nenhuma` e a ficha inválida, não). */
export const ehVpnDeAtividade = (vpn) => vpn.tipo === 'openvpn3' || vpn.tipo === 'snx-rs'

/** Duas fichas apontam para a MESMA VPN? A openvpn3 é uma por perfil; a snx-rs é uma só na máquina (interface e config fixas no vpn.sh). */
const mesmaVpn = (a, b) => (a.tipo === 'snx-rs' && b.tipo === 'snx-rs') || (a.tipo === 'openvpn3' && b.tipo === 'openvpn3' && a.perfil === b.perfil)

/** A marca "esta VPN de pé é a de uma atividade": a que o `vpn-openvpn3.sh` grava com `VPN_LIMITE=0`, ou a do `vpn.sh subir-atividade`. */
const marcaDaAtividade = (vpn) => (vpn.tipo === 'openvpn3' ? marcaSemLimite(vpn.perfil) : MARCA_SNX)

async function rodarNaVpn(vpn, subcomando) {
  return vpn.tipo === 'openvpn3' ? rodarOpenvpn3(vpn.perfil, subcomando) : rodarVpnSh(subcomando)
}

async function acaoVpn(pastaProjeto, subcomando) {
  const inicio = agora()
  const vpn = vpnDe(pastaProjeto)
  if (vpn.tipo === 'nenhuma') return { ok: true, saida: `o projeto ${vpn.apelido} não usa VPN`, truncado: false, duracaoMs: 0 }
  if (vpn.tipo === 'invalida') return { ok: false, saida: vpn.motivo, truncado: false, duracaoMs: 0 }
  const r = await rodarNaVpn(vpn, subcomando)
  const { saida, truncado } = truncarNoFim(`${r.stdout}${r.stderr}`.trim())
  return { ok: r.codigo === 0, saida: saida || '(sem saída)', truncado, duracaoMs: agora() - inicio }
}

/**
 * Sobe a VPN do projeto (ou confirma que já está de pé) e arma o desligamento
 * automático dela. Nenhuma credencial passa por aqui: a da snx-rs mora em
 * `/etc/snx-rs/dkt.conf` (Fase 4), a do openvpn3 no perfil importado.
 */
export async function vpnSubir(pastaProjeto) {
  return acaoVpn(pastaProjeto, 'subir')
}

export async function vpnDescer(pastaProjeto) {
  return acaoVpn(pastaProjeto, 'descer')
}

/** O estado cru — usado só para decidir se ALGUÉM já tinha subido a VPN antes desta chamada. */
async function vpnJaConectada(vpn) {
  const r = await rodarNaVpn(vpn, 'estado')
  // Não dá para confirmar (código != 0, ou saída inesperada): assume que
  // NÃO estava de pé — pior caso é uma derrubada redundante no fim (os dois
  // scripts têm `descer` idempotente), o que é seguro; o contrário (assumir
  // "já estava de pé" por engano) deixaria a VPN esquecida no ar.
  if (r.codigo !== 0) return false
  return vpn.tipo === 'openvpn3' ? /de pé\./.test(r.stdout) : r.stdout.trim() === 'conectada'
}

/** Onde moram as atividades (a mesma varredura de `Atividades.obterAtiva`) — override só para teste. */
const ATIVIDADES_DIR = process.env.AMBIENTE_ATIVIDADES_DIR || join(homedir(), 'atividades')

/**
 * O slug da atividade VIVA do projeto, ou null. A regra é a de `obterAtiva` (src/main/atividades.ts): a pasta em
 * `~/atividades/` com `atividade.json` do apelido, fora de `registrada`/`concluida`/`cancelada`. Varredura, não marcador:
 * a pasta da atividade é a verdade, e um marcador à parte desatualizaria se a ponte caísse no meio.
 */
export function atividadeViva(apelido) {
  let pastas = []
  try {
    pastas = readdirSync(ATIVIDADES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  } catch {
    return null
  }
  for (const nome of pastas.sort()) {
    try {
      const a = JSON.parse(readFileSync(join(ATIVIDADES_DIR, nome, 'atividade.json'), 'utf8'))
      if (a?.apelido !== apelido) continue
      if (['registrada', 'concluida', 'cancelada'].includes(a.estado)) continue
      return typeof a.slug === 'string' ? a.slug : nome
    } catch {
      // pasta sem atividade.json legível: não é atividade
    }
  }
  return null
}

/**
 * A atividade viva de QUALQUER projeto que usa a mesma VPN que `vpn` (`{ apelido, slug }`), ou null.
 *
 * 05/12: REIN e Reforma Tributária usam o mesmo perfil, e a VPN é uma só. Quem decidia derrubar olhava só o projeto da vez: em 04/12 o
 * vigia derrubou a VPN 22 vezes "em nome" da Reforma (sem atividade) enquanto atividades da REIN rodavam nela. A VPN é do PERFIL: só cai
 * quando nenhum projeto que a usa tem atividade viva. Sem a lista de projetos (máquina sem mikoshi-web), vale só o projeto de quem pergunta.
 * 06/12: o mesmo para a snx-rs, que é uma só na máquina, seja qual for o projeto que a escolheu na tela Rede.
 */
export function atividadeVivaNaVpn(vpn) {
  const apelidoDeQuemPergunta = vpn.apelido
  let lista = []
  try {
    lista = JSON.parse(readFileSync(PROJETOS_JSON, 'utf8'))
  } catch {
    // sem a lista: cai no projeto de quem pergunta, abaixo
  }
  const vistos = new Set()
  for (const p of Array.isArray(lista) ? lista : []) {
    if (!p?.pasta || typeof p.apelido !== 'string' || vistos.has(p.apelido)) continue
    vistos.add(p.apelido)
    const outra = vpnDoProjeto(p.pasta)
    if (!mesmaVpn(outra, vpn)) continue
    const slug = atividadeViva(outra.apelido)
    if (slug) return { apelido: outra.apelido, slug }
  }
  if (apelidoDeQuemPergunta && !vistos.has(apelidoDeQuemPergunta)) {
    const slug = atividadeViva(apelidoDeQuemPergunta)
    if (slug) return { apelido: apelidoDeQuemPergunta, slug }
  }
  return null
}

/** O caso da openvpn3, pelo nome do perfil (`atividadeVivaNaVpn`). */
export function atividadeVivaNoPerfil(perfil, apelidoDeQuemPergunta) {
  return atividadeVivaNaVpn({ tipo: 'openvpn3', perfil, apelido: apelidoDeQuemPergunta })
}

/** O nome de pasta de uma atividade (o slug): conferido antes de virar caminho, porque vem de um arquivo que a web grava. */
const SLUG_VALIDO = /^[a-z0-9][a-z0-9._-]{0,200}$/i

/** A atividade desta pasta está viva (fora de `registrada`/`concluida`/`cancelada`)? A mesma regra de `atividadeViva`. */
function slugVivo(slug) {
  if (typeof slug !== 'string' || !SLUG_VALIDO.test(slug)) return false
  try {
    const a = JSON.parse(readFileSync(join(ATIVIDADES_DIR, slug, 'atividade.json'), 'utf8'))
    return !['registrada', 'concluida', 'cancelada'].includes(a?.estado)
  } catch {
    return false
  }
}

/**
 * A marca "o Jean desligou à mão" (13/12, decisão dele): ele mandou desligar, CONFIRMANDO, a VPN que uma atividade viva usava (o botão
 * da web ou `desligar_vpn`). Enquanto ela valer, nada da plataforma religa essa VPN sozinho: nem a abertura, nem o vigia, nem as
 * ferramentas que a ligariam ao precisar — senão o desligar dele duraria até a próxima consulta ao banco. Vale até ele religar (o
 * `ligar` da web apaga a marca) ou até todas as atividades que ela cita acabarem. Quem grava é a mikoshi-web
 * (`servidor/console-banco.ts`, mesmo caminho e mesmo formato: `{ quando, atividades: [{ apelido, slug }] }`). Uma por VPN, como a
 * VPN é uma por perfil.
 */
export function marcaDesligadaAMao(vpn, home = homedir()) {
  const chave = vpn.tipo === 'openvpn3' ? `openvpn3-${vpn.perfil.toLowerCase().replace(/[^a-z0-9-]/g, '-')}` : 'snx-rs'
  return join(home, '.cache', `mikoshi-vpn-${chave}.desligada-a-mao.json`)
}

/** A marca de desligada à mão que ainda vale (`{ quando, atividades }`, só as atividades vivas), ou null. */
export function desligadaAMao(vpn) {
  if (!ehVpnDeAtividade(vpn)) return null
  let marca
  try {
    marca = JSON.parse(readFileSync(marcaDesligadaAMao(vpn), 'utf8'))
  } catch {
    return null
  }
  const vivas = (Array.isArray(marca?.atividades) ? marca.atividades : []).filter((a) => slugVivo(a?.slug))
  return vivas.length ? { quando: typeof marca.quando === 'string' ? marca.quando : null, atividades: vivas } : null
}

const horaDeBrasilia = (iso) => {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? '' : new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date(t))
}

/** O que a Arquiteta (ou quem chamou) lê quando a VPN foi desligada à mão: por que não subiu e o que fazer. */
function textoDesligadaAMao(m) {
  const quando = m.quando ? ` às ${horaDeBrasilia(m.quando)}` : ''
  return (
    `o Jean desligou a VPN à mão${quando}, com a atividade ${m.atividades.map((a) => a.slug).join(', ')} viva: ela fica fora até ele ` +
    'religar (botão VPN da web ou ligar_vpn) ou a atividade acabar. Se o trabalho precisa dela, diga a ele para que precisa'
  )
}

/**
 * Sobe (ou confirma) a VPN do projeto como VPN DA ATIVIDADE: de pé até o fim dela, sem o desligamento de 5 min.
 *  - openvpn3: `VPN_LIMITE=0` (o script desarma o timer e grava a marca "sem limite", que faz o botão da tela Conexão não rearmar os
 *    5 min enquanto ela valer);
 *  - snx-rs (a DKT, desde 06/12): `vpn.sh subir-atividade` (grava a marca e troca o homem-morto de 5 min por um de 12 h, que é só a
 *    rede de segurança: quem derruba é o fim da atividade e o vigia).
 * Chamar de novo é barato e idempotente: com a VPN de pé, o script só troca o timer que o botão tenha armado.
 */
export async function garantirVpnDaAtividade(pastaProjeto) {
  const inicio = agora()
  const vpn = vpnDoProjeto(pastaProjeto)
  if (vpn.tipo === 'nenhuma') {
    // Sob a instância do executor a ficha de VPN não existe (fica na VPS), então "não usa VPN" seria falso: o projeto pode usar, e é a VPS que a mantém.
    if (naInstancia()) return { ok: true, saida: 'esta atividade roda numa instância do notebook: a VPN do cliente não existe aqui, é a VPS que a sobe e a mantém para as leituras do ambiente', truncado: false, duracaoMs: 0 }
    return { ok: true, saida: `o projeto ${vpn.apelido} não usa VPN`, truncado: false, duracaoMs: 0 }
  }
  if (vpn.tipo === 'invalida') return { ok: false, saida: vpn.motivo, truncado: false, duracaoMs: 0 }
  // Desligada à mão pelo Jean com a atividade viva (13/12): não sobe. Se ela está de pé mesmo assim, alguém a religou por fora da web
  // (a web apaga a marca no `ligar`): a marca já não diz a verdade, sai, e a VPN volta a ser da atividade.
  const aMao = desligadaAMao(vpn)
  if (aMao) {
    if (!(await vpnJaConectada(vpn))) return { ok: false, desligadaAMao: true, saida: textoDesligadaAMao(aMao), truncado: false, duracaoMs: agora() - inicio }
    rmSync(marcaDesligadaAMao(vpn), { force: true })
  }
  if (vpn.tipo === 'snx-rs') {
    const r = await rodarVpnSh('subir-atividade')
    const { saida, truncado } = truncarNoFim(`${r.stdout}${r.stderr}`.trim())
    return { ok: r.codigo === 0, saida: saida || '(sem saída)', truncado, duracaoMs: agora() - inicio }
  }
  // 09/11: a implantação da mikoshi-web reinstalou o script antigo, que lê VPN_LIMITE=0 como "derrubar já" e derrubou a VPN da
  // prova do preview ctrle no fechamento. Script sem a marca "sem limite": um limite longo no lugar do 0.
  const r = await rodarOpenvpn3(vpn.perfil, 'subir', { VPN_LIMITE: scriptConheceSemLimite() ? '0' : String(LIMITE_COM_SCRIPT_ANTIGO_S) })
  const { saida, truncado } = truncarNoFim(`${r.stdout}${r.stderr}`.trim())
  return { ok: r.codigo === 0, saida: saida || '(sem saída)', truncado, duracaoMs: agora() - inicio }
}

/** O host de um endereço declarado (`host`, `host:porta` ou uma URL), em minúsculas; '' se não der para ler. */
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
 * A VPN da atividade para a chamada que NÃO passa pelas ferramentas de ambiente: `chamar_api` e as de tela (05/12, o Jean: "ela precisa
 * estar ativa durante toda a atividade"). Até aqui só `comVpn` e o preview com `"vpn": true` a ligavam; o projeto que só tem um endereço
 * HTTP atrás da VPN dependia do botão da tela, que cai sozinho, e a atividade parava a cada fase pedindo "ligue a VPN".
 *
 * Dois gatilhos, para ela não subir à toa (o perfil aceita uma conexão por vez: subir na VPS derruba a do Jean):
 *  - o host da URL é um dos ALVOS declarados na Rede do projeto: sobe antes da chamada, e desarma o timer que o botão tenha armado;
 *  - `depoisDeFalha`: a conexão falhou e a VPN estava FORA: sobe, e quem chamou repete a chamada uma vez. Com ela já de pé a falha não é
 *    dela, e nada muda.
 * Só com atividade viva do projeto (openvpn3 e, desde 06/12, a snx-rs da DKT). `ligou` diz que ela estava fora e subiu.
 */
export async function garantirVpnParaUrl(pastaProjeto, url, { depoisDeFalha = false } = {}) {
  const nada = (saida) => ({ ok: true, ligou: false, saida })
  const vpn = vpnDoProjeto(pastaProjeto)
  if (!ehVpnDeAtividade(vpn)) return nada('sem VPN de atividade neste projeto')
  if (!atividadeViva(vpn.apelido)) return nada('sem atividade viva: a VPN da atividade não se aplica')
  const host = hostDoEndereco(url)
  const ehAlvo = !!host && vpn.alvos.some((a) => hostDoEndereco(a) === host)
  if (!ehAlvo && !depoisDeFalha) return nada('o endereço não é um alvo declarado da VPN')
  const jaEstava = await vpnJaConectada(vpn)
  if (jaEstava && !ehAlvo) return nada('a VPN já estava de pé: a falha não é dela')
  // De pé e já com a marca: é a VPN da atividade; chamar o `subir` de novo só gastaria um processo a cada chamada de API.
  if (jaEstava && existsSync(marcaDaAtividade(vpn))) return nada('a VPN da atividade já estava de pé')
  const r = await garantirVpnDaAtividade(pastaProjeto)
  return { ok: r.ok, ligou: r.ok && !jaEstava, saida: r.saida }
}

/** Com o script antigo (sem `VPN_LIMITE=0`), o limite que a VPN da atividade usa: 12 h. O fim da atividade continua derrubando. */
const LIMITE_COM_SCRIPT_ANTIGO_S = 12 * 3600

/** O `vpn-openvpn3.sh` instalado conhece a VPN sem limite (a marca SEM_LIMITE)? Sem conseguir ler, não. */
export function scriptConheceSemLimite(caminho = OPENVPN3_SH) {
  try {
    return readFileSync(caminho, 'utf8').includes('SEM_LIMITE')
  } catch {
    return false
  }
}

/** Derruba a VPN do projeto no fim da atividade (concluída ou cancelada). Sem VPN: nada a fazer. */
export async function vpnFimDaAtividade(pastaProjeto) {
  const vpn = vpnDoProjeto(pastaProjeto)
  if (!ehVpnDeAtividade(vpn)) return { ok: true, saida: 'sem VPN de atividade neste projeto', truncado: false, duracaoMs: 0 }
  // A VPN é do perfil, não do projeto: a atividade de outro projeto que usa a mesma VPN a segura (ver `atividadeVivaNaVpn`).
  const viva = atividadeVivaNaVpn(vpn)
  if (viva) {
    const onde = viva.apelido === vpn.apelido ? 'neste projeto' : `em ${viva.apelido}, que usa a mesma VPN`
    return { ok: true, saida: `ainda há atividade viva ${onde}: a VPN fica`, truncado: false, duracaoMs: 0 }
  }
  // snx-rs: só cai aqui a VPN que uma atividade ligou (a marca). Sem a marca ela está fora ou foi subida à mão, e quem subiu, derruba.
  // Também poupa um `sudo` no fim de toda atividade da DKT que não tocou a homologação.
  if (vpn.tipo === 'snx-rs' && !existsSync(MARCA_SNX)) return { ok: true, saida: 'a VPN não foi ligada por atividade: nada a derrubar', truncado: false, duracaoMs: 0 }
  return vpnDescer(pastaProjeto)
}

/** A marca que o `vpn-openvpn3.sh subir` com `VPN_LIMITE=0` grava (mesmo nome de unidade do script). */
export function marcaSemLimite(perfil, home = homedir()) {
  const unidade = `vpn-${perfil.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-limite`
  return join(home, '.cache', `${unidade}.sem-limite`)
}

/**
 * O vigia de 5 min (`ponte/vigia.mjs`): derruba a VPN que uma atividade ligou (a marca, openvpn3 ou snx-rs) quando o
 * projeto já não tem atividade viva. É a garantia de "cai sempre no fim da atividade" mesmo se o fechamento não a
 * derrubou (ponte que caiu, atividade cancelada pela web). Devolve o que fez, um item por projeto.
 */
export async function fecharVpnsSemAtividade() {
  const feitos = []
  let lista = []
  try {
    lista = JSON.parse(readFileSync(PROJETOS_JSON, 'utf8'))
  } catch {
    return feitos
  }
  // Um perfil compartilhado por dois projetos é UMA VPN: decide-se por perfil, uma vez, e só cai se nenhum projeto que o usa tem
  // atividade viva (05/12; antes o laço olhava projeto a projeto e o que estava parado derrubava a VPN do que estava rodando).
  const vpnsVistas = new Set()
  for (const p of Array.isArray(lista) ? lista : []) {
    if (!p?.pasta || !p?.apelido) continue
    const vpn = vpnDoProjeto(p.pasta)
    if (!ehVpnDeAtividade(vpn)) continue
    const chave = vpn.tipo === 'openvpn3' ? `openvpn3:${vpn.perfil}` : 'snx-rs'
    if (vpnsVistas.has(chave)) continue
    vpnsVistas.add(chave)
    if (!existsSync(marcaDaAtividade(vpn))) continue
    if (atividadeVivaNaVpn(vpn)) continue
    const r = await vpnDescer(p.pasta)
    feitos.push({ apelido: vpn.apelido, ok: r.ok, saida: r.saida })
  }
  return feitos
}

/**
 * Deixa de pé a VPN da atividade de um projeto com `ligarNaAtividade`: nada se ela já está de pé com a marca da atividade; sobe (ou toma
 * do botão, sem timer) se não. Desligada à mão pelo Jean, não sobe e diz por quê, sem ser erro: foi ele que quis assim.
 * `ligou` = estava fora e subiu.
 */
async function manterVpnDaAtividade(pastaProjeto, vpn) {
  const jaEstava = await vpnJaConectada(vpn)
  if (jaEstava && existsSync(marcaDaAtividade(vpn))) return { ok: true, ligou: false, saida: 'a VPN da atividade já estava de pé' }
  const aMao = desligadaAMao(vpn)
  if (aMao && !jaEstava) return { ok: true, ligou: false, desligadaAMao: true, saida: textoDesligadaAMao(aMao) }
  const r = await garantirVpnDaAtividade(pastaProjeto)
  return { ok: r.ok, ligou: r.ok && !jaEstava, saida: r.saida }
}

/**
 * A VPN que sobe quando a atividade ABRE (13/12, decisão do Jean, por projeto: `ligarNaAtividade` na tela Rede). A ponte chama a cada
 * sessão de atividade que começa (`ligarVpnNaAbertura`, ponte/ponte-arquiteta.mjs): a PO e a Arquiteta já encontram o banco e os hosts
 * do cliente, e não só depois da primeira ferramenta que precisa. Fica de pé até o fim da atividade, como a que sobe ao precisar
 * (`vpnFimDaAtividade` e o vigia). Projeto sem a opção, sem VPN de atividade ou sem atividade viva: nada.
 */
export async function vpnNaAberturaDaAtividade(pastaProjeto) {
  const nada = (saida) => ({ ok: true, ligou: false, saida })
  const vpn = vpnDoProjeto(pastaProjeto)
  if (!ehVpnDeAtividade(vpn)) return nada('sem VPN de atividade neste projeto')
  if (!vpn.ligarNaAtividade) return nada('neste projeto a atividade liga a VPN só quando precisa')
  if (!atividadeViva(vpn.apelido)) return nada('sem atividade viva')
  return manterVpnDaAtividade(pastaProjeto, vpn)
}

/**
 * O vigia de 5 min, depois de `fecharVpnsSemAtividade` (13/12, decisão do Jean: "se cair no meio, religa sozinha"): para cada projeto
 * com `ligarNaAtividade` e atividade viva, religa a VPN que caiu (rede, servidor da VPN) e toma de volta a que o botão religou com
 * timer. Uma vez por VPN (o perfil compartilhado é uma VPN só). Devolve só o que mudou ou falhou: a VPN que já estava de pé e a
 * desligada à mão não viram linha a cada 5 min.
 */
export async function religarVpnsDeAtividade() {
  const feitos = []
  let lista = []
  try {
    lista = JSON.parse(readFileSync(PROJETOS_JSON, 'utf8'))
  } catch {
    return feitos
  }
  const vpnsVistas = new Set()
  for (const p of Array.isArray(lista) ? lista : []) {
    if (!p?.pasta || !p?.apelido) continue
    const vpn = vpnDoProjeto(p.pasta)
    if (!ehVpnDeAtividade(vpn) || !vpn.ligarNaAtividade) continue
    const slug = atividadeViva(vpn.apelido)
    if (!slug) continue
    const chave = vpn.tipo === 'openvpn3' ? `openvpn3:${vpn.perfil}` : 'snx-rs'
    if (vpnsVistas.has(chave)) continue
    vpnsVistas.add(chave)
    const r = await manterVpnDaAtividade(p.pasta, vpn)
    if (r.ligou || !r.ok) feitos.push({ apelido: vpn.apelido, slug, ok: r.ok, ligou: r.ligou, saida: r.saida })
  }
  return feitos
}

/**
 * O ciclo inteiro da Fase 4: sobe a VPN do projeto (se preciso), roda
 * `operar()`, e derruba no fim — SEMPRE, mesmo se `operar()` lançar ou
 * devolver falha. Exceção: se a VPN já estava de pé quando a chamada começou
 * (alguém subiu à mão), ela fica de pé — quem subiu, derruba.
 *
 * Com openvpn3 já de pé nem se chama o `subir`: ele rearmaria o desligamento
 * automático para 5 min e encurtaria a janela que o Jean abriu à mão (ex.:
 * `VPN_LIMITE=7200`). A snx-rs segue como sempre (o `subir` só rearma o
 * homem-morto dela, e nem isso quando ela é a VPN de uma atividade).
 *
 * `operar()` só roda quando a VPN sobe; se não sobe, devolve o motivo da
 * subida sem tentar nada.
 */
export async function comVpn(pastaProjeto, operar) {
  const vpn = vpnDoProjeto(pastaProjeto)
  if (vpn.tipo === 'invalida') return { ok: false, saida: `VPN não subiu: ${vpn.motivo}`, truncado: false, duracaoMs: 0 }
  if (vpn.tipo === 'nenhuma') return operar()
  // VPN DA ATIVIDADE (decisão do Jean, 09/11): com uma atividade viva do projeto, a VPN sobe sem o desligamento de 5 min
  // e NÃO cai depois da operação — cai no fim da atividade (`vpnFimDaAtividade` no concluir/cancelar e o vigia
  // de 5 min em `fecharVpnsSemAtividade`). Na atividade do preview ctrle (08/11) o ciclo sobe→opera→desce e o timer de 5
  // min derrubaram a VPN no meio do preview três vezes, e o Jean esperou 2h em cartões de "ligue a VPN".
  // A snx-rs da DKT entrou em 06/12 (ver `garantirVpnDaAtividade`).
  if (ehVpnDeAtividade(vpn) && atividadeViva(vpn.apelido)) {
    const subida = await garantirVpnDaAtividade(pastaProjeto)
    if (!subida.ok) return { ok: false, saida: `VPN não subiu: ${subida.saida}`, truncado: false, duracaoMs: subida.duracaoMs }
    return operar()
  }
  const jaEstavaDePe = await vpnJaConectada(vpn)
  if (!(vpn.tipo === 'openvpn3' && jaEstavaDePe)) {
    const subida = await vpnSubir(pastaProjeto)
    if (!subida.ok) {
      return { ok: false, saida: `VPN não subiu: ${subida.saida}`, truncado: false, duracaoMs: subida.duracaoMs }
    }
  }
  try {
    return await operar()
  } finally {
    if (!jaEstavaDePe) await vpnDescer(pastaProjeto)
  }
}

/**
 * VPN sobe? servidores respondem `hostname`? banco (quando existe) responde
 * `SELECT 1`? Precisa da VPN do projeto de pé para alcançar os hosts (IP
 * privado, só existe atrás do túnel) — por isso passa pelo mesmo ciclo
 * sobe→opera→desce das outras operações (Fase 4).
 */
export async function estado(pastaProjeto) {
  const inicio = agora()
  let ambientes
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    return { ok: false, saida: `não consegui ler os ambientes: ${e.message}`, truncado: false, duracaoMs: agora() - inicio }
  }

  const resultado = await comVpn(pastaProjeto, async () => {
    const partes = []
    for (const [nome, amb] of Object.entries(ambientes)) {
      const r = await execFileP(
        SSH_CMD,
        ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', amb.host, 'hostname'],
        { timeout: 15_000 }
      )
      partes.push(
        r.codigo === 0
          ? `${nome} (${amb.host}): responde — ${r.stdout.trim()}`
          : `${nome} (${amb.host}): não responde (${(r.stderr || r.stdout).trim().slice(0, 200) || `código ${r.codigo}`})`
      )
      const fonte = fonteDoBanco(pastaProjeto, nome, amb)
      if (!fonte.ok && !fonte.ausente) partes.push(`${nome}.banco: ${fonte.motivo}`)
      if (fonte.ok) {
        // O limite é obrigatório desde o endurecimento de 2026-09-07 (guardaSql) —
        // até este "ping" ao banco precisa satisfazer a guarda do dialeto dele.
        const ping = fonte.dialeto === 'mariadb' ? 'SELECT 1 AS ok LIMIT 1' : 'SELECT TOP 1 1 AS ok'
        const sqlR = await sqlSemVpn(pastaProjeto, nome, amb, ping)
        partes.push(`${nome}.banco: ${sqlR.ok ? 'responde' : `não responde — ${sqlR.saida}`}`)
      }
    }
    return { ok: true, saida: partes.join('\n'), truncado: false, duracaoMs: 0 }
  })

  const { saida, truncado } = truncarNoFim(resultado.saida)
  return { ok: resultado.ok, saida, truncado: truncado || resultado.truncado, duracaoMs: agora() - inicio }
}

/**
 * Roda um comando de LEITURA num dos ambientes, via SSH — atrás do MESMO
 * envelope da sessão de trabalho (`comandoRemotoPermitido`, que já força
 * `somenteLeitura: true` e o chão de `ambiente.pasta`/`leituraExtra`). Sobe a
 * VPN, roda, derruba — sempre (Fase 4, `comVpn`).
 */
export async function comando(pastaProjeto, nomeAmbiente, cmd) {
  // Sob a instância do executor a leitura roda NA VPS (guarda, VPN e ssh de lá): aqui só se pede e se devolve o resultado dela.
  if (naInstancia()) return pedirAoAmbientePelaVps({ funcao: 'comando', pastaProjeto, nomeAmbiente, texto: cmd })
  const inicio = agora()
  let ambientes
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    return { ok: false, saida: `não consegui ler os ambientes: ${e.message}`, truncado: false, duracaoMs: agora() - inicio }
  }
  const amb = ambientes[nomeAmbiente]
  if (!amb) {
    return {
      ok: false,
      saida: `ambiente "${nomeAmbiente}" não existe em ambientes.json (opções: ${Object.keys(ambientes).join(', ') || '(nenhuma)'})`,
      truncado: false,
      duracaoMs: agora() - inicio
    }
  }

  const decisao = comandoRemotoPermitido(amb, cmd)
  if (decisao.acao === 'estacionar') {
    return { ok: false, saida: `recusado: ${decisao.motivo}`, truncado: false, duracaoMs: agora() - inicio }
  }

  const resultado = await comVpn(pastaProjeto, () => leituraSemVpn(amb, cmd))

  return { ...resultado, duracaoMs: agora() - inicio }
}

/**
 * O SSH da leitura, SEM subir/derrubar VPN: quem chama já está dentro de um `comVpn` (a conferência de uma publicação,
 * que roda no mesmo ciclo do plano). A guarda (`comandoRemotoPermitido`) é de quem chama, antes.
 */
async function leituraSemVpn(amb, cmd) {
  const script = `cd '${amb.pasta.replace(/'/g, "'\\''")}' && ${cmd}`
  const r = await execFileP(
    SSH_CMD,
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', amb.host, script],
    { timeout: TIMEOUT_COMANDO_MS }
  )
  const bruta = `${r.stdout}${r.stderr}`.trim()
  const { saida, truncado } = truncarNoFim(textoDaSaida(bruta, r.matou, TIMEOUT_COMANDO_MS))
  return { ok: r.codigo === 0 && !r.matou, saida, truncado, duracaoMs: 0 }
}

/** Escrita pode demorar mais que leitura (um `composer install`, uma cópia do site): 5 min. */
const TIMEOUT_ESCRITA_MS = Number(process.env.AMBIENTE_TIMEOUT_ESCRITA_MS) || 300_000

/**
 * O comando de ESCRITA pode ser oferecido ao Jean? (2026-10-21). A ferramenta
 * `executar_no_ambiente` chama isto ANTES de perguntar, para nunca pedir o ok
 * de um comando que a guarda recusaria depois. Não sobe VPN nem toca o servidor.
 */
export function avaliarEscrita(pastaProjeto, nomeAmbiente, cmd) {
  // B3a: o comando de escrita agora roda sob a instância (pela VPS, com o cartão do dono), então a instância não recusa mais aqui: só a guarda
  // local, para o cartão nunca abrir para um comando que ela recusaria. Quem decide se roda de fato é a VPS (a ficha de lá vale).
  return avaliarEscritaDaGuarda(pastaProjeto, nomeAmbiente, cmd)
}

/** A guarda de escrita em si (ambiente existe, `escrita: true`, comando de escrita permitido), sem a regra da instância. */
function avaliarEscritaDaGuarda(pastaProjeto, nomeAmbiente, cmd) {
  let ambientes
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    return { ok: false, motivo: `não consegui ler os ambientes: ${e.message}` }
  }
  const amb = ambientes[nomeAmbiente]
  if (!amb) {
    return { ok: false, motivo: `ambiente "${nomeAmbiente}" não existe em ambientes.json (opções: ${Object.keys(ambientes).join(', ') || '(nenhuma)'})` }
  }
  const decisao = comandoRemotoDeEscrita(amb, cmd)
  if (decisao.acao === 'estacionar') return { ok: false, motivo: decisao.motivo }
  const scriptPhp = redirecionamentoParaPhp(fichaCruaDoAmbiente(pastaProjeto, nomeAmbiente)?.provaSemCartao?.pasta, cmd)
  if (scriptPhp) return { ok: false, motivo: scriptPhp }
  return { ok: true, host: amb.host, pasta: amb.pasta }
}

/**
 * 04/11 (item 10): o `printf '<?php …' > arquivo.php` da prova: o script nasce dentro da pasta servida e fica lá, acessível pela web. A pasta
 * declarada para prova (`provaSemCartao.pasta`) continua valendo. `null` = o comando não faz isso.
 */
export function redirecionamentoParaPhp(pastaDeProva, cmd) {
  const alvos = [...String(cmd).matchAll(/>>?\s*(['"]?)([^\s'";|&]+\.php)\1/g)].map((m) => m[2])
  const fora = alvos.filter((a) => !(pastaDeProva && a.startsWith(`${pastaDeProva}/`)))
  if (!fora.length) return null
  return `${fora.map((a) => `\`${a}\``).join(', ')}: script PHP não se escreve no servidor por redirecionamento, porque fica na pasta servida. Para medir, rode \`php -r '… ?>'\` (uma instrução, fechada com \`?>\`, porque a guarda recusa \`;\`), ou envie o script (enviar_ao_ambiente) para ${pastaDeProva ? `\`${pastaDeProva}\`` : 'uma pasta de prova fora da raiz web'}.`
}

/**
 * Roda o comando de ESCRITA já aprovado pelo Jean (o ok é da ferramenta, em
 * arquiteta.ts — esta função nunca é chamada sem ele; a CLI `escrita` só roda na VPS, a mando do executor, que confere o cartão).
 * A guarda roda de novo aqui, de propósito: entre a pergunta e o ok a ficha do
 * ambiente pode ter mudado. Mesmo ciclo de VPN e SSH da leitura.
 *
 * Sob a instância do executor (B3a) o comando vai à VPS, que roda ESTA função com a ficha e a VPN de lá. `cartao` é o id do cartão em que o dono
 * deu o Executar (uso único: o executor o confere); sem ele a VPS só roda o que a ficha DELA reconhece como prova sem cartão.
 */
export async function comandoEscrita(pastaProjeto, nomeAmbiente, cmd, { cartao } = {}) {
  if (naInstancia()) {
    return pedirAoAmbientePelaVps({ funcao: 'escrita', pastaProjeto, nomeAmbiente, texto: cmd, ...(cartao ? { cartao } : {}) })
  }
  const inicio = agora()
  const previa = avaliarEscrita(pastaProjeto, nomeAmbiente, cmd)
  if (!previa.ok) return { ok: false, saida: `recusado: ${previa.motivo}`, truncado: false, duracaoMs: agora() - inicio }

  const resultado = await comVpn(pastaProjeto, () => escritaSemVpn(previa, cmd))
  return { ...resultado, duracaoMs: agora() - inicio }
}

/** O SSH da escrita já avaliada, SEM subir/derrubar VPN — quem chama já está dentro de um `comVpn` (o plano de publicação roda todos os passos num só). */
async function escritaSemVpn(previa, cmd) {
  const script = `cd '${previa.pasta.replace(/'/g, "'\\''")}' && ${cmd}`
  const r = await execFileP(
    SSH_CMD,
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', previa.host, script],
    { timeout: TIMEOUT_ESCRITA_MS }
  )
  const bruta = `${r.stdout}${r.stderr}`.trim()
  const { saida, truncado } = truncarNoFim(textoDaSaida(bruta, r.matou, TIMEOUT_ESCRITA_MS))
  return { ok: r.codigo === 0 && !r.matou, saida, truncado, duracaoMs: 0 }
}

/**
 * ENVIAR uma pasta da VPS para o ambiente (2026-10-21, a 0.2d da REIN: o build do
 * site é gerado aqui e precisa chegar ao servidor). Regras:
 *  - o ambiente aceita escrita (`escrita: true`);
 *  - a origem é uma PASTA dentro do projeto nesta VPS, sem nada com cara de
 *    segredo dentro (`.env`, chave, `.pem`) — o pacote vai inteiro;
 *  - o destino é um caminho absoluto que AINDA NÃO EXISTE, com a pasta-mãe
 *    existindo, dentro de `pasta`/`escritaExtra`: nunca sobrescreve. A troca
 *    (`mv`) é outro passo, com outro ok.
 * Como `avaliarEscrita`: chamado antes de perguntar ao Jean e de novo antes de enviar.
 *
 * `origensExtras` (26/10, item 6): raízes ABSOLUTAS, além do projeto, de onde a origem também pode sair. Quem chama passa a
 * `provas/` da atividade ativa: o script de prova nasce lá (fora do repositório) e a Arquiteta vinha copiando-o para dentro do
 * projeto só para poder enviá-lo, com o risco de ele ir parar num commit. A regra de segredo e a de pasta não vazia valem igual.
 */
const NOME_DE_SEGREDO = /^\.env(?!\.(?:example|sample|dist|template)$)|\.pem$|\.key$|^id_(?:rsa|dsa|ecdsa|ed25519)|^\.netrc$|^\.npmrc$|^credentials(?:\.json)?$/i

export function avaliarEnvio(pastaProjeto, nomeAmbiente, origem, destino, origensExtras = []) {
  // B3b: o envio agora roda sob a instância (pela VPS, com o cartão do dono), então a instância não recusa mais aqui: só a guarda local, para o
  // cartão nunca abrir para um envio que ela recusaria. Quem decide se roda de fato é a VPS (a ficha de lá vale).
  return avaliarEnvioDaGuarda(pastaProjeto, nomeAmbiente, origem, destino, origensExtras)
}

/** A guarda do envio em si, sem a regra da instância (é a que o plano de publicação usa ao ser avaliado). */
function avaliarEnvioDaGuarda(pastaProjeto, nomeAmbiente, origem, destino, origensExtras = [], { origemPodeFaltar = false } = {}) {
  let ambientes
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    return { ok: false, motivo: `não consegui ler os ambientes: ${e.message}` }
  }
  const amb = ambientes[nomeAmbiente]
  if (!amb) return { ok: false, motivo: `ambiente "${nomeAmbiente}" não existe em ambientes.json` }

  if (typeof destino !== 'string' || !destino.startsWith('/') || !/^[\w./-]+$/.test(destino) || destino.includes('..')) {
    return { ok: false, motivo: 'o destino precisa ser um caminho absoluto do servidor, só com letras, números, ".", "_", "-" e "/"' }
  }
  // O mesmo envelope da escrita, com o destino como alvo: piso, chão e `escrita: true`.
  const decisao = comandoRemotoDeEscrita(amb, `mkdir ${destino}`)
  if (decisao.acao === 'estacionar') return { ok: false, motivo: decisao.motivo }

  const o = isAbsolute(origem) ? origem : resolve(pastaProjeto, origem)
  const dentroDe = (raiz) => {
    const rel = relative(raiz, o)
    return !rel.startsWith('..') && !isAbsolute(rel)
  }
  const extras = (Array.isArray(origensExtras) ? origensExtras : []).filter((r) => typeof r === 'string' && isAbsolute(r))
  if (!dentroDe(pastaProjeto) && !extras.some(dentroDe)) {
    return {
      ok: false,
      motivo: `a origem "${origem}" está fora do projeto (${pastaProjeto}) e da pasta provas/ da atividade ativa (${extras.length ? extras.join(', ') : 'sem atividade ativa: só o projeto vale'}); a origem é uma pasta de um desses dois lugares`
    }
  }
  let st
  try {
    st = statSync(o)
  } catch {
    // B4: numa instância o `dist/` que o passo `build` do mesmo plano vai gerar pode não existir ainda (clone novo). A avaliação de ANTES dos builds a deixa faltar; a de DEPOIS
    // (sem a folga) exige a pasta de verdade, e é a que vale para o cartão e para o envio.
    if (origemPodeFaltar) return { ok: true, host: amb.host, origem: o, destino, arquivos: 0, bytes: 0 }
    return { ok: false, motivo: `a origem "${origem}" não existe nesta VPS` }
  }
  if (!st.isDirectory()) return { ok: false, motivo: `a origem "${origem}" precisa ser uma pasta` }

  let arquivos = 0
  let bytes = 0
  const segredos = []
  for (const nome of readdirSync(o, { recursive: true })) {
    const caminho = join(o, String(nome))
    if (NOME_DE_SEGREDO.test(basename(caminho))) segredos.push(String(nome))
    const s = statSync(caminho)
    if (s.isFile()) {
      arquivos++
      bytes += s.size
    }
  }
  if (segredos.length) return { ok: false, motivo: `a origem tem arquivo com cara de segredo, que não sai da VPS: ${segredos.slice(0, 5).join(', ')}` }
  if (!arquivos) return { ok: false, motivo: `a origem "${origem}" está vazia` }
  return { ok: true, host: amb.host, origem: o, destino, arquivos, bytes }
}

/** `tar` daqui → `ssh host 'mkdir destino && tar -x'`. O `mkdir` sem `-p` falha se o destino já existir ou a mãe faltar. */
function enviarPorTar(origem, host, destino) {
  return new Promise((resolver) => {
    const t1 = normalizarComando(TAR_CMD, ['-C', origem, '-cf', '-', '.'])
    const tar = spawn(t1.cmd, t1.args, { stdio: ['ignore', 'pipe', 'pipe'] })
    // BR (AVALIACAO-FECHAMENTO-REIN, 30/10): além da contagem, a impressão digital do que chegou, no formato de `impressaoDigitalLocal`
    // — o md5 da `app` no ar nunca foi comparado com o da branch, e a conclusão disse que foi.
    const remoto = `mkdir -- '${destino}' && tar -C '${destino}' -xf - && find '${destino}' -type f | wc -l && cd -- '${destino}' && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r md5sum | md5sum`
    const s1 = normalizarComando(SSH_CMD, ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, remoto])
    const ssh = spawn(s1.cmd, s1.args, { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    let fim = false
    const acabar = (r) => {
      if (fim) return
      fim = true
      clearTimeout(t)
      resolver(r)
    }
    const t = setTimeout(() => {
      for (const p of [tar, ssh]) {
        try {
          p.kill('SIGKILL')
        } catch {
          // já morreu
        }
      }
      acabar({ codigo: -1, stdout: out, stderr: `${err}\n(o envio não terminou em ${TIMEOUT_ESCRITA_MS}ms)`.trim() })
    }, TIMEOUT_ESCRITA_MS)
    tar.stdout.pipe(ssh.stdin)
    tar.stderr?.on('data', (d) => (err += d))
    tar.on('error', (e) => acabar({ codigo: -1, stdout: out, stderr: `tar: ${String(e?.message ?? e)}` }))
    ssh.stdout?.on('data', (d) => (out += d))
    ssh.stderr?.on('data', (d) => (err += d))
    ssh.stdin.on('error', () => {}) // o lado remoto pode fechar cedo (mkdir falhou): o motivo vem no stderr
    ssh.on('error', (e) => acabar({ codigo: -1, stdout: out, stderr: String(e?.message ?? e) }))
    ssh.on('close', (codigo) => acabar({ codigo: codigo ?? -1, stdout: out, stderr: err }))
  })
}
/**
 * Envia a pasta já aprovada pelo Jean (o ok é da ferramenta, em arquiteta.ts). A guarda roda de novo aqui.
 *
 * Sob a instância do executor (B3b) o envio vai à VPS, que copia a origem (pelo executor, para uma área de espera) e roda a CLI `envio` com a ficha e a VPN
 * de lá. `cartao` é o id do cartão em que o dono deu o Executar (o executor o confere, com a impressão digital da origem); sem ele a VPS só envia o que a
 * ficha DELA reconhece como destino de prova sem cartão.
 */
export async function enviarParaAmbiente(pastaProjeto, nomeAmbiente, origem, destino, origensExtras = [], { cartao } = {}) {
  const inicio = agora()
  const previa = avaliarEnvio(pastaProjeto, nomeAmbiente, origem, destino, origensExtras)
  if (!previa.ok) return { ok: false, saida: `recusado: ${previa.motivo}`, truncado: false, duracaoMs: agora() - inicio }
  if (naInstancia()) {
    const origemRelativa = origemDoEnvioRelativaACasa(previa.origem, homedir())
    if (origemRelativa === null) {
      return { ok: false, saida: `recusado: a origem "${origem}" não está em projetos/<apelido>/<pasta> nem em atividades/<slug>/provas/ da casa desta instância, ou tem nome que o executor não leva (só letras, números, "_", "." e "-" em cada pasta do caminho), e é de lá que o executor a leva à VPS`, truncado: false, duracaoMs: agora() - inicio }
    }
    const motivoDoDestino = motivoDoDestinoDoEnvioNaInstancia(previa.destino)
    if (motivoDoDestino) return { ok: false, saida: `recusado: ${motivoDoDestino}`, truncado: false, duracaoMs: agora() - inicio }
    return pedirAoAmbientePelaVps({ funcao: 'envio', pastaProjeto, nomeAmbiente, texto: JSON.stringify({ origem: origemRelativa, destino: previa.destino }), ...(cartao ? { cartao } : {}) })
  }
  const resultado = await comVpn(pastaProjeto, () => envioSemVpn(previa))
  return { ...resultado, duracaoMs: agora() - inicio }
}

/** O `tar | ssh` do envio já avaliado, SEM subir/derrubar VPN (mesma razão de `escritaSemVpn`). */
async function envioSemVpn(previa) {
  const r = await enviarPorTar(previa.origem, previa.host, previa.destino)
  const bruta = `${r.stdout}${r.stderr}`.trim()
  if (r.codigo !== 0) {
    const { saida, truncado } = truncarNoFim(bruta || '(sem saída)')
    return { ok: false, saida, truncado, duracaoMs: 0 }
  }
  const { chegaram, remota } = lerSaidaDoEnvio(r.stdout)
  let local = null
  try {
    local = impressaoDigitalLocal(previa.origem)
  } catch {
    local = null
  }
  const diferente = !!remota && !!local && remota !== local
  const conferencia = !remota || !local
    ? 'impressão digital: não conferida (sem o md5 de um dos lados)'
    : diferente
      ? `⚠ impressão digital DIFERENTE: daqui ${local}, lá ${remota} — o que chegou não é o que saiu`
      : `impressão digital ${local}, igual nos dois lados (o que chegou é a pasta do clone)`
  const { saida, truncado } = truncarNoFim(`enviados ${previa.arquivos} arquivo(s) para ${previa.destino}; lá chegaram: ${chegaram}; ${conferencia}`)
  return { ok: !diferente, saida, truncado, duracaoMs: 0 }
}

/**
 * BR: a impressão digital de uma pasta, igual à do servidor (`find . -type f -print0 | LC_ALL=C sort -z | xargs -0 md5sum | md5sum`):
 * o md5 de cada arquivo comum, as linhas "<md5>  ./caminho" em ordem de bytes do caminho, e o md5 do texto inteiro. Link simbólico
 * não entra (o `find -type f` também não o conta).
 */
export function impressaoDigitalLocal(pasta) {
  const linhas = []
  // Anda à mão, sem seguir link: o `readdirSync(..., { recursive: true })` ENTRA em link para pasta e lista o que há do outro lado, e o `find -type f` do
  // servidor (e a cópia do executor, que só leva arquivo comum) não. Com um link de pasta dentro da origem a impressão local divergia da remota e da do
  // executor, e todo envio daquela pasta era recusado como "conteúdo mudou". Pasta vazia e link (de arquivo ou de pasta) não entram.
  const andar = (dir, prefixo) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefixo ? `${prefixo}/${e.name}` : e.name
      if (e.isDirectory()) andar(join(dir, e.name), rel)
      else if (e.isFile()) linhas.push({ chave: Buffer.from(`./${rel}`), linha: `${createHash('md5').update(readFileSync(join(dir, e.name))).digest('hex')}  ./${rel}\n` })
    }
  }
  andar(pasta, '')
  linhas.sort((a, b) => Buffer.compare(a.chave, b.chave))
  return createHash('md5').update(linhas.map((l) => l.linha).join('')).digest('hex')
}

/** A saída do lado remoto do envio: a contagem e, na linha seguinte, a impressão digital ("<md5>  -"). */
export function lerSaidaDoEnvio(stdout) {
  const linhas = String(stdout ?? '').trim().split('\n').map((l) => l.trim()).filter(Boolean)
  return { chegaram: linhas[0] ?? '', remota: /^([0-9a-f]{32})\b/.exec(linhas[1] ?? '')?.[1] ?? null }
}

// ------------------------------------------------- dados de teste e legado, pela VPS (B3b)
//
// Sob a instância do executor os comandos de `dadosDeTeste` (ficha de QA) e o kit de leitura do legado são ESCRITA no servidor do cliente: a instância
// não os roda. Estas funções só pedem à VPS; quem decide e roda (com a ficha DE LÁ) é `ambiente-b3b.mjs`, chamado pelo executor.

/** Pede à VPS os dados de teste `operacao` ('criar' | 'limpar') do ambiente de teste; `cartao` é o id do cartão do dono, quando houve. */
export function dadosDeTesteNaVps(pastaProjeto, nomeAmbiente, operacao, { cartao } = {}) {
  return pedirAoAmbientePelaVps({ funcao: 'dados-de-teste', pastaProjeto, nomeAmbiente, texto: JSON.stringify({ operacao, ambiente: nomeAmbiente }), ...(cartao ? { cartao } : {}) })
}

/** Pede à VPS a leitura do legado (1 a 5 rotas): ela envia o kit DA FICHA DELA ao servidor e roda `ler-api.php`, sem cartão. Nenhum kit local sai daqui. */
export function lerLegadoPelaVps(pastaProjeto, nomeAmbiente, rotas) {
  return pedirAoAmbientePelaVps({ funcao: 'ler-legado', pastaProjeto, nomeAmbiente, texto: JSON.stringify({ rotas }) })
}

// ------------------------------------------------- comandos de prova sem cartão
//
// Decisão do Jean (2026-10-26, item 5): provar duas rotas no teste05 custou 38 cartões — um por `git fetch`, `git checkout`,
// `git pull`, rodar o script de prova, apagar. Num ambiente de TESTE o Jean pré-aprova, na ficha, uma pasta de prova
// (`"provaSemCartao": { "pasta": "/home/atualizador/mikoshi-prova" }`) e uma lista fechada de formas de comando; só elas
// rodam sem cartão. Tudo o mais, no mesmo ambiente, pede o cartão de sempre. Ficha inválida = recurso desligado, nunca erro.

/** Um segmento de caminho de prova: sem barra, sem espaço, sem nada que o shell interprete. */
const SEGMENTO_DE_PROVA = '[A-Za-z0-9._-]+'
const BRANCH_DE_PROVA = '[A-Za-z0-9._/-]+'
/** O que o shell interpretaria: nenhum comando de prova tem isto (o ` 2>&1` do php sai antes do teste). */
const METACARACTERE_DO_SHELL = /[;&|`$<>\n\r\\'"*?(){}[\]~!#]/

function escaparParaRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** O ambiente CRU da ficha: `lerAmbientes` (ambientes.ts) valida e devolve só os campos que conhece, e `provaSemCartao` não é um deles. */
function fichaCruaDoAmbiente(pastaProjeto, nomeAmbiente) {
  const ia = existsSync(join(pastaProjeto, 'docs', '.IA')) ? join(pastaProjeto, 'docs', '.IA') : join(pastaProjeto, '.IA')
  try {
    return JSON.parse(readFileSync(join(ia, 'environment', 'ambientes.json'), 'utf8'))?.[nomeAmbiente] ?? null
  } catch {
    return null
  }
}

/**
 * A pasta de prova da ficha, ou `null` (recurso desligado). Vale só se: o ambiente tem `escrita: true`, o nome NÃO contém
 * `prod` (a mesma ideia de `prefixoDaFicha`), e `pasta` é absoluta, sem `..`, e está dentro de `escritaExtra` (a própria
 * raiz serve) ou ESTRITAMENTE dentro da `pasta` do ambiente — a própria `pasta` do ambiente não: o `rm -rf <pasta>/<sub>`
 * sem cartão apagaria o código do site.
 */
function pastaDeProvaDaFicha(pastaProjeto, nomeAmbiente, amb) {
  if (amb.escrita !== true || nomeAmbiente.toLowerCase().includes('prod')) return null
  const bruta = fichaCruaDoAmbiente(pastaProjeto, nomeAmbiente)?.provaSemCartao?.pasta
  if (typeof bruta !== 'string') return null
  const pasta = bruta.replace(/\/+$/, '')
  if (!/^(?:\/[A-Za-z0-9._-]+)+$/.test(pasta) || pasta.split('/').some((s) => s === '.' || s.includes('..'))) return null
  const semBarraFinal = (r) => r.replace(/\/+$/, '')
  const extras = (amb.escritaExtra ?? []).filter((r) => typeof r === 'string' && r.startsWith('/')).map(semBarraFinal)
  const dentro = extras.some((r) => pasta === r || pasta.startsWith(`${r}/`)) || pasta.startsWith(`${semBarraFinal(amb.pasta)}/`)
  return dentro ? pasta : null
}

/** 14/11 (ponto 6): a pasta de prova válida do ambiente (a mesma régua do atalho sem cartão), ou `null` — o `ler_legado` envia o kit para ela. */
export function pastaDeProvaDoAmbiente(pastaProjeto, nomeAmbiente) {
  return provaDoAmbiente(pastaProjeto, nomeAmbiente).pasta ?? null
}

/** A ficha do ambiente + a pasta de prova válida, ou o motivo de o recurso estar desligado. */
function provaDoAmbiente(pastaProjeto, nomeAmbiente) {
  let ambientes
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    return { motivo: `não consegui ler os ambientes: ${e.message}` }
  }
  const amb = ambientes[nomeAmbiente]
  if (!amb) return { motivo: `ambiente "${nomeAmbiente}" não existe em ambientes.json` }
  const pasta = pastaDeProvaDaFicha(pastaProjeto, nomeAmbiente, amb)
  if (!pasta) return { motivo: 'a ficha deste ambiente não tem uma "provaSemCartao" válida (ambiente de teste com escrita, pasta absoluta dentro de escritaExtra)' }
  return { amb, pasta }
}

/**
 * Este comando de escrita é de PROVA PRÉ-APROVADA e dispensa o cartão? Chamado por `executar_no_ambiente` DEPOIS de
 * `avaliarEscrita` aceitar (a guarda de sempre continua valendo e é refeita aqui). Só devolve `semCartao: true` para uma
 * destas formas EXATAS (regex ancorada; nada de `;`, `&&`, `||`, `|`, crase, `$(`, `>`/`<` — só o sufixo ` 2>&1` no php):
 *  1. `git fetch origin` | `git fetch origin <b>`
 *  2. `git checkout -B <b> origin/<b>` | `git checkout <b>`
 *  3. `git pull --ff-only origin <b>`
 *  4. `php <pasta>/<sub>[/<sub>[/<sub>]]/<arquivo>.php [--chave[=valor] | valor]… [2>&1]` (14/11: até 3 níveis e posicional)
 *  5. `rm -rf <pasta>/<sub>` (um subdiretório direto; nunca a própria pasta)
 * `<b>` é uma das `branchesPermitidas` (as da atividade ativa; quem chama as acha) ou a `branchBase` da ficha — para devolver
 * o ambiente à base depois do merge. `<pasta>` é a `provaSemCartao.pasta` da ficha.
 */
export function comandoDeProvaSemCartao(pastaProjeto, nomeAmbiente, cmd, branchesPermitidas = []) {
  const nao = (motivo) => ({ semCartao: false, motivo })
  if (typeof cmd !== 'string' || !cmd.trim()) return nao('comando vazio')
  const prova = provaDoAmbiente(pastaProjeto, nomeAmbiente)
  if (!prova.pasta) return nao(prova.motivo)
  const { amb, pasta } = prova
  // A guarda de sempre, refeita: a ficha pode ter mudado e este atalho nunca é mais largo que ela.
  const guarda = comandoRemotoDeEscrita(amb, cmd)
  if (guarda.acao === 'estacionar') return nao(guarda.motivo)

  const ehPhp = cmd.startsWith('php ')
  const corpo = ehPhp ? cmd.replace(/ 2>&1$/, '') : cmd
  if (METACARACTERE_DO_SHELL.test(corpo)) return nao('o comando tem caractere que o shell interpretaria; o atalho sem cartão só vale para as formas exatas da lista')

  const permitidas = new Set(
    [...(Array.isArray(branchesPermitidas) ? branchesPermitidas : []), amb.branchBase].filter(
      (b) => typeof b === 'string' && new RegExp(`^${BRANCH_DE_PROVA}$`).test(b) && !b.startsWith('-') && !b.includes('..')
    )
  )
  const sim = { semCartao: true }
  const branchOk = (b) => (permitidas.has(b) ? sim : nao(`a branch "${b}" não é da atividade ativa nem a base do ambiente (${amb.branchBase})`))
  let m
  if ((m = corpo.match(new RegExp(`^git fetch origin(?: (${BRANCH_DE_PROVA}))?$`)))) return m[1] === undefined ? sim : branchOk(m[1])
  if ((m = corpo.match(new RegExp(`^git checkout -B (${BRANCH_DE_PROVA}) origin/(${BRANCH_DE_PROVA})$`)))) return m[1] === m[2] ? branchOk(m[1]) : nao('o checkout -B tem de ser <b> origin/<b>, a mesma branch')
  if ((m = corpo.match(new RegExp(`^git checkout (${BRANCH_DE_PROVA})$`)))) return branchOk(m[1])
  if ((m = corpo.match(new RegExp(`^git pull --ff-only origin (${BRANCH_DE_PROVA})$`)))) return branchOk(m[1])

  const e = escaparParaRegex(pasta)
  const segmentoRuim = (s) => s === '.' || s.includes('..')
  if (ehPhp) {
    // 14/11 (ponto 5 da avaliação da semana, docs/AVALIACAO-PONTO-5-FERRAMENTAS.md): até 3 níveis de pasta dentro da pasta de prova e
    // argumento posicional simples. Na semana de 09/11, 10 dos 15 cartões de comando do Jean eram `php` do kit de prova a dois níveis de pasta
    // ou com argumento posicional, e cada um gastava também o teto de escritas soltas da fase.
    const arg = '(?:--[A-Za-z][A-Za-z0-9_-]*(?:=[\\p{L}0-9._,:/@%+=-]+)?|[\\p{L}0-9._,:/@%+=][\\p{L}0-9._,:/@%+=-]*)'
    m = corpo.match(new RegExp(`^php ${e}/((?:${SEGMENTO_DE_PROVA}/){1,3})(${SEGMENTO_DE_PROVA}\\.php)((?: ${arg})*)$`, 'u'))
    if (m && !m[1].split('/').filter(Boolean).some(segmentoRuim) && !m[2].includes('..') && !m[3].includes('..')) return sim
    return nao(`o php sem cartão é só "php ${pasta}/<sub>[/<sub>…]/<arquivo>.php [--chave[=valor] | valor]…" (até 3 níveis de pasta), com argumentos simples`)
  }
  m = corpo.match(new RegExp(`^rm -rf ${e}/(${SEGMENTO_DE_PROVA})/?$`))
  if (m && !segmentoRuim(m[1])) return sim
  return nao('este comando não é uma das formas de prova pré-aprovadas na ficha (git fetch/checkout/pull da branch da atividade, php e rm -rf dentro da pasta de prova)')
}

/** O ENVIO para `<pasta de prova>/<sub>` (subdiretório direto, novo) também dispensa o cartão. Quem chama já passou por `avaliarEnvio`. */
export function envioDeProvaSemCartao(pastaProjeto, nomeAmbiente, destino) {
  const prova = provaDoAmbiente(pastaProjeto, nomeAmbiente)
  if (!prova.pasta) return { semCartao: false, motivo: prova.motivo }
  const m = typeof destino === 'string' ? destino.match(new RegExp(`^${escaparParaRegex(prova.pasta)}/(${SEGMENTO_DE_PROVA})$`)) : null
  if (!m || m[1] === '.' || m[1].includes('..')) return { semCartao: false, motivo: `o destino sem cartão é um subdiretório direto de ${prova.pasta}` }
  const guarda = comandoRemotoDeEscrita(prova.amb, `mkdir ${destino}`)
  if (guarda.acao === 'estacionar') return { semCartao: false, motivo: guarda.motivo }
  return { semCartao: true }
}

// ------------------------------------------------- publicação com um ok só
//
// Decisão do Jean (2026-10-26, item 5 da reavaliação): a publicação do site de 24/10 teve OITO cartões — um por comando
// de escrita (`executar_no_ambiente`) e um por envio (`enviar_ao_ambiente`). Aqui o plano inteiro é avaliado ANTES do Jean
// (cada passo pela mesma guarda de sempre), roda numa só subida de VPN, para no primeiro passo que falha e, se todos
// passam, roda as conferências. O ok é da ferramenta (`publicar_no_ambiente`, em arquiteta.ts); nada daqui roda sem ele.

/** Quantos passos e quantas conferências um plano aceita. */
// 04/11 (item 9): era 2, e a publicação de um envio só virou um `ls` de enfeite para passar pela guarda. O cartão com conferências vale para um passo também.
export const MINIMO_DE_PASSOS_DO_PLANO = 1
// 12/11 (7.6b e 7.7b da REIN): a publicação da Api + Web pela receita da ficha tem 16 a 24 passos (envio, troca e backup por pasta,
// migrate, caches, build); com teto 15 a Arquiteta recortava o plano e perdia um passo da receita. A tela já dizia 25 (arquiteta.ts).
export const MAXIMO_DE_PASSOS_DO_PLANO = 25
export const MAXIMO_DE_CONFERENCIAS = 5

/** O teto de espera de uma conferência por endereço — o site que acabou de trocar já responde, ou o plano falhou. */
const TIMEOUT_CONFERENCIA_MS = Number(process.env.AMBIENTE_TIMEOUT_CONFERENCIA_MS) || 20_000
/** Do corpo da resposta só se olha o começo: o texto esperado (uma versão, um título) está lá. */
const LIMITE_CORPO_DA_CONFERENCIA = 1024 * 1024

/**
 * O comando de LEITURA pode ser usado numa conferência? A MESMA guarda do `consultar_ambiente` (`comandoRemotoPermitido`),
 * sem tocar no servidor — como `avaliarEscrita`, para a recusa vir ANTES do cartão do Jean.
 */
export function avaliarLeitura(pastaProjeto, nomeAmbiente, cmd) {
  let ambientes
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    return { ok: false, motivo: `não consegui ler os ambientes: ${e.message}` }
  }
  const amb = ambientes[nomeAmbiente]
  if (!amb) return { ok: false, motivo: `ambiente "${nomeAmbiente}" não existe em ambientes.json (opções: ${Object.keys(ambientes).join(', ') || '(nenhuma)'})` }
  const decisao = comandoRemotoPermitido(amb, cmd)
  if (decisao.acao === 'estacionar') return { ok: false, motivo: decisao.motivo }
  return { ok: true, amb }
}

/** Endereços desta própria máquina ou de metadados de nuvem: a conferência é do site PUBLICADO, e dali a Arquiteta leria serviços internos da VPS. */
function ehEnderecoInterno(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  return (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h === '0.0.0.0' ||
    h === '::' ||
    h === '::1' ||
    /^127\./.test(h) ||
    /^169\.254\./.test(h) ||
    h === 'metadata.google.internal'
  )
}

/**
 * O endereço pode ser conferido? Só http(s), sem usuário/senha no endereço (segredo no cartão e no log) e fora dos
 * endereços internos da VPS. `AMBIENTE_CONFERIR_LOCAL=1` libera o interno — só para o teste, que sobe um servidor em 127.0.0.1.
 */
export function avaliarEndereco(url) {
  if (typeof url !== 'string' || !url.trim()) return { ok: false, motivo: 'o endereço da conferência está vazio' }
  if (url.length > 500) return { ok: false, motivo: 'o endereço da conferência passa de 500 caracteres' }
  let u
  try {
    u = new URL(url.trim())
  } catch {
    return { ok: false, motivo: `"${url.slice(0, 80)}" não é um endereço válido (use http:// ou https://)` }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, motivo: `"${u.protocol}" não vale: a conferência é só por http:// ou https://` }
  if (u.username || u.password) return { ok: false, motivo: 'sem usuário nem senha dentro do endereço' }
  if (!process.env.AMBIENTE_CONFERIR_LOCAL && ehEnderecoInterno(u.hostname)) {
    return { ok: false, motivo: `${u.hostname} é um endereço desta própria máquina ou de metadados — a conferência é do site publicado` }
  }
  return { ok: true, url: u.toString() }
}

/** Lê o corpo da resposta até o limite — site que devolve um arquivo enorme não enche a memória da ponte. */
async function lerCorpoAteOLimite(resp) {
  if (!resp.body) return ''
  const leitor = resp.body.getReader()
  const partes = []
  let total = 0
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) break
    partes.push(Buffer.from(value))
    total += value.length
    if (total >= LIMITE_CORPO_DA_CONFERENCIA) {
      try {
        await leitor.cancel()
      } catch {
        // já fechou
      }
      break
    }
  }
  return Buffer.concat(partes).toString('utf8')
}

/**
 * GET no endereço publicado e confere o status e/ou o texto esperado. Sem `esperadoStatus`, vale qualquer 2xx. Não segue
 * redirecionamento (3xx é um status como outro: quem espera 301 diz `esperadoStatus: 301`). Nunca lança.
 */
export async function conferirEndereco(url, { esperadoTexto, esperadoStatus } = {}) {
  const inicio = agora()
  const guarda = avaliarEndereco(url)
  if (!guarda.ok) return { ok: false, saida: `recusado: ${guarda.motivo}`, duracaoMs: 0 }
  const controle = new AbortController()
  const temporizador = setTimeout(() => controle.abort(), TIMEOUT_CONFERENCIA_MS)
  try {
    const resp = await fetch(guarda.url, {
      method: 'GET',
      redirect: 'manual',
      signal: controle.signal,
      headers: { 'user-agent': 'mikoshi-conferencia', 'cache-control': 'no-cache' }
    })
    const corpo = await lerCorpoAteOLimite(resp)
    const statusOk = esperadoStatus !== undefined ? resp.status === esperadoStatus : resp.status >= 200 && resp.status < 300
    const textoOk = esperadoTexto === undefined || corpo.includes(esperadoTexto)
    const linhas = [`HTTP ${resp.status}${esperadoStatus !== undefined ? ` (esperado ${esperadoStatus}) — ${statusOk ? 'confere' : 'NÃO confere'}` : statusOk ? ' (2xx)' : ' (esperado 2xx) — NÃO confere'}`]
    if (esperadoTexto !== undefined) linhas.push(`texto "${esperadoTexto}": ${textoOk ? 'encontrado' : 'NÃO encontrado'}`)
    if (!(statusOk && textoOk)) linhas.push(`começo da resposta: ${corpo.replace(/\s+/g, ' ').trim().slice(0, 200) || '(vazia)'}`)
    return { ok: statusOk && textoOk, saida: linhas.join('\n'), duracaoMs: agora() - inicio }
  } catch (e) {
    const motivo = e?.name === 'AbortError' ? `não respondeu em ${TIMEOUT_CONFERENCIA_MS}ms` : String(e?.cause?.code || e?.message || e)
    return { ok: false, saida: `não consegui chamar o endereço: ${motivo}`, duracaoMs: agora() - inicio }
  } finally {
    clearTimeout(temporizador)
  }
}

/** O teto do GET rápido que antecede o cartão: quem não responde em segundos não vai provar nada depois do deploy. */
const TIMEOUT_ENDERECO_ANTES_MS = Number(process.env.AMBIENTE_TIMEOUT_ENDERECO_ANTES_MS) || 6_000

/**
 * As conferências por ENDEREÇO respondem? Roda ANTES do cartão do Jean (depois de `avaliarPlano` aceitar o plano) e devolve a
 * lista de problemas, vazia se todos responderam. Qualquer STATUS vale, até 404/500 — o site ainda não foi publicado, e é a
 * conferência de depois que prova a versão; só "sem status" (DNS, conexão recusada, tempo) recusa.
 *
 * 26/10 (REIN, publicação do Web): a conferência apontava para um host que nem responde; o Jean aprovou o plano, os passos
 * rodaram e só a conferência final denunciou o endereço. É um GET desta VPS, FORA da VPN do projeto: a mensagem diz isso, e
 * quem tem site que só existe atrás da VPN confere por `comando` (leitura no servidor) em vez de por `url`.
 */
export async function verificarEnderecosAntes(conferencias) {
  const problemas = []
  for (const c of conferencias ?? []) {
    if (c?.tipo !== 'url') continue
    const guarda = avaliarEndereco(c.url)
    if (!guarda.ok) continue // já saiu em `avaliarPlano`
    const controle = new AbortController()
    const temporizador = setTimeout(() => controle.abort(), TIMEOUT_ENDERECO_ANTES_MS)
    try {
      const resp = await fetch(guarda.url, { method: 'GET', redirect: 'manual', signal: controle.signal, headers: { 'user-agent': 'mikoshi-conferencia', 'cache-control': 'no-cache' } })
      try {
        await resp.body?.cancel()
      } catch {
        // já fechou
      }
    } catch (e) {
      const motivo = e?.name === 'AbortError' ? `sem resposta em ${TIMEOUT_ENDERECO_ANTES_MS}ms` : String(e?.cause?.code || e?.message || e)
      problemas.push(
        `conferência ${c.n} (${c.url}): o endereço não responde (${motivo}) — testei desta VPS, fora da VPN do projeto, antes de perguntar ao Jean; confira o endereço, ou, se o site só existe atrás da VPN, confira por \`comando\` (leitura no servidor)`
      )
    } finally {
      clearTimeout(temporizador)
    }
  }
  return problemas
}

/**
 * O PLANO inteiro, avaliado antes de perguntar ao Jean. Cada passo passa pela guarda que passaria sozinho
 * (`avaliarEscrita` para comando, `avaliarEnvio` para envio) e cada conferência pela de leitura / de endereço. Devolve TODOS
 * os problemas de uma vez (a Arquiteta corrige o plano numa volta só), nunca um a um.
 *
 * Passo: `{ tipo: 'comando', comando }`, `{ tipo: 'enviar', origem, destino }` ou `{ tipo: 'build', repositorio, comando }`.
 * Conferência: `{ comando?, url?, esperadoTexto?, esperadoStatus? }` — exatamente um de `comando`/`url`; por endereço, ao
 * menos um dos esperados. `origensExtras`: as raízes extras de origem dos passos de envio (a `provas/` da atividade — ver
 * `avaliarEnvio`). `opcoes.depoisDosBuilds` (B4, só numa instância): a origem de um `enviar` pode ainda não existir, porque o passo `build` do mesmo plano a gera.
 * `opcoes.repositorios`: o mapa `{ nome: pastaAbsoluta }` dos repositórios do projeto, que a Arquiteta
 * passa (a ponte não conhece os repositórios) — sem ele nenhum passo `build` passa.
 *
 * FLUXO-V3 F2 (30/10): o passo `build` roda NESTA VPS (a máquina da ponte), na pasta do repositório, nunca no servidor. O
 * comando tem de ser EXATAMENTE o `publicacao.build[repositorio]` da ficha do ambiente (a receita é dado, não sugestão), e
 * todo `build` vem ANTES do primeiro `enviar` — o envio do dist pressupõe o build. Antes era uma fase do dev no plano da
 * atividade: um ciclo inteiro (decidir teste, executor, julgar) para um `npm run build`.
 */
export function avaliarPlano(pastaProjeto, nomeAmbiente, passos, conferencias = [], origensExtras = [], opcoes = {}) {
  let ambientes
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    return { ok: false, problemas: [`não consegui ler os ambientes: ${e.message}`], itens: [], conferencias: [] }
  }
  const amb = ambientes[nomeAmbiente]
  if (!amb) {
    return { ok: false, problemas: [`ambiente "${nomeAmbiente}" não existe em ambientes.json (opções: ${Object.keys(ambientes).join(', ') || '(nenhuma)'})`], itens: [], conferencias: [] }
  }
  const problemas = []
  if (!Array.isArray(passos) || passos.length < MINIMO_DE_PASSOS_DO_PLANO || passos.length > MAXIMO_DE_PASSOS_DO_PLANO) {
    problemas.push(`o plano tem de ter de ${MINIMO_DE_PASSOS_DO_PLANO} a ${MAXIMO_DE_PASSOS_DO_PLANO} passos (veio ${Array.isArray(passos) ? passos.length : 0})`)
  }
  if (!Array.isArray(conferencias) || conferencias.length > MAXIMO_DE_CONFERENCIAS) {
    problemas.push(`no máximo ${MAXIMO_DE_CONFERENCIAS} conferências (vieram ${Array.isArray(conferencias) ? conferencias.length : '?'})`)
  }
  if (problemas.length) return { ok: false, problemas, itens: [], conferencias: [] }

  const itens = []
  const destinosCriados = new Map()
  /** O número do primeiro `enviar` já visto: um `build` depois dele chega tarde (o dist já foi). */
  let primeiroEnvio = 0
  /** B4: o número do primeiro passo que toca o servidor (`comando` ou `enviar`). Sob a instância o `build` roda ali, ANTES de o plano ir inteiro à VPS. */
  let primeiroNoServidor = 0
  const mapaDeRepositorios = opcoes && typeof opcoes.repositorios === 'object' && opcoes.repositorios ? opcoes.repositorios : null
  passos.forEach((p, i) => {
    const n = i + 1
    if (p?.tipo === 'build') {
      const repositorio = typeof p.repositorio === 'string' ? p.repositorio.trim() : ''
      const comando = typeof p.comando === 'string' ? p.comando.trim() : ''
      const rotulo = `build ${repositorio || '?'}: \`${comando || '?'}\``
      if (!repositorio || !comando) {
        problemas.push(`passo ${n} (build): falta "repositorio" ou "comando"`)
        return
      }
      const daFicha = amb.publicacao?.build?.[repositorio]
      if (typeof daFicha !== 'string') {
        problemas.push(`passo ${n} (${rotulo}): a receita de publicação de "${nomeAmbiente}" (ficha, campo publicacao.build) não declara build para ${repositorio}${amb.publicacao?.build ? ` — só para ${Object.keys(amb.publicacao.build).join(', ')}` : ' (a ficha não tem publicacao.build)'}; o passo build só existe para o que a receita exige`)
      } else if (daFicha.trim() !== comando) {
        problemas.push(`passo ${n} (${rotulo}): o comando tem de ser EXATAMENTE o da receita da ficha: \`${daFicha}\` — a receita é dado do projeto, não sugestão; se o comando certo mudou, é a ficha que muda`)
      }
      if (!mapaDeRepositorios) {
        problemas.push(`passo ${n} (${rotulo}): a ponte não recebeu o mapa dos repositórios do projeto (a Arquiteta passa \`opcoes.repositorios\`), e sem ele não sei em que pasta desta VPS o build roda — o passo build é recusado`)
      } else if (typeof mapaDeRepositorios[repositorio] !== 'string' || !mapaDeRepositorios[repositorio]) {
        problemas.push(`passo ${n} (${rotulo}): o repositório "${repositorio}" não é deste projeto (os que existem: ${Object.keys(mapaDeRepositorios).join(', ') || '(nenhum)'})`)
      } else if (!existsSync(mapaDeRepositorios[repositorio])) {
        problemas.push(`passo ${n} (${rotulo}): a pasta do repositório ${repositorio} (${mapaDeRepositorios[repositorio]}) não existe nesta VPS`)
      }
      if (primeiroEnvio) problemas.push(`passo ${n} (${rotulo}): o build tem de vir ANTES do primeiro "enviar" (passo ${primeiroEnvio}) — o envio do dist pressupõe o build`)
      // B4: numa instância os builds rodam na própria instância (é lá que está o código) e só então o resto do plano vai à VPS numa chamada só; um build no meio
      // do plano exigiria ir e voltar. Na VPS de sempre a ordem continua livre (só o `enviar` conta, acima).
      else if (naInstancia() && primeiroNoServidor) problemas.push(`passo ${n} (${rotulo}): numa atividade que roda numa instância do notebook os builds rodam NA INSTÂNCIA, antes de o plano ir ao servidor, e têm de vir todos ANTES do primeiro passo que toca o servidor (o passo ${primeiroNoServidor}); ponha os builds no começo do plano`)
      itens.push({ n, tipo: 'build', rotulo, repositorio, comando, pasta: mapaDeRepositorios?.[repositorio] })
      return
    }
    if (p?.tipo === 'enviar') {
      const rotulo = `enviar \`${p.origem}\` → \`${p.destino}\``
      if (!primeiroEnvio) primeiroEnvio = n
      if (!primeiroNoServidor) primeiroNoServidor = n
      if (typeof p.origem !== 'string' || !p.origem.trim() || typeof p.destino !== 'string' || !p.destino.trim()) {
        problemas.push(`passo ${n} (enviar): falta "origem" ou "destino"`)
        return
      }
      const previa = avaliarEnvioDaGuarda(pastaProjeto, nomeAmbiente, p.origem, p.destino, origensExtras, { origemPodeFaltar: opcoes?.depoisDosBuilds === true && naInstancia() })
      if (!previa.ok) problemas.push(`passo ${n} (${rotulo}): ${previa.motivo}`)
      else if (destinosCriados.has(p.destino)) problemas.push(`passo ${n} (${rotulo}): o passo ${destinosCriados.get(p.destino)} já cria esse destino, e o envio nunca sobrescreve`)
      else destinosCriados.set(p.destino, n)
      itens.push({ n, tipo: 'enviar', rotulo, origem: p.origem, destino: p.destino, previa })
      return
    }
    if (p?.tipo === 'comando') {
      if (!primeiroNoServidor) primeiroNoServidor = n
      if (typeof p.comando !== 'string' || !p.comando.trim()) {
        problemas.push(`passo ${n} (comando): o comando está vazio`)
        return
      }
      const rotulo = `\`${p.comando}\``
      const previa = avaliarEscritaDaGuarda(pastaProjeto, nomeAmbiente, p.comando)
      if (!previa.ok) problemas.push(`passo ${n} (${rotulo}): ${previa.motivo}`)
      else {
        // 26/10 (REIN): `mv 6.6.0 6.6.0.anterior` querendo a pasta do Web (escritaExtra) cairia em <pasta>/6.6.0 e só
        // falharia no passo 2, depois do ok do Jean. Com `escritaExtra`, o relativo de mv/cp/rm/ln não vale num plano.
        const relativos = caminhosRelativosDeEscrita(amb, p.comando)
        if (relativos.length) {
          problemas.push(
            `passo ${n} (${rotulo}): os comandos rodam em ${amb.pasta}, e o caminho relativo ${relativos.map((r) => `\`${r}\``).join(', ')} cairia ali; use caminho absoluto para mexer em ${amb.escritaExtra.join(', ')}`
          )
        }
      }
      itens.push({ n, tipo: 'comando', rotulo, comando: p.comando, previa })
      return
    }
    problemas.push(`passo ${n}: "tipo" tem de ser "comando", "enviar" ou "build"`)
  })

  const confs = []
  conferencias.forEach((c, i) => {
    const n = i + 1
    const temComando = typeof c?.comando === 'string' && c.comando.trim()
    const temUrl = typeof c?.url === 'string' && c.url.trim()
    if (!!temComando === !!temUrl) {
      problemas.push(`conferência ${n}: informe exatamente um entre "comando" (leitura no ambiente) e "url" (endereço http/https)`)
      return
    }
    if (temUrl) {
      if (c.esperadoTexto === undefined && c.esperadoStatus === undefined) {
        problemas.push(`conferência ${n} (${c.url}): diga o que esperar — "esperado_texto" e/ou "esperado_status" (um endereço que só "responde" não prova a versão)`)
        return
      }
      const g = avaliarEndereco(c.url)
      if (!g.ok) problemas.push(`conferência ${n} (${c.url}): ${g.motivo}`)
      confs.push({ n, tipo: 'url', rotulo: c.url, url: c.url, esperadoTexto: c.esperadoTexto, esperadoStatus: c.esperadoStatus })
      return
    }
    const g = avaliarLeitura(pastaProjeto, nomeAmbiente, c.comando)
    if (!g.ok) problemas.push(`conferência ${n} (\`${c.comando}\`): ${g.motivo}`)
    confs.push({ n, tipo: 'comando', rotulo: `\`${c.comando}\``, comando: c.comando, esperadoTexto: c.esperadoTexto, ...(c.esperadoVazio === true ? { esperadoVazio: true } : {}) })
  })
  return {
    ok: problemas.length === 0,
    problemas,
    itens,
    conferencias: confs,
    host: amb.host,
    pasta: amb.pasta,
    // 04/11 (item 4): o `reload` da receita é o que torna o código novo visível (opcache sem revalidação); a Arquiteta marca a atividade até o Jean rodar.
    ...(typeof amb.publicacao?.reload === 'string' && amb.publicacao.reload.trim() ? { reloadAposPublicar: amb.publicacao.reload.trim() } : {}),
    ...(Array.isArray(amb.escritaExtra) ? { escritaExtra: amb.escritaExtra } : {}),
    ...(amb.publicaNoOkDoPlano === true ? { publicaNoOkDoPlano: true } : {}),
    ...(reloadAutomaticoDaFicha(amb) ? { reloadAutomatico: reloadAutomaticoDaFicha(amb) } : {})
  }
}

/** O teto de um passo `build` do plano (F2): um `npm ci && vite build` do Web da REIN leva minutos, não dezenas. Override só para teste. */
const TIMEOUT_BUILD_MS = Number(process.env.AMBIENTE_TIMEOUT_BUILD_MS) || 10 * 60_000

/**
 * O passo `build` de um plano aprovado: o comando da receita, como string de shell (é o que o Jean escreveu na ficha:
 * `VITE_BASE=… npm run build`), com `cwd` na pasta do repositório NESTA VPS. Nunca no servidor, nunca por SSH. A variável
 * `MIKOSHI_PLANO_BUILD=1` diz ao script de build de quem quiser saber que é a plataforma rodando. Saída (stdout+stderr)
 * truncada pelo fim como os outros passos; `ok` pelo exit code 0; estourou o teto, mata e devolve `ok: false`.
 */
function rodarBuildLocal(item) {
  return new Promise((resolve) => {
    let proc
    try {
      // Fora do Windows o filho nasce no próprio grupo de processos, para o teto matar o `npm` E o que ele abriu (o vite).
      proc = spawn(item.comando, { shell: true, cwd: item.pasta, env: { ...process.env, MIKOSHI_PLANO_BUILD: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    } catch (e) {
      resolve({ ok: false, saida: `não consegui iniciar o build: ${String(e?.message ?? e)}`, truncado: false })
      return
    }
    let out = ''
    let resolvido = false
    const finalizar = (ok, extra = '') => {
      if (resolvido) return
      resolvido = true
      clearTimeout(t)
      const { saida, truncado } = truncarNoFim(`${out}${extra}`.trim())
      resolve({ ok, saida: saida || '(sem saída)', truncado })
    }
    const t = setTimeout(() => {
      try {
        if (process.platform !== 'win32') process.kill(-proc.pid, 'SIGKILL')
        else proc.kill('SIGKILL')
      } catch {
        // já pode ter morrido
      }
      finalizar(false, `\n(o build não terminou em ${TIMEOUT_BUILD_MS}ms e foi morto)`)
    }, TIMEOUT_BUILD_MS)
    proc.stdout?.on('data', (d) => (out += d))
    proc.stderr?.on('data', (d) => (out += d))
    proc.on('close', (codigo) => finalizar(codigo === 0, codigo === 0 ? '' : `\n(exit code ${codigo ?? '?'})`))
    proc.on('error', (e) => finalizar(false, `\n${String(e?.message ?? e)}`))
  })
}

/**
 * 04/11: o único `systemctl` que a plataforma roda, e só quando a ficha marca `publicacao.reloadAutomatico` e o comando é exatamente
 * `sudo systemctl reload <serviço>`. O "piso permanente" da guarda continua valendo para todo o resto: isto não passa por `comandoRemotoDeEscrita`,
 * e nenhum agente escolhe o comando, que vem da ficha. `sudo -n`: sem a regra no servidor ele falha na hora, em vez de esperar senha. `null` = desligado. Pura.
 */
export function reloadAutomaticoDaFicha(amb) {
  if (amb?.publicacao?.reloadAutomatico !== true || typeof amb.publicacao.reload !== 'string') return null
  const m = /^sudo systemctl reload ([a-z0-9][a-z0-9.@_-]*)$/.exec(amb.publicacao.reload.trim())
  if (!m) return null
  const php = /^php(\d+\.\d+)-fpm$/.exec(m[1])
  return { servico: m[1], comando: `sudo -n systemctl reload ${m[1]}`, medir: php ? `ps -o pid,lstart,comm -C php-fpm${php[1]}` : null }
}

/** O reload e a medida dele, dentro da VPN do plano. O motivo de falhar volta na saída; a publicação em si já aconteceu. */
async function rodarReloadAutomatico(alvo, reload) {
  const r = await leituraSemVpn(alvo, reload.comando)
  if (!r.ok) return { ok: false, comando: reload.comando, saida: r.saida }
  const medida = reload.medir ? await leituraSemVpn(alvo, reload.medir) : null
  return { ok: true, comando: reload.comando, saida: medida?.saida ?? '' }
}

/**
 * Roda o plano JÁ APROVADO pelo Jean (o ok é da ferramenta; esta função nunca é chamada sem ele, e por isso não tem CLI).
 * A guarda roda de novo (a ficha do ambiente pode ter mudado entre a pergunta e o ok). Uma subida de VPN para tudo. Para no
 * primeiro passo que falha — os seguintes ficam `nao-rodou` — e NÃO desfaz nada. Só com todos os passos ok roda as
 * conferências. Devolve, por passo e por conferência: `estado` ('rodou' | 'falhou' | 'nao-rodou'), `ok`, `saida`, `duracaoMs`.
 * O passo `build` (F2) roda aqui nesta VPS, na mesma ordem e com a mesma regra de parada: build que falha, plano parado.
 */
/**
 * 14/11 (REIN, task 22462): a receita da ficha guarda UM backup por publicação (`mv <pasta> <pasta>.pubNN`), mas nenhum plano
 * apagava os anteriores, e em duas semanas a homologação juntou 20 na web e 33 na api. Quem limpa agora é a ponte: apaga os
 * `<pasta>.pubNN` irmãos dos que o plano criou. Só os nomes da receita entram: `.anterior-*` e outros nomes foram feitos à mão.
 *
 * 18/11 (REIN, task 22462 de novo): o plano depois do merge (`aposMerge` da ficha, 15/11) nomeia o backup pelo commit publicado
 * (`app.pub-7c5ecb8`, do `{sha7:Repo}`), e a limpeza só reconhecia `.pub<número>`: nenhum plano novo limpava mais nada, e em 18/11
 * a homologação tinha 22 backups de novo. Os dois nomes são da receita: `.pub<número>[letra]` e `.pub-<commit>[-letra]` (a letra é
 * a republicação, `planoParaRepublicar`). Um nome feito à mão como `.pub-backup` não é commit (tem letra fora do hexadecimal).
 *
 * 24/11 (REIN, task 22462, quarta vez): em 22/11 a troca do Web foi feita, mas a conferência `/api/v1/versao` deu 409 por motivo
 * externo; a limpeza só rodava com TODAS as conferências ok, e a `web/6.6.0.1.pub-543716e` ficou esquecida no servidor. Decisão do
 * responsável da Rein e do Jean: NENHUMA pasta de backup fica no servidor, nunca. O backup é o git; voltar é publicar de novo o
 * commit anterior. A `.pub` só existe durante a troca (segundos). Por isso a limpeza roda sempre que todos os passos rodaram,
 * logo depois deles (e do reload), sem depender das conferências, e não mantém nenhum `.pub` (nem o recém-criado, nem os da
 * atividade) — durante a atividade e depois do merge. Passo que falhou: nada se apaga (a troca pode ter parado no meio, e a
 * `.pub` ser a única cópia servível).
 */
const SUFIXO_PUB = String.raw`\.pub(?:[0-9]+[a-z]?|-[0-9a-f]{7,40}(?:-[a-z])?)`
const MV_PARA_PUB = new RegExp(String.raw`^mv\s+(?:-[a-zA-Z]+\s+)*(\S+?)\/?\s+(\S+?${SUFIXO_PUB})\/?\s*$`)

/** Os backups `.pubNN`/`.pub-<commit>` que os `mv` do plano criam, em caminho absoluto (o relativo é da pasta do ambiente, onde o passo roda). */
export function backupsPubDoPlano(itens, pastaDoAmbiente) {
  const base = String(pastaDoAmbiente ?? '').replace(/\/$/, '')
  const absoluto = (p) => (p.startsWith('/') ? p : `${base}/${p}`)
  const out = []
  for (const item of itens ?? []) {
    if (item?.tipo !== 'comando' || typeof item.comando !== 'string') continue
    const m = item.comando.trim().match(MV_PARA_PUB)
    if (!m) continue
    const origem = absoluto(m[1])
    const backup = absoluto(m[2])
    if (backup.startsWith(`${origem}.pub`)) out.push({ origem, backup })
  }
  return out
}

/** Dos caminhos listados no servidor, os backups da receita de `<origem>` que saem: nunca a própria origem, nunca um dos que ficam. */
export function backupsVelhos(listados, origem, manter) {
  const escapado = origem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const padrao = new RegExp(`^${escapado}${SUFIXO_PUB}$`)
  const fica = new Set((manter ?? []).map((b) => String(b).replace(/\/$/, '')))
  return listados.map((l) => String(l).trim().replace(/\/$/, '')).filter((l) => padrao.test(l) && !fica.has(l))
}

const citar = (p) => `'${String(p).replace(/'/g, "'\\''")}'`

/** Lista e apaga TODAS as pastas `.pub` da receita das pastas trocadas pelo plano (nenhum backup fica). `null` quando o plano não criou `.pub`. */
async function limparBackupsVelhos(alvo, itens) {
  const criados = backupsPubDoPlano(itens, alvo.pasta)
  if (!criados.length) return null
  const apagar = []
  for (const origem of new Set(criados.map((c) => c.origem))) {
    const lido = await leituraSemVpn(alvo, `ls -1d -- ${citar(origem)}.pub* 2>/dev/null || true`)
    apagar.push(...backupsVelhos(lido.saida.split('\n'), origem, []))
  }
  const unicos = [...new Set(apagar)]
  if (!unicos.length) return { ok: true, apagados: [], saida: '' }
  const r = await escritaSemVpn(alvo, `rm -rf -- ${unicos.map(citar).join(' ')}`)
  return { ok: r.ok, apagados: r.ok ? unicos : [], saida: r.saida }
}

export async function executarPlano(pastaProjeto, nomeAmbiente, passos, conferencias = [], origensExtras = [], opcoes = {}) {
  const inicio = agora()
  // B4: sob a instância o plano NÃO passa por aqui. A ferramenta roda os `build` na instância e manda o resto à VPS (`executarPlanoPelaVps`), que roda ESTA função
  // com a ficha e a VPN de lá (a CLI `plano`, que apaga `MIKOSHI_ACAO_BASE` na entrada). Chamada direta sob a instância seria o plano rodando sem o cartão
  // conferido pelo executor, e sem VPN nem credencial ele só falharia no meio: recusa antes do primeiro passo, com a frase verdadeira.
  if (naInstancia()) {
    return { ok: false, recusado: true, saida: 'recusado: executarPlano não roda direto numa atividade em instância do notebook: o plano vai à VPS pelo canal do ambiente (publicar_no_ambiente), com os builds rodando na instância e o cartão do Jean conferido pelo executor. Nada foi rodado.', passos: [], conferencias: [], duracaoMs: agora() - inicio }
  }
  const plano = avaliarPlano(pastaProjeto, nomeAmbiente, passos, conferencias, origensExtras, opcoes)
  if (!plano.ok) return { ok: false, recusado: true, saida: `recusado: ${plano.problemas.join('; ')}`, passos: [], conferencias: [], duracaoMs: agora() - inicio }
  const naoRodou = (item) => ({ n: item.n, tipo: item.tipo, rotulo: item.rotulo, estado: 'nao-rodou', ok: false, saida: '', truncado: false, duracaoMs: 0 })

  const resultado = await comVpn(pastaProjeto, async () => {
    const feitos = []
    let parou = false
    for (const item of plano.itens) {
      if (parou) {
        feitos.push(naoRodou(item))
        continue
      }
      const t0 = agora()
      let r
      try {
        r = item.tipo === 'build' ? await rodarBuildLocal(item) : item.tipo === 'enviar' ? await envioSemVpn(item.previa) : await escritaSemVpn(item.previa, item.comando)
      } catch (e) {
        r = { ok: false, saida: `erro inesperado: ${e?.message ?? String(e)}`, truncado: false }
      }
      feitos.push({ n: item.n, tipo: item.tipo, rotulo: item.rotulo, estado: r.ok ? 'rodou' : 'falhou', ok: r.ok, saida: r.saida, truncado: r.truncado, duracaoMs: agora() - t0 })
      if (!r.ok) parou = true
    }
    // Antes das conferências: uma conferência funcional só prova o código novo depois do reload (opcache sem revalidação).
    let reload = null
    if (!parou && opcoes?.reloadDepoisDosPassos === true && plano.reloadAutomatico) {
      try {
        reload = await rodarReloadAutomatico({ host: plano.host, pasta: plano.pasta }, plano.reloadAutomatico)
      } catch (e) {
        reload = { ok: false, comando: plano.reloadAutomatico.comando, saida: `erro inesperado: ${e?.message ?? String(e)}` }
      }
    }
    // 24/11 (task 22462): nenhum `.pub` fica no servidor. Com todos os passos rodados (e o reload feito) a troca está completa, e a
    // limpeza não espera as conferências: uma conferência vermelha por motivo externo não pode deixar backup esquecido (caso de 22/11).
    // Passo que falhou: nada se apaga, a `.pub` pode ser a única cópia servível.
    let limpeza = null
    if (!parou) {
      try {
        limpeza = await limparBackupsVelhos({ host: plano.host, pasta: plano.pasta }, plano.itens)
      } catch (e) {
        limpeza = { ok: false, apagados: [], saida: `erro inesperado: ${e?.message ?? String(e)}` }
      }
    }
    const conferidas = []
    for (const c of plano.conferencias) {
      if (parou) {
        conferidas.push(naoRodou(c))
        continue
      }
      const t0 = agora()
      let r
      try {
        if (c.tipo === 'url') {
          r = await conferirEndereco(c.url, { esperadoTexto: c.esperadoTexto, esperadoStatus: c.esperadoStatus })
        } else {
          const lida = await leituraSemVpn({ host: plano.host, pasta: plano.pasta }, c.comando)
          if (c.esperadoVazio) {
            // 04/11 (item 11): o `grep` que confere a remoção: sem achar nada ele sai com código 1, e esse é o caso BOM. Vale a saída, não o código.
            const semCodigo = lida.saida.replace(/\s*\(exit code \d+\)\s*$/, '').trim()
            const vazia = semCodigo === '' || semCodigo === '(sem saída)'
            r = { ok: vazia, saida: vazia ? '(saída vazia, como esperado)' : `${lida.saida}\n(a saída deveria ser vazia e não é)`, truncado: lida.truncado }
          } else {
            const textoOk = c.esperadoTexto === undefined || lida.saida.includes(c.esperadoTexto)
            r = { ok: lida.ok && textoOk, saida: c.esperadoTexto !== undefined ? `${lida.saida}\n(texto "${c.esperadoTexto}": ${textoOk ? 'encontrado' : 'NÃO encontrado'})` : lida.saida, truncado: lida.truncado }
          }
        }
      } catch (e) {
        r = { ok: false, saida: `erro inesperado: ${e?.message ?? String(e)}` }
      }
      conferidas.push({ n: c.n, tipo: c.tipo, rotulo: c.rotulo, estado: r.ok ? 'rodou' : 'falhou', ok: r.ok, saida: r.saida, truncado: Boolean(r.truncado), duracaoMs: agora() - t0 })
    }
    return { ok: !parou && conferidas.every((c) => c.ok), saida: '', truncado: false, duracaoMs: 0, passos: feitos, conferencias: conferidas, ...(reload ? { reload } : {}), ...(limpeza ? { limpeza } : {}) }
  })

  // A VPN do projeto não subiu: `comVpn` devolve só o motivo, sem rodar `operar` — nenhum passo rodou.
  if (!resultado.passos) {
    return { ok: false, vpn: resultado.saida, saida: resultado.saida, passos: plano.itens.map(naoRodou), conferencias: plano.conferencias.map(naoRodou), duracaoMs: agora() - inicio }
  }
  return { ...resultado, duracaoMs: agora() - inicio }
}

// ------------------------------------------------- plano de publicação, pela VPS (B4)
//
// Numa atividade em instância do notebook o plano de `publicar_no_ambiente` se parte em dois: os passos `build` rodam NA INSTÂNCIA (é lá que está o código e o
// `dist/`), e o que toca o servidor (`comando` e `enviar`) vai INTEIRO, numa chamada só, à VPS: uma sessão de VPN, a mesma regra de parada, o mesmo reload, a
// mesma limpeza das `.pub` e as mesmas conferências (a CLI `plano` roda `executarPlano` de verdade). Quem autoriza é o executor (o cartão, ou o ok do plano
// ou do merge que ele viu passar) e a ficha DA VPS; nada disto é decidido pelo pedido, que a instância (o agente tem shell lá) pode ter forjado.

/** O mesmo formato de um passo que não rodou, para o plano que parou antes de chegar nele. */
const passoNaoRodou = (item) => ({ n: item.n, tipo: item.tipo, rotulo: item.rotulo, estado: 'nao-rodou', ok: false, saida: '', truncado: false, duracaoMs: 0 })

/**
 * Roda, em ordem, os passos `build` do plano JÁ avaliado (`avaliado.itens`), na própria instância. Para no primeiro que falha: nesse caso devolve também o
 * `resultado` inteiro no formato de `executarPlano` (o build que falhou, o resto "não rodou", nada pedido à VPS). `avaliarPlano` já exigiu que todo build venha
 * antes de qualquer passo que toca o servidor (sob a instância). Os builds de uma VPS de sempre não passam por aqui.
 */
export async function rodarBuildsDoPlano(avaliado) {
  const inicio = agora()
  const itens = Array.isArray(avaliado?.itens) ? avaliado.itens : []
  const builds = []
  let falhou = false
  for (const item of itens) {
    if (item.tipo !== 'build') continue
    if (falhou) {
      builds.push(passoNaoRodou(item))
      continue
    }
    const t0 = agora()
    let r
    try {
      r = await rodarBuildLocal(item)
    } catch (e) {
      r = { ok: false, saida: `erro inesperado: ${e?.message ?? String(e)}`, truncado: false }
    }
    builds.push({ n: item.n, tipo: 'build', rotulo: item.rotulo, estado: r.ok ? 'rodou' : 'falhou', ok: r.ok, saida: r.saida, truncado: r.truncado === true, duracaoMs: agora() - t0 })
    if (!r.ok) falhou = true
  }
  if (!falhou) return { ok: true, builds }
  const porN = new Map(builds.map((b) => [b.n, b]))
  return {
    ok: false,
    builds,
    resultado: { ok: false, saida: '', truncado: false, duracaoMs: agora() - inicio, passos: itens.map((item) => porN.get(item.n) ?? passoNaoRodou(item)), conferencias: (avaliado?.conferencias ?? []).map(passoNaoRodou) }
  }
}

/** A conferência avaliada, na forma que a Arquiteta passa à ferramenta (snake_case): a do pedido à VPS e a do cartão são esta, para o executor compará-las sem converter. */
function conferenciaParaOPedido(c) {
  if (c.tipo === 'url') return { url: c.url, ...(c.esperadoTexto !== undefined ? { esperado_texto: c.esperadoTexto } : {}), ...(c.esperadoStatus !== undefined ? { esperado_status: c.esperadoStatus } : {}) }
  return { comando: c.comando, ...(c.esperadoTexto !== undefined ? { esperado_texto: c.esperadoTexto } : {}), ...(c.esperadoVazio === true ? { esperado_vazio: true } : {}) }
}

/**
 * O plano avaliado (`avaliarPlano`, DEPOIS dos builds: a pasta de origem de cada `enviar` já é a que o build deixou) na forma que vai à VPS e ao cartão:
 * `{ passos, conferir, digests }`, sem os `build`, a origem de cada `enviar` relativa à casa (a régua do executor) e a impressão digital de cada uma. Recusa
 * (`{ ok: false, motivo }`) o que o executor recusaria depois do ok do dono: nome de ambiente, origem ou destino fora da régua, plano sem passo no servidor,
 * pedido maior que o canal. Roda ANTES do cartão.
 */
export function planoParaAVps(pastaProjeto, nomeAmbiente, avaliado, { casa = homedir() } = {}) {
  if (!avaliado?.ok) return { ok: false, motivo: 'o plano não passou na guarda' }
  if (!AMBIENTE_NOME_DO_EXECUTOR_OK.test(nomeAmbiente)) return { ok: false, motivo: `o nome do ambiente "${nomeAmbiente}" tem caractere que o executor não aceita (de 1 a 60 letras, números, "_", "." e "-")` }
  const passos = []
  const digests = []
  for (const item of avaliado.itens) {
    if (item.tipo === 'build') continue
    if (item.tipo === 'comando') {
      passos.push({ tipo: 'comando', comando: item.comando })
      continue
    }
    const origemRelativa = item.previa?.origem ? origemDoEnvioRelativaACasa(item.previa.origem, casa) : null
    if (!origemRelativa) {
      return { ok: false, motivo: `passo ${item.n}: a origem "${item.origem}" não está em projetos/<apelido>/<pasta> nem em atividades/<slug>/provas/ da casa desta instância, ou tem um nome que o executor não leva (só letras, números, "_", "." e "-" em cada pasta do caminho, sem espaço nem acento, sem começar por ponto), e é de lá que o executor a leva à VPS` }
    }
    const motivoDoDestino = motivoDoDestinoDoEnvioNaInstancia(item.destino)
    if (motivoDoDestino) return { ok: false, motivo: `passo ${item.n}: ${motivoDoDestino}` }
    let digest = null
    try {
      digest = impressaoDigitalLocal(item.previa.origem)
    } catch {
      digest = null
    }
    if (!digest) return { ok: false, motivo: `passo ${item.n}: não consegui calcular a impressão digital da origem (ela vai no cartão e é o que prova que a pasta enviada é a que o Jean aprovou)` }
    passos.push({ tipo: 'enviar', origem: origemRelativa, destino: item.destino })
    digests.push(digest)
  }
  if (!passos.length) return { ok: false, motivo: 'o plano não tem nenhum passo que toque o servidor (só build): não há o que mandar à VPS' }
  const conferir = (avaliado.conferencias ?? []).map(conferenciaParaOPedido)
  // Os tetos do executor (`formaDoPlano`, executor/nucleo.mjs) valem AQUI, antes do cartão: comando de mais de 4000 caracteres ou sem NUL, no máximo 25 passos e 5
  // conferências de até 2000 caracteres de JSON. Sem isto o Jean aprovaria um plano que o executor recusaria depois do ok.
  if (passos.length > 25) return { ok: false, motivo: `o plano tem ${passos.length} passos que tocam o servidor e a VPS aceita no máximo 25 (build não conta): divida em dois planos` }
  const longo = passos.findIndex((p) => p.tipo === 'comando' && (p.comando.length > 4000 || p.comando.includes('\0')))
  if (longo !== -1) return { ok: false, motivo: `um comando do plano passa de 4000 caracteres (ou tem caractere nulo), o teto de um passo numa atividade em instância: mova o que for texto para um arquivo e envie a pasta` }
  const tortaDaVps = conferir.findIndex((c) => JSON.stringify(c).length > 2000)
  if (tortaDaVps !== -1) return { ok: false, motivo: `a conferência ${tortaDaVps + 1} passa de 2000 caracteres, o teto de uma conferência numa atividade em instância: encurte o comando ou o texto esperado` }
  // O pior caso do envelope (autorização "cartao" com o id do cartão de 20 dígitos): o que passa daqui nunca é recusado pelo canal depois do ok do dono.
  const texto = JSON.stringify({ passos, conferir, digests, opcoes: { reloadDepoisDosPassos: true }, autorizacao: 'cartao' })
  const bytes = tamanhoDoPedidoEmBytes({ funcao: 'plano', pastaProjeto, nomeAmbiente, texto, cartao: '0'.repeat(20) }, casa)
  if (bytes === null) return { ok: false, motivo: 'a pasta do projeto não está na casa desta instância, então o executor não teria como conferir o cartão' }
  if (bytes > TETO_DO_PEDIDO_BYTES) return { ok: false, motivo: `o plano vai à VPS num pedido de ${Math.round(bytes / 1024)} KB, e o canal leva no máximo ${TETO_DO_PEDIDO_BYTES / 1024} KB: divida em dois planos, ou encurte comandos e conferências` }
  return { ok: true, passos, conferir, digests }
}

/** O resultado de um passo ou de uma conferência como a VPS o devolveu, no formato que a ferramenta lê (nunca confia no tipo do que veio). */
function itemDaVps(bruto, item) {
  const x = bruto && typeof bruto === 'object' ? bruto : {}
  const estado = x.estado === 'rodou' || x.estado === 'falhou' || x.estado === 'nao-rodou' ? x.estado : x.ok === true ? 'rodou' : 'falhou'
  return { n: item.n, tipo: item.tipo, rotulo: item.rotulo, estado, ok: estado === 'rodou' && x.ok === true, saida: String(x.saida ?? '').slice(-3000), truncado: x.truncado === true, duracaoMs: Number.isFinite(x.duracaoMs) ? x.duracaoMs : 0 }
}

/**
 * Pede à VPS o resto do plano (o que toca o servidor) e junta o que ela devolve aos builds que já rodaram aqui, no MESMO formato de `executarPlano`: os passos na
 * ordem do plano (com o número e o rótulo que o Jean leu no cartão, não os da VPS), as conferências, e `reload`, `limpeza`, `vpn` como vierem.
 * `autorizacao`: 'cartao' (com o `cartao`, o id do cartão em que o dono deu o Executar) | 'plano' | 'merge' (a ficha da VPS dispensa o cartão; sem `cartao`).
 * `recusado: true` quando nada rodou no servidor por decisão de quem autoriza (o conteúdo mudou, a ficha da VPS não dispensa o cartão, a guarda) ou quando a VPS
 * não respondeu ("sem acesso ao ambiente pela VPS": nada conta como publicado; se foi tempo esgotado o servidor pode ter recebido parte do plano, e quem
 * chama diz para conferir antes de repetir).
 */
export async function executarPlanoPelaVps(pastaProjeto, nomeAmbiente, avaliado, plano, builds, { autorizacao, cartao, reloadDepoisDosPassos = false } = {}) {
  const inicio = agora()
  const itens = avaliado.itens
  const confs = avaliado.conferencias ?? []
  const doBuild = (item) => (builds ?? []).find((b) => b.n === item.n) ?? passoNaoRodou(item)
  const semRodar = (saida) => ({
    ok: false,
    recusado: true,
    saida,
    truncado: false,
    duracaoMs: agora() - inicio,
    passos: itens.map((item) => (item.tipo === 'build' ? doBuild(item) : passoNaoRodou(item))),
    conferencias: confs.map(passoNaoRodou)
  })
  if (autorizacao !== 'cartao' && autorizacao !== 'plano' && autorizacao !== 'merge') return semRodar(`recusado: autorização do plano desconhecida (${String(autorizacao)})`)
  if ((autorizacao === 'cartao') !== (typeof cartao === 'string' && cartao !== '')) return semRodar('recusado: o id do cartão vai só quando o dono deu o Executar no cartão (e sempre nesse caso)')
  const texto = JSON.stringify({ passos: plano.passos, conferir: plano.conferir, digests: plano.digests, opcoes: { reloadDepoisDosPassos: reloadDepoisDosPassos === true }, autorizacao })
  const r = await pedirAoAmbientePelaVps({ funcao: 'plano', pastaProjeto, nomeAmbiente, texto, ...(autorizacao === 'cartao' ? { cartao } : {}) })
  const semAcesso = !r.ok && String(r.saida).startsWith(PREFIXO_SEM_ACESSO_PELA_VPS)
  // A recusa de quem autoriza (o conteúdo mudou, a ficha da VPS não dispensa o cartão) chega como `ok: false` e `recusado: …`, sem passos e sem a marca `recusado`: é
  // por ela, e pela guarda de `executarPlano` (que marca), que nada rodou no servidor.
  const recusadoPelaVps = !r.ok && (r.recusado === true || /^recusado: /.test(String(r.saida)))
  const passosDaVps = Array.isArray(r.passos) ? r.passos : []
  const conferenciasDaVps = Array.isArray(r.conferencias) ? r.conferencias : []
  let j = 0
  const passos = itens.map((item) => (item.tipo === 'build' ? doBuild(item) : passosDaVps[j] ? itemDaVps(passosDaVps[j++], item) : (j++, passoNaoRodou(item))))
  const conferencias = confs.map((c, i) => (conferenciasDaVps[i] ? itemDaVps(conferenciasDaVps[i], c) : passoNaoRodou(c)))
  const reload = r.reload && typeof r.reload === 'object' ? { ok: r.reload.ok === true, comando: String(r.reload.comando ?? ''), saida: String(r.reload.saida ?? '') } : null
  const limpeza = r.limpeza && typeof r.limpeza === 'object' ? { ok: r.limpeza.ok === true, apagados: Array.isArray(r.limpeza.apagados) ? r.limpeza.apagados.map(String) : [], saida: String(r.limpeza.saida ?? '') } : null
  return {
    ok: r.ok === true && !semAcesso,
    ...(semAcesso || recusadoPelaVps ? { recusado: true } : {}),
    ...(typeof r.vpn === 'string' ? { vpn: r.vpn } : {}),
    saida: String(r.saida ?? ''),
    truncado: r.truncado === true,
    duracaoMs: agora() - inicio,
    passos,
    conferencias,
    ...(reload ? { reload } : {}),
    ...(limpeza ? { limpeza } : {})
  }
}

/**
 * O nome exato de um banco secundário como a plataforma o lista (`HML_CORE_`): `HML_`/`DEV_` + um ou mais trechos + `_`. A mesma forma
 * vale no texto do prompt, na ficha da instância e no arquivo de nomes — validar por forma, nunca por lista fixa, para um banco novo
 * (`HML_FISCAL_`) não exigir mudança de código.
 */
const PREFIXO_DE_SUBBANCO = /^(?:HML|DEV)_(?:[A-Z0-9]+_)+$/
const PREFIXOS_BASE_DE_BANCO = ['HML_', 'DEV_']

/**
 * O prefixo das variáveis de banco na ficha, pelo nome do ambiente — o mesmo
 * da tela (mikoshi-web, `servidor/banco.ts`): HML_ homologação, DEV_
 * desenvolvimento. Produção não tem: lá nunca há consulta SQL direta
 * (G8.8-AMBIENTE-DKT.md), mesmo que alguém salve um PROD_DB_* na tela.
 *
 * `bancoDaFicha` (a chave opcional do ambiente no ambientes.json) é para o ambiente cujo NOME não diz de qual banco ele
 * é — o `teste05` (Ctrl-e de teste) usa o MESMO banco da `homologacao`, e pelo nome não teria prefixo nenhum (26/10: a
 * Arquiteta recebia "não tem banco" e não sabia que o banco existia). Só vale `HML_` ou `DEV_`, e só quando o nome não dá
 * um prefixo: qualquer outro valor é ignorado, e nome com `prod` nunca tem banco, nem por esta chave.
 */
function prefixoDaFicha(nomeAmbiente, bancoDaFicha) {
  // 08/12: o nome do ambiente do banco como `ambientes_do_banco` o devolve ("HML_", "DEV_") também vale (ver `sql`).
  const n = nomeAmbiente.toLowerCase().replace(/_$/, '')
  if (n.includes('prod')) return null
  // 23/12: o segundo banco de um ambiente (`HML_CORE_DB_*`) é listado pela plataforma com o nome exato (`HML_CORE_`). Vale ANTES do teste
  // de "dev…", que casaria `DEV_CORE_` e o devolveria como o banco base. Só a forma maiúscula exata: nome solto não vira prefixo.
  if (PREFIXO_DE_SUBBANCO.test(nomeAmbiente)) return nomeAmbiente
  if (n.includes('homolog') || n === 'hml') return 'HML_'
  if (n.startsWith('dev') || n.startsWith('desenv')) return 'DEV_'
  return bancoDaFicha === 'HML_' || bancoDaFicha === 'DEV_' ? bancoDaFicha : null
}

/** Valor do `segredos.env` da tela: aspa simples no estilo do shell (`variaveis.ts#citar`). */
function descitar(v) {
  const t = v.trim()
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) return t.slice(1, -1).replace(/'\\''/g, "'")
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) return t.slice(1, -1)
  return t
}

/**
 * De onde vem o banco de um ambiente, e em que dialeto:
 *  - `banco.credencial` no ambientes.json: o caminho do DKT (`.env.ambientes`
 *    na raiz do projeto, SQL Server pelo `consulta.php`);
 *  - senão, a ficha que a tela grava (Configuração → Base de dados):
 *    `~/acessos/<apelido>/segredos.env`, `<prefixo>DB_HOST/PORTA/BASE/
 *    USUARIO/SENHA/TIPO`. Até 2026-10-21 a tela guardava e a Arquiteta não
 *    via: a consulta dela só conhecia o primeiro caminho.
 * A senha fica só em memória, até o arquivo de opções 600 do `mariadb`.
 * `ausente` = não há banco nenhum (o normal em produção); sem ele, a ficha
 * existe mas está errada, e o motivo diz o quê.
 */
export function fonteDoBanco(pastaProjeto, nomeAmbiente, amb) {
  if (amb.banco) return { ok: true, dialeto: 'sqlserver' }
  // `lerAmbientes` (ambientes.ts) descarta o campo que não conhece, então `bancoDaFicha` se lê do JSON cru.
  const prefixo = prefixoDaFicha(nomeAmbiente, fichaCruaDoAmbiente(pastaProjeto, nomeAmbiente)?.bancoDaFicha)
  const semBanco = (extra) => ({
    ok: false,
    ausente: true,
    motivo: `ambiente "${nomeAmbiente}" não tem banco configurado para consulta direta${extra}`
  })
  if (!prefixo) {
    // Produção nunca tem SQL direto. Qualquer outro nome sem prefixo pode usar o banco de outro ambiente: a dica diz como.
    if (nomeAmbiente.toLowerCase().includes('prod')) return semBanco(' (produção: nunca há SQL direto aí)')
    return semBanco(
      ' (o nome não indica de qual banco ele é). Se ele usa o MESMO banco da homologação, a ficha dele em ambientes.json aceita "bancoDaFicha": "HML_" (ou "DEV_" para o de desenvolvimento) — peça ao Jean para acrescentar, ou consulte com o ambiente que tem o banco (por exemplo "homologacao")'
    )
  }
  const apelido = apelidoDe(pastaProjeto)
  const arquivo = join(ACESSOS, apelido, 'segredos.env')
  const dica = ` — o Jean configura na mikoshi-web, Configuração → Base de dados, aba ${prefixo.startsWith('HML_') ? 'Homologação' : 'Desenvolvimento'} (${prefixo}DB_*)`
  if (!existsSync(arquivo)) return semBanco(dica)

  const conjuntos = new Map()
  for (const linha of readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(linha.trim())
    if (!m || !m[1].startsWith(prefixo)) continue
    const c = /^([A-Z0-9_]*?)DB_(HOST|PORTA|BASE|USUARIO|SENHA|TIPO)$/.exec(m[1])
    if (!c) continue
    const g = conjuntos.get(c[1]) ?? {}
    g[c[2]] = descitar(m[2])
    conjuntos.set(c[1], g)
  }
  const comHost = [...conjuntos.entries()].filter(([, g]) => g.HOST)
  if (comHost.length === 0) return semBanco(dica)
  const errado = (motivo) => ({ ok: false, ausente: false, motivo: `o banco de "${nomeAmbiente}" na ficha está incompleto ou errado: ${motivo}` })
  // 23/12: o ambiente podia ter dois bancos (`HML_DB_*` e `HML_CORE_DB_*`) e toda consulta era recusada por "não sei qual usar". Agora o nome
  // decide: o nome base (`HML_`, `homologacao`) é o banco PRINCIPAL (o conjunto exato) e ignora os secundários; o secundário só se alcança
  // pelo próprio nome exato (`HML_CORE_`). Sem o principal, um único secundário ainda vale (era o que funcionava) e vários pedem o nome.
  let escolhido
  if (!PREFIXOS_BASE_DE_BANCO.includes(prefixo)) {
    escolhido = comHost.find(([p]) => p === prefixo)
    if (!escolhido) return semBanco(dica)
  } else {
    escolhido = comHost.find(([p]) => p === prefixo)
    if (!escolhido) {
      if (comHost.length > 1) {
        return errado(`não há ${prefixo}DB_* e há mais de um banco neste ambiente: peça pelo nome exato (${comHost.map(([p]) => p).sort().join(', ')}) em \`ambiente\``)
      }
      escolhido = comHost[0]
    }
  }
  const [prefixoCompleto, g] = escolhido
  const tipo = g.TIPO || 'mariadb'
  if (tipo !== 'mariadb') return errado(`${prefixoCompleto}DB_TIPO é "${tipo}": pela ficha, só MariaDB/MySQL por enquanto`)
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(g.HOST)) return errado('o host tem caracteres estranhos')
  const porta = g.PORTA ? Number(g.PORTA) : 3306
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) return errado('a porta não é um número válido')
  if (!g.BASE || !/^[A-Za-z0-9_$-]{1,64}$/.test(g.BASE)) return errado('falta a base, ou ela tem caracteres estranhos')
  if (!g.USUARIO) return errado('falta o usuário')
  if (g.SENHA === undefined) return errado('falta a senha')
  return {
    ok: true,
    dialeto: 'mariadb',
    credencial: { host: g.HOST, porta, base: g.BASE, usuario: g.USUARIO, senha: g.SENHA }
  }
}

/** Os prefixos (`HML_`, `DEV_`) que têm banco na ficha da plataforma (`<prefixo>DB_HOST` preenchido); `[]` sem ficha. Só os nomes, nunca o valor. */
export function prefixosDoBancoDaPlataforma(pastaProjeto) {
  const pastaDoApelido = join(ACESSOS, apelidoDe(pastaProjeto))
  try {
    const texto = readFileSync(join(pastaDoApelido, 'segredos.env'), 'utf8')
    return prefixosDoBancoNoTexto(texto)
  } catch {
    // Sob a instância do executor não há `segredos.env`: o executor grava os NOMES que a VPS tem (`nomes-do-ambiente.json`). Fora dela, [].
    return lerNomesDoAmbiente(join(pastaDoApelido, ARQUIVO_NOMES_DO_AMBIENTE), { existsSync, readFileSync })?.prefixosDoBanco ?? []
  }
}

/**
 * Os prefixos exatos (`HML_`, `HML_CORE_`, `DEV_`…) com `<prefixo>DB_HOST` preenchido num `segredos.env`. Só os nomes; é o que
 * `ficha-para-instancia.mjs` também manda para a instância. Os bases vêm primeiro (`HML_`, `DEV_`), depois os secundários em ordem
 * alfabética. O base só entra se `fonteDoBanco` consegue usá-lo: há o conjunto exato, ou um único secundário (compatibilidade); com vários
 * secundários e sem o principal, listar `HML_` mandaria o agente a uma recusa certa.
 */
export function prefixosDoBancoNoTexto(texto) {
  const achados = new Set()
  for (const m of String(texto).matchAll(/^((?:HML|DEV)_(?:[A-Z0-9]+_)*)DB_HOST=\S/gm)) achados.add(m[1])
  const bases = []
  const secundarios = []
  for (const base of PREFIXOS_BASE_DE_BANCO) {
    const subs = [...achados].filter((p) => p !== base && p.startsWith(base))
    if (achados.has(base) || subs.length === 1) bases.push(base)
    secundarios.push(...subs.filter((p) => PREFIXO_DE_SUBBANCO.test(p)))
  }
  return [...bases, ...secundarios.sort()]
}

/** Um valor no arquivo de opções do cliente MariaDB, entre aspas e escapado (igual à tela). */
const opcaoMariadb = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/** O `-B` do cliente escapa tab, quebra de linha, barra e NUL dentro do valor. */
function desescaparTsv(v) {
  return v.replace(/\\(.)/g, (_, c) => (c === 't' ? '\t' : c === 'n' ? '\n' : c === '0' ? '\0' : c))
}

/** O mesmo teto de linhas do `consulta.php`: o resto vem marcado `truncado`. */
const LIMITE_LINHAS = 500

/**
 * A consulta no MariaDB/MySQL, pelo cliente `mariadb` — sem subir VPN (quem
 * chama já está dentro de `comVpn`).
 *
 * A senha vai num arquivo de opções 600 numa pasta temporária 700 (lido com `--defaults-file`,
 * que ignora o `~/.my.cnf`), apagada no
 * fim — nunca no argv (apareceria no `ps`) nem na saída. A consulta, que já
 * passou pela `guardaSql`, roda dentro de `START TRANSACTION READ ONLY`: se
 * algo escapasse da guarda, o próprio servidor recusa a escrita. Por que
 * importa: nada garante que o usuário que o Jean pôs na ficha seja só de
 * leitura.
 */
async function consultaMariadb(cred, query) {
  const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-sql-'))
  try {
    const arq = join(pasta, 'cliente.cnf')
    writeFileSync(
      arq,
      `[client]\nhost=${cred.host}\nport=${cred.porta}\nuser=${opcaoMariadb(cred.usuario)}\npassword=${opcaoMariadb(cred.senha)}\nconnect-timeout=10\n`,
      { mode: 0o600 }
    )
    const script = `SET SESSION TRANSACTION READ ONLY; START TRANSACTION READ ONLY; ${query}; ROLLBACK`
    // `--defaults-file` TEM de ser o primeiro argumento e SUBSTITUI os arquivos de opções do usuário; `--defaults-extra-file` os SOMARIA
    // ao `~/.my.cnf`, e um agente que escrevesse ali um `init-command` o rodaria sem guarda nenhuma (inclusive antes do `START
    // TRANSACTION READ ONLY` abaixo). O ambiente também fecha as outras portas de configuração do cliente: `MYSQL_HOME` (procura
    // `my.cnf` ali), `MYSQL_TEST_LOGIN_FILE` (o `.mylogin.cnf` que o cliente MySQL lê mesmo com `--defaults-file`) e `MYSQL_PWD`.
    // `--binary-mode` desliga os comandos do próprio cliente escritos no texto (shell, `source`, reconectar); `--skip-reconnect`
    // impede que uma conexão refeita siga rodando o resto do script fora da transação de leitura.
    const ambienteDoProcesso = { ...process.env }
    delete ambienteDoProcesso.MYSQL_PWD
    const r = await execFileP(MARIADB_CMD, [`--defaults-file=${arq}`, '--binary-mode', '--skip-reconnect', '-B', '-e', script, cred.base], {
      timeout: TIMEOUT_COMANDO_MS,
      env: { ...ambienteDoProcesso, MYSQL_HOME: pasta, MYSQL_TEST_LOGIN_FILE: join(pasta, 'sem-mylogin.cnf') }
    })
    if (r.matou) return { ok: false, saida: `(a consulta não terminou em ${TIMEOUT_COMANDO_MS}ms)`, truncado: false }
    if (r.codigo !== 0) {
      const bruto = (r.stderr || r.stdout || `o cliente saiu com ${r.codigo}`).trim()
      // Defesa em profundidade: o cliente não imprime a senha, mas se um dia imprimir, ela não sai daqui.
      const limpo = cred.senha ? bruto.split(cred.senha).join('••••') : bruto
      return { ok: false, saida: `a consulta falhou: ${limpo.slice(0, 1000)}`, truncado: false }
    }
    const linhasTsv = r.stdout.split('\n').filter((l) => l !== '')
    const colunas = (linhasTsv.shift() ?? '').split('\t').map(desescaparTsv)
    const linhas = linhasTsv.slice(0, LIMITE_LINHAS).map((l) => {
      const valores = l.split('\t')
      // O `-B` imprime NULL como o texto NULL: volta a ser null.
      return Object.fromEntries(colunas.map((c, i) => [c, valores[i] === 'NULL' ? null : desescaparTsv(valores[i] ?? '')]))
    })
    const { saida, truncado } = truncarNoFim(JSON.stringify(linhas))
    return { ok: true, saida, truncado: truncado || linhasTsv.length > LIMITE_LINHAS }
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

/**
 * A consulta SQL propriamente dita, via `consulta.php` (que lê
 * `.env.ambientes` sozinho — o segredo nunca passa por este processo nem
 * pelo argv do PHP) — SEM subir/derrubar VPN. Usada por `sql()` (que
 * embrulha isto em `comVpn`) e por `estado()` (que já está dentro de um
 * `comVpn` próprio ao checar vários ambientes de uma vez — subir a VPN de
 * novo para cada banco seria redundante).
 */
async function sqlSemVpn(pastaProjeto, nomeAmbiente, amb, query) {
  const fonte = fonteDoBanco(pastaProjeto, nomeAmbiente, amb)
  if (!fonte.ok) return { ok: false, saida: fonte.motivo, truncado: false }

  const guarda = guardaSql(query, fonte.dialeto)
  if (!guarda.ok) {
    return { ok: false, saida: `recusado: ${guarda.motivo}`, truncado: false }
  }
  if (fonte.dialeto === 'mariadb') return consultaMariadb(fonte.credencial, query)

  const queryB64 = Buffer.from(query, 'utf8').toString('base64')
  const r = await execFileP(PHP_CMD, [CONSULTA_PHP, pastaProjeto, amb.banco.credencial, queryB64], {
    timeout: TIMEOUT_COMANDO_MS
  })
  if (r.matou) {
    return { ok: false, saida: `(a consulta não terminou em ${TIMEOUT_COMANDO_MS}ms)`, truncado: false }
  }

  let resposta
  try {
    resposta = JSON.parse(r.stdout.trim())
  } catch {
    // Nunca ecoa `r.stderr` cru: em tese não deveria carregar segredo (o
    // consulta.php não imprime a DSN nem a senha), mas defesa em profundidade
    // — um stack trace do PHP é a última coisa que deveria ir para o Jean.
    return {
      ok: false,
      saida: 'a consulta falhou e não devolveu um JSON válido — confira se o PHP e o driver sqlsrv estão instalados',
      truncado: false
    }
  }
  if (!resposta.ok) {
    return { ok: false, saida: String(resposta.erro ?? 'a consulta falhou'), truncado: false }
  }
  const { saida, truncado } = truncarNoFim(JSON.stringify(resposta.linhas ?? []))
  return { ok: true, saida, truncado: truncado || Boolean(resposta.truncado) }
}

/**
 * Roda uma consulta SQL só de leitura num dos ambientes. Sobe a VPN, roda,
 * derruba — sempre (Fase 4, `comVpn`).
 */
export async function sql(pastaProjeto, nomeAmbiente, query) {
  // Mesma razão de `comando`: o banco, o `segredos.env` e a VPN são da VPS.
  if (naInstancia()) return pedirAoAmbientePelaVps({ funcao: 'sql', pastaProjeto, nomeAmbiente, texto: query })
  const inicio = agora()
  let ambientes = {}
  let semArquivo = null
  try {
    ambientes = lerAmbientes(pastaProjeto)
  } catch (e) {
    semArquivo = e
  }
  // 08/12 (Reforma Tributária): o banco que o Jean configurou na plataforma (Configuração → Base de dados, `<prefixo>DB_*` da ficha) só era
  // alcançado por um ambiente do `ambientes.json` da RAIZ do projeto. A Reforma não tem esse arquivo (só os repositórios têm), e a Arquiteta e a
  // QA recebiam recusa num banco pronto, que `consultar_banco` lia pelo chat: o Jean fez todas as leituras e as mandou por cartão. Sem a ficha do
  // ambiente, o nome que dá prefixo ("HML_", como `ambientes_do_banco` o devolve, ou "homologacao") consulta a ficha direto — só o banco, sem
  // SSH, com a mesma guarda e a mesma VPN.
  const amb = ambientes[nomeAmbiente] ?? (prefixoDaFicha(nomeAmbiente) ? {} : null)
  if (!amb) {
    const daPlataforma = prefixosDoBancoDaPlataforma(pastaProjeto)
    const opcoes = [...Object.keys(ambientes), ...daPlataforma.map((p) => `${p} (o banco configurado na plataforma)`)]
    return {
      ok: false,
      saida: `${semArquivo ? `não consegui ler os ambientes (${semArquivo.message})` : `ambiente "${nomeAmbiente}" não existe em ambientes.json`} (opções: ${opcoes.join(', ') || '(nenhuma)'})`,
      truncado: false,
      duracaoMs: agora() - inicio
    }
  }
  // A fonte e a guarda decidem ANTES de subir a VPN: consulta recusada nem liga a rede.
  const fonte = fonteDoBanco(pastaProjeto, nomeAmbiente, amb)
  if (!fonte.ok) return { ok: false, saida: fonte.motivo, truncado: false, duracaoMs: agora() - inicio }

  const limitada = comLimiteAcrescentado(query, fonte.dialeto)
  const guarda = guardaSql(limitada.query, fonte.dialeto)
  if (!guarda.ok) {
    return { ok: false, saida: `recusado: ${guarda.motivo}`, truncado: false, duracaoMs: agora() - inicio }
  }

  const bruto = await comVpn(pastaProjeto, () => sqlSemVpn(pastaProjeto, nomeAmbiente, amb, limitada.query))
  // 14/11 (ponto 6): a saída passa pela máscara de credencial antes de chegar a qualquer agente (defesa em profundidade da guarda).
  const resultado = typeof bruto?.saida === 'string' ? { ...bruto, saida: mascararSegredosNaSaida(bruto.saida) } : bruto
  return { ...resultado, ...(limitada.acrescentou ? { saida: `(LIMIT ${LIMITE_ACRESCENTADO} acrescentado no fim — a consulta não tinha limite)\n${resultado.saida ?? ''}` } : {}), duracaoMs: agora() - inicio }
}

const LIMITE_ACRESCENTADO = 100

/**
 * BT (AVALIACAO-FECHAMENTO-REIN, 30/10): no MariaDB a guarda exige LIMIT no fim, e a QA perdeu uma volta com uma consulta por chave
 * (`WHERE os_id = 17`). Quando a ÚNICA objeção da guarda é a falta do limite, ele é acrescentado aqui — e a consulta passa de novo
 * pela guarda inteira, com o limite, antes de rodar. Qualquer outra recusa segue como está.
 */
export function comLimiteAcrescentado(query, dialeto) {
  if (dialeto !== 'mariadb') return { query, acrescentou: false }
  const g = guardaSql(query, dialeto)
  if (g.ok || !/^sem LIMIT/.test(g.motivo)) return { query, acrescentou: false }
  const comLimite = `${String(query).trim().replace(/;\s*$/, '')} LIMIT ${LIMITE_ACRESCENTADO}`
  return guardaSql(comLimite, dialeto).ok ? { query: comLimite, acrescentou: true } : { query, acrescentou: false }
}

// ----------------------------------------------------------------- CLI
//
// `node ambiente.mjs <pastaProjeto> estado`
// `node ambiente.mjs <pastaProjeto> vpn subir|descer`
// `node ambiente.mjs <pastaProjeto> comando <ambiente> <cmd...>`
// `node ambiente.mjs <pastaProjeto> sql <ambiente> <query...>`
// `node ambiente.mjs <pastaProjeto> escrita <ambiente> <cmd...>`           (B3a: só a mando do executor, que já conferiu o cartão do dono)
// `node ambiente.mjs <pastaProjeto> escrita-de-prova <ambiente> <cmd...>`  (B3a: sem cartão; só roda o que a ficha DESTA máquina reconhece como prova)
// Lote B3b (a lógica mora em `ambiente-b3b.mjs`, que este arquivo importa só quando um destes subcomandos chega):
// `node ambiente.mjs <pastaProjeto> envio <ambiente> <pasta de espera absoluta> <destino>`          (o ok do dono já foi conferido pelo executor)
// `node ambiente.mjs <pastaProjeto> envio-de-prova <ambiente> <pasta de espera> <destino>`          (sem cartão: só se a ficha da VPS reconhece o destino como prova)
// `node ambiente.mjs <pastaProjeto> dados-de-teste <criar|limpar> [ambiente]`                       (o ok do dono já foi conferido)
// `node ambiente.mjs <pastaProjeto> dados-de-teste-sem-cartao <criar|limpar> [ambiente]`            (só se a ficha de QA da VPS dispensa o cartão)
// `node ambiente.mjs <pastaProjeto> ler-legado <ambiente>`  com `{ "rotas": [...] }` no stdin       (kit da ficha da VPS, sem cartão)
// Lote B4 (também em `ambiente-b3b.mjs`): o plano de publicação inteiro, sem os passos `build` (rodaram na instância), com `{ passos, conferir, opcoes, digests, esperas }` no stdin:
// `node ambiente.mjs <pastaProjeto> plano <ambiente>`                                               (o ok do dono já foi conferido pelo executor)
// `node ambiente.mjs <pastaProjeto> plano-sem-cartao <ambiente> <plano|merge>`                      (só se a ficha da VPS dispensa o cartão para aquele motivo)
//   `MIKOSHI_DIGEST_ESPERADO` (só no `envio`): a impressão digital que o cartão levava; diferente da da pasta de espera, recusa antes de tocar o servidor.
//   `escrita-de-prova` lê as branches da atividade de `MIKOSHI_BRANCHES_DA_ATIVIDADE` (JSON, lista de nomes; ausente ou malformada = lista vazia).
//
// Sempre imprime UMA linha de JSON `{ ok, saida, truncado, duracaoMs }` no
// stdout e sai com código 0 (ok) ou 1 (recusado/falhou) — nunca stack trace
// cru, mesmo em erro inesperado.
/** As branches que o executor diz serem da atividade; qualquer coisa fora de uma lista de textos vira lista vazia (nunca alarga a prova). */
export function branchesDaVariavel(bruto = process.env.MIKOSHI_BRANCHES_DA_ATIVIDADE) {
  try {
    const l = JSON.parse(bruto ?? '[]')
    return Array.isArray(l) && l.every((b) => typeof b === 'string') ? l : []
  } catch {
    return []
  }
}

/** `null` quando o comando é prova sem cartão pela ficha desta máquina; senão o resultado de recusa, sem tocar o servidor. */
function recusaDeEscritaSemCartao(pastaProjeto, nomeAmbiente, cmd) {
  // A guarda de sempre primeiro: ambiente que não existe ou comando que ela recusa volta com o MESMO motivo que `comandoEscrita` daria.
  const previa = avaliarEscrita(pastaProjeto, nomeAmbiente, cmd)
  if (!previa.ok) return { ok: false, saida: `recusado: ${previa.motivo}`, truncado: false, duracaoMs: 0 }
  const v = comandoDeProvaSemCartao(pastaProjeto, nomeAmbiente, cmd, branchesDaVariavel())
  if (v.semCartao) return null
  return { ok: false, saida: 'recusado: este comando só roda com o ok do Jean no cartão (a ficha da VPS não o reconhece como prova sem cartão)', truncado: false, duracaoMs: 0 }
}

const SUBCOMANDOS_B3B = ['envio', 'envio-de-prova', 'dados-de-teste', 'dados-de-teste-sem-cartao', 'ler-legado', 'plano', 'plano-sem-cartao']

async function main() {
  // A CLI é o que o executor roda NA VPS para atender o pedido de uma instância: aqui `sql` e `comando` executam de verdade, sempre. Um
  // `MIKOSHI_ACAO_BASE` herdado (de um shell de atividade, de um serviço mal configurado) faria a VPS pedir a si mesma e esperar para sempre.
  delete process.env.MIKOSHI_ACAO_BASE
  delete process.env.MIKOSHI_EXECUTOR
  const [, , pastaProjeto, subcomando, ...resto] = process.argv
  if (!pastaProjeto || !subcomando) {
    process.stdout.write(
      `${JSON.stringify({
        ok: false,
        saida: 'uso: ambiente.mjs <pastaProjeto> estado|vpn|comando|sql|escrita|escrita-de-prova|envio|envio-de-prova|dados-de-teste|dados-de-teste-sem-cartao|ler-legado|plano|plano-sem-cartao ...',
        truncado: false,
        duracaoMs: 0
      })}\n`
    )
    process.exit(2)
  }

  let resultado
  try {
    if (subcomando === 'estado') {
      resultado = await estado(pastaProjeto)
    } else if (subcomando === 'vpn') {
      resultado = resto[0] === 'descer' ? await vpnDescer(pastaProjeto) : await vpnSubir(pastaProjeto)
    } else if (subcomando === 'comando') {
      const [nomeAmbiente, ...partesCmd] = resto
      resultado = await comando(pastaProjeto, nomeAmbiente, partesCmd.join(' '))
    } else if (subcomando === 'sql') {
      const [nomeAmbiente, ...partesQuery] = resto
      resultado = await sql(pastaProjeto, nomeAmbiente, partesQuery.join(' '))
    } else if (subcomando === 'escrita' || subcomando === 'escrita-de-prova') {
      const [nomeAmbiente, ...partesCmd] = resto
      const cmd = partesCmd.join(' ')
      // Sem cartão, a ficha DA VPS decide: a da ponte da instância pode ser outra, e a instância não é confiável para dizer o que é prova.
      const recusa = subcomando === 'escrita-de-prova' ? recusaDeEscritaSemCartao(pastaProjeto, nomeAmbiente, cmd) : null
      resultado = recusa ?? (await comandoEscrita(pastaProjeto, nomeAmbiente, cmd))
      // A saída sai da VPS para a instância: passa pela máscara de credencial (só o `sql` a mascarava).
      if (typeof resultado?.saida === 'string') resultado = { ...resultado, saida: mascararSegredosNaSaida(resultado.saida) }
    } else if (SUBCOMANDOS_B3B.includes(subcomando)) {
      // Import tardio: o resto da CLI e quem importa este arquivo (a ferramenta) nunca carregam `ambiente-b3b.mjs`.
      const { rodarSubcomandoB3b } = await import('./ambiente-b3b.mjs')
      resultado = await rodarSubcomandoB3b(pastaProjeto, subcomando, resto)
      // A saída sai da VPS para a instância: passa pela máscara de credencial, como a da `escrita`.
      if (typeof resultado?.saida === 'string') resultado = { ...resultado, saida: mascararSegredosNaSaida(resultado.saida) }
    } else {
      resultado = { ok: false, saida: `subcomando desconhecido: "${subcomando}"`, truncado: false, duracaoMs: 0 }
    }
  } catch (e) {
    resultado = { ok: false, saida: `erro inesperado: ${e?.message ?? String(e)}`, truncado: false, duracaoMs: 0 }
  }

  process.stdout.write(`${JSON.stringify(resultado)}\n`)
  process.exit(resultado.ok ? 0 : 1)
}

// Só dispara a CLI quando o arquivo é executado diretamente — a arquiteta
// importa as funções acima (`import('./ambiente.mjs')`) e nunca cai aqui.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
