// O EXECUTOR: liga a plataforma (na VPS) às instâncias Incus do notebook. Este arquivo é a parte que EXECUTA: lê os retratos dos
// dois lados, pergunta ao núcleo puro (nucleo.mjs) o que fazer e cumpre. O notebook está atrás de NAT: é ele que abre a conexão (ssh),
// e a VPS nunca inicia nada aqui. A instância não recebe credencial da VPS: só este processo, no host, fala com os dois lados.
//
// Todo ciclo é idempotente (I8): o que importa fica em disco (`estado.json`, atômico) e o que o estado não sabe o executor
// reaprende olhando os dois lados. Nada aqui imprime token nem conteúdo de arquivo de `sessoes/` (I9): só nomes, tamanhos e decisões.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { aspas, canalizar, comandoDoAuxiliar, executar } from './transportes.mjs'
import {
  ACAO,
  ARQUIVOS_DA_INSTANCIA,
  ARQUIVOS_DA_VPS,
  LIMITES,
  NOME_APELIDO,
  chaveDoApelido,
  chaveLocalDe,
  chaveVpsDe,
  decidirFechamento,
  decidirInstancia,
  decidirLancamento,
  decidirPasta,
  decidirTeto,
  decidirEspelho,
  exclusoesDoTar,
  diffIncremental,
  diffReconciliar,
  cortarEmLinha,
  itensDoEspelho,
  bloqueioVisivel,
  montarBatimento,
  motivoCurto,
  motivoDeExtraInvalido,
  montarSinalDeVida,
  nomeDaInstancia,
  planejarAcrescimo,
  refsADevolver,
  resolverRecusa,
  resolverRepositorios,
  sequenciaDoLancamento,
  validarPedido,
  validarPedidoDeAcao,
  aparar,
  aprovacaoVale,
  interpretarGit,
  decidirPush,
  decidirPontaDeFora,
  recusaPorCommitsDeFora,
  recusaPorDivergencia,
  citaBranch,
  validarPedidoDeAmbiente,
  resultadoDeAmbienteValido,
  AMBIENTE,
  validarNomesDoAmbiente,
  decidirEscrita,
  notarCartaoDeEscrita,
  ESCRITA,
  esteCaminhoDeIAFicaNaVps,
  esteCaminhoDeIAPodeNascerNoOnboarding,
  esteCaminhoDeIAEhMisto,
  refsDoBundle,
  semCredencial
} from './nucleo.mjs'

/**
 * Caminho de `.IA` que pode virar arquivo debaixo da pasta de base (nada de `..`, de caminho absoluto ou fora da `.IA`). Além da
 * `.IA`, só `CLAUDE.md` e `AGENTS.md` NA RAIZ (um nível, nome exato): quando o git não os rastreia eles seguem o caminho da `.IA`.
 */
const caminhoDeIASeguro = (c) =>
  typeof c === 'string' &&
  /^((\.IA|docs\/\.IA)\/|(CLAUDE|AGENTS)\.md$)/.test(c) &&
  !c.includes('\0') &&
  !c.includes('\\') &&
  c.split('/').every((p) => p && p !== '.' && p !== '..')

const MODELO_OK = /^[A-Za-z0-9._:[\]-]+$/
const SESSAO_OK = /^[A-Za-z0-9-]*$/

const COMANDO_LANCAR = `tmux new-session -d -s {sessaoTmux} "$HOME/lancar-ponte.sh {chave} '{modelo}' '{sessao}'" </dev/null >/dev/null 2>&1`
const COMANDO_VIVA = 'tmux has-session -t {sessaoTmux}'

/**
 * O que NUNCA vai para a instância na cópia da ponte, qualquer que seja a configuração (que só ACRESCENTA): estado vivo da VPS,
 * conversas, logs, certificados, cópias de segurança e arquivos de uso. Antes disso dependia de cada máquina lembrar de configurar.
 */
export const EXCLUIR_DA_PONTE = [
  'sessoes',
  'executores',
  'sessoes-antigas',
  'backup*',
  'lixeira',
  'conversas',
  'logs',
  '*.log',
  'indice.db*',
  'certs',
  'vigias',
  'integracoes',
  'conferencias-de-ficha',
  'mesa',
  '.entrada',
  'worktrees',
  'vigia.json',
  'uso-do-plano.json',
  'po-das-tasks.json',
  '*.bak-*',
  '*.backup-*'
]
const PADRAO_EXCLUSAO = /^[A-Za-z0-9._*?-]+$/

/** O que lança a ponte dentro da instância (a prova manual): token do arquivo, sem chave de API, `exec` do rodar-arquiteta.sh. */
const lancarPonteSh = (executor) => `#!/bin/sh
# Lança a ponte desta instância: o mesmo que \`rodar-arquiteta.sh <chave> <modelo> <sessao>\`, com a credencial vinda do arquivo.
set -eu
arq="$HOME/.config/mikoshi/claude-token"
[ -s "$arq" ] || { echo "sem token em $arq" >&2; exit 1; }
CLAUDE_CODE_OAUTH_TOKEN="$(tr -d '\\r\\n' < "$arq")"
export CLAUDE_CODE_OAUTH_TOKEN
# Sem chave de API: o claude a prefere ao token do plano quando as duas existem.
unset ANTHROPIC_API_KEY
# Quem lançou: a ponte usa isto para NÃO gravar fora da pasta da atividade o que o pós-fechamento fará na VPS.
MIKOSHI_EXECUTOR='${executor}'
export MIKOSHI_EXECUTOR
# Onde a ponte deixa os pedidos de git remoto (<base>.acao.json) e recebe o resultado (<base>.acao-resultado.json): a instância
# não tem credencial nem rede até o remoto do cliente, quem o executa é o executor, no clone da VPS.
MIKOSHI_ACAO_BASE="$HOME/mikoshi-ponte/sessoes/$1"
export MIKOSHI_ACAO_BASE
exec "$HOME/mikoshi-ponte/rodar-arquiteta.sh" "$1" "$2" "$3"
`

const preencher = (modelo, valores) =>
  modelo.replace(/\{(\w+)\}/g, (_, k) => String(valores[k] ?? ''))
const sha1 = (d) => createHash('sha1').update(d).digest('hex')
/** `{ chave: hash do valor }` das chaves de topo do apelido num arquivo-ponto (o que a instância sabe, para a mescla por chave). */
const hashesDoApelido = (texto, apelido) => {
  try {
    const o = JSON.parse(texto)
    if (o == null || typeof o !== 'object' || Array.isArray(o)) return null
    return Object.fromEntries(
      Object.entries(o)
        .filter(([k]) => chaveDoApelido(k, apelido))
        .map(([k, v]) => [k, sha1(JSON.stringify(v))])
    )
  } catch {
    return null
  }
}

export class Executor {
  /**
   * @param {object} o
   * @param {object} o.config  ver config.exemplo.json
   * @param {{spawnar:(cmd:string)=>import('node:child_process').ChildProcess}} o.vps
   * @param {{spawnarNa:Function, incus:Function}} o.instancia
   * @param {string} o.dirEstado
   */
  constructor({
    config,
    vps,
    instancia,
    dirEstado,
    relogio = () => Date.now(),
    log = () => {},
    dormir = (ms) => new Promise((r) => setTimeout(r, ms)),
    ganchos = {}
  }) {
    this.config = config
    this.vps = vps
    this.instancia = instancia
    this.dirEstado = dirEstado
    this.agora = relogio
    this.dormir = dormir
    this.ganchos = ganchos
    this.logBruto = log
    this.errosVistos = new Map()
    // `emCiclo` só cobre a chamada à VPS que traz os retratos; o trabalho de cada sessão corre por conta própria (`ocupadas`), para
    // uma transferência lenta de uma atividade não prender o espelho das outras.
    this.emCiclo = false
    this.emTick = false
    this.parando = false
    this.ocupadas = new Set()
    this.pendentes = new Set()
    // O git remoto de cada repositório da VPS corre um por vez (a fila é por caminho do repositório, entre todas as sessões).
    this.travasDeRepo = new Map()
    // A leitura do ambiente do cliente (segundo canal da procuração) corre em SEGUNDO PLANO, um pedido por sessão: a VPN pode levar
    // minutos e não pode segurar o espelho da sessão. `ambResultados` guarda só na memória o ÚLTIMO resultado de cada sessão (até
    // 256 KB) para regravar se o primeiro envio falhou ou se a ponte repetir o `id`; o estado em disco leva só o `id` e se foi entregue.
    this.ambEmCurso = new Set()
    this.ambResultados = new Map()
    this.estado = this.lerEstado()
    const t = config.teto ?? {}
    this.teto = {
      porProjeto: t.porProjeto ?? LIMITES.TETO_POR_PROJETO,
      total: t.total ?? LIMITES.TETO_TOTAL
    }
    for (const n of Object.values(this.teto))
      if (!Number.isInteger(n) || n < 1)
        throw new Error('config.teto precisa de inteiros positivos')
    // A raiz do lado da VPS (padrão: o HOME remoto) e o home da instância (padrão: /home/jean). Entram em comandos de shell entre
    // aspas duplas, então só aceitam caracteres de caminho comum: nada de `$`, aspas ou crase.
    // `{instancia}` no home é só para os testes (cada instância de mentira mora numa pasta); em produção é `/home/jean` em todas.
    const raizVps = config.vps?.raiz ?? null
    this.homeInstModelo = config.homeInstancia ?? '/home/jean'
    for (const c of [raizVps, this.homeInstModelo.replaceAll('{instancia}', 'x')])
      if (c != null && !/^(~\/)?[A-Za-z0-9._/-]+$/.test(c))
        throw new Error(`caminho de configuração inválido: ${c}`)
    this.raizVps = raizVps
    this.raizVpsSh =
      raizVps == null ? '$HOME' : raizVps.startsWith('~/') ? `$HOME/${raizVps.slice(2)}` : raizVps
  }
  /** O home de UMA instância (os nomes de instância vêm do `nomeDaInstancia`, só `[a-z0-9-]`). */
  homeDe(nome) {
    return this.homeInstModelo.replaceAll('{instancia}', nome)
  }
  /** As chaves traduzidas: a da VPS (arquivos de `sessoes/` de lá, fila, vivas) e a local (tudo DENTRO da instância). */
  chaveVps(s) {
    return chaveVpsDe(s)
  }
  chaveLocal(s) {
    return chaveLocalDe(s)
  }

  // --- bloqueios -----------------------------------------------------------------------------------------------------
  /** Marca que a sessão está impedida de algo (`tipo`). O `desde` é o da PRIMEIRA vez: motivo que muda não zera o relógio. */
  bloquear(s, tipo, motivo) {
    const b = (s.bloqueios ??= {})
    b[tipo] = { desdeMs: b[tipo]?.desdeMs ?? this.agora(), motivo: motivoCurto(motivo) }
  }
  liberar(s, tipo) {
    if (s.bloqueios?.[tipo]) delete s.bloqueios[tipo]
  }
  /** As sessões que a VPS deve ver: as ativas e as perdidas (a perdida fica visível, com bloqueio, até alguém olhar). */
  sessoesVisiveis() {
    return Object.values(this.estado.sessoes).filter(
      (s) => ['ativa', 'perdida'].includes(s.fase) && s.pedidoId
    )
  }
  /** Os sinais de vida a gravar agora e quantas sessões estão com bloqueio visível. */
  montarVivas() {
    const agoraMs = this.agora()
    const agoraIso = new Date(agoraMs).toISOString()
    let bloqueadas = 0
    const vivas = this.sessoesVisiveis().map((s) => {
      const bloqueio = bloqueioVisivel(s.bloqueios, agoraMs)
      if (bloqueio) bloqueadas++
      return {
        chave: chaveVpsDe(s),
        json: montarSinalDeVida({
          chave: chaveVpsDe(s),
          apelido: s.apelido,
          slug: s.slug ?? null,
          instancia: s.instancia,
          ponteDePe: s.fase === 'ativa' && !!s.ponteDePe && !!s.instRodando,
          agoraIso,
          pedidoId: s.pedidoId,
          executor: this.config.nome,
          bloqueio
        })
      }
    })
    return { vivas, bloqueadas, agoraIso }
  }

  // --- registro e estado ---------------------------------------------------------------------------------------------
  log(msg) {
    this.logBruto(msg)
  }
  /** Erro que se repete a cada 2 s não pode lotar o diário: repete a mesma mensagem no máximo a cada 60 s. */
  logErro(chave, msg) {
    const t = this.agora()
    if (t - (this.errosVistos.get(chave + msg) ?? 0) < 60_000) return
    this.errosVistos.set(chave + msg, t)
    this.log(msg)
  }
  async gancho(nome, dados) {
    await this.ganchos[nome]?.(dados)
  }
  lerEstado() {
    try {
      const e = JSON.parse(readFileSync(join(this.dirEstado, 'estado.json'), 'utf8'))
      if (e && typeof e === 'object' && e.sessoes) return e
    } catch {
      // primeira vez ou arquivo ilegível: recomeça (o que importa se reaprende olhando os dois lados)
    }
    return { versao: 1, sessoes: {} }
  }
  salvar() {
    mkdirSync(this.dirEstado, { recursive: true })
    const arq = join(this.dirEstado, 'estado.json')
    const tmp = `${arq}.tmp-${process.pid}`
    writeFileSync(tmp, JSON.stringify(this.estado, null, 1), 'utf8')
    renameSync(tmp, arq)
  }
  sessoesAtivas() {
    return Object.values(this.estado.sessoes).filter((s) => s.fase === 'ativa')
  }

  // --- as chamadas aos dois lados ------------------------------------------------------------------------------------
  async vpsOp(
    op,
    args = {},
    { entrada = null, bruto = false, timeoutMs, aceita = [0], comCodigo = false } = {}
  ) {
    const cmd = comandoDoAuxiliar('auxiliar-vps.mjs', op, {
      ...args,
      ...(this.raizVps ? { base: this.raizVps } : {})
    })
    const r = await executar(() => this.vps.spawnar(cmd), { entrada, timeoutMs })
    if (!aceita.includes(r.codigo))
      throw new Error(
        `vps ${op}: código ${r.codigo} ${r.erro.trim().split('\n').slice(-1)[0] ?? ''}`
      )
    if (comCodigo) return { codigo: r.codigo, saida: r.saida }
    return bruto ? r.saida : JSON.parse(r.saida.toString('utf8') || '{}')
  }
  /**
   * OS ÚNICOS caminhos para as operações que levam chave de sessão: `vpsS` traduz para a chave da VPS e `instS` para a local, e quem
   * chama não passa `chave` (uma chave trocada não dá erro, só grava no arquivo errado; por isso a tradução mora aqui e em mais lugar nenhum).
   */
  vpsS(s, op, args = {}, opcoes) {
    if ('chave' in args) throw new Error(`vpsS ${op}: a chave vem da sessão`)
    return this.vpsOp(op, { ...args, chave: chaveVpsDe(s) }, opcoes)
  }
  instS(s, op, args = {}, opcoes) {
    if ('chave' in args) throw new Error(`instS ${op}: a chave vem da sessão`)
    return this.instOp(s.instancia, op, { ...args, chave: chaveLocalDe(s) }, opcoes)
  }
  /**
   * Grava (ou apaga) os itens do espelho num dos lados. Os itens vão no STDIN, nunca na linha de comando: o conteúdo vem em base64 dentro de um JSON
   * que ainda vai em base64 no argumento, junto do código inteiro do auxiliar (uns 90 KB), e um argumento do Linux tem teto de 131 072 bytes.
   * Pelo argumento, um `.pergunta.json` de uns 20 KB já não passava para a VPS (o cartão de escrita com o comando de 10 mil caracteres, que traz o
   * comando duas vezes, nunca chegava ao dono, e a Arquiteta esperava um ok que ninguém via).
   */
  aplicarItens(s, para, itens) {
    const opcoes = { entrada: Buffer.from(JSON.stringify({ itens }), 'utf8') }
    return para === 'vps'
      ? this.vpsS(s, 'aplicar', {}, opcoes)
      : this.instS(s, 'aplicar', {}, opcoes)
  }
  /** O retrato da VPS de uma sessão (arquivos, tamanhos, pastas) sem passar pelo ciclo geral. */
  async retratoVps(s) {
    const r = await this.vpsOp('ciclo', { chaves: [{ chave: chaveVpsDe(s), slugs: [] }] })
    return r.sessoes[chaveVpsDe(s)]
  }
  async vpsSh(cmd, { entrada = null } = {}) {
    const r = await executar(() => this.vps.spawnar(cmd), { entrada })
    if (r.codigo !== 0)
      throw new Error(`vps sh: código ${r.codigo} ${r.erro.trim().split('\n').slice(-1)[0] ?? ''}`)
    return r.saida
  }
  async instOp(nome, op, args = {}, { entrada = null, bruto = false, aceita = [0] } = {}) {
    // A chave da VPS (`at-<slug>`) nunca existe dentro da instância: chegar aqui com ela é a tradução que falhou.
    if (typeof args.chave === 'string' && args.chave.startsWith('at-'))
      throw new Error(`chave da VPS (${args.chave}) usada dentro da instância ${nome}`)
    const cmd = comandoDoAuxiliar('auxiliar-instancia.mjs', op, {
      ...args,
      base: this.homeDe(nome)
    })
    const r = await executar(() => this.instancia.spawnarNa(nome, cmd), { entrada })
    if (!aceita.includes(r.codigo))
      throw new Error(
        `instância ${op}: código ${r.codigo} ${r.erro.trim().split('\n').slice(-1)[0] ?? ''}`
      )
    if (bruto) return { codigo: r.codigo, saida: r.saida }
    return JSON.parse(r.saida.toString('utf8') || '{}')
  }
  async instSh(nome, cmd, { entrada = null, aceita = [0] } = {}) {
    const r = await executar(() => this.instancia.spawnarNa(nome, cmd), { entrada })
    if (!aceita.includes(r.codigo))
      throw new Error(
        `instância sh: código ${r.codigo} ${r.erro.trim().split('\n').slice(-1)[0] ?? ''}`
      )
    return r
  }
  /** O que o Incus diz da instância: `{ existe, rodando }`. */
  async infoDaInstancia(nome) {
    const r = await this.instancia.incus(['list', `^${nome}$`, '-f', 'csv', '-c', 'ns'])
    if (r.codigo !== 0) throw new Error(`incus list: código ${r.codigo}`)
    for (const linha of r.saida.toString('utf8').split('\n')) {
      const [n, estado] = linha.trim().split(',')
      if (n === nome) return { existe: true, rodando: String(estado).toUpperCase() === 'RUNNING' }
    }
    return { existe: false, rodando: false }
  }
  comandoDe(modelo, s, extras = {}) {
    const chave = chaveLocalDe(s) // o tmux e o lançador vivem dentro da instância
    return preencher(modelo, { sessaoTmux: `mikoshi-${chave}`, chave, ...extras })
  }
  comandoDeVida(s) {
    return this.comandoDe(this.config.lancamento?.viva ?? COMANDO_VIVA, s)
  }
  async esperarInstanciaPronta(nome) {
    for (let i = 0; i < 60; i++) {
      const r = await executar(() => this.instancia.spawnarNa(nome, 'true'), { timeoutMs: 10_000 })
      if (r.codigo === 0) return
      await this.dormir(1000)
    }
    throw new Error(`a instância ${nome} não respondeu em 60 s`)
  }

  // --- o laço ---------------------------------------------------------------------------------------------------------
  /** Ao subir: reconcilia o registro com o que existe no Incus. Nada é destruído aqui. */
  async reconciliarAoSubir() {
    const r = await this.instancia.incus(['list', '^mk-at-', '-f', 'csv', '-c', 'ns'])
    if (r.codigo !== 0) throw new Error(`incus list: código ${r.codigo}`)
    const noIncus = new Map()
    for (const linha of r.saida.toString('utf8').split('\n')) {
      const [n, e] = linha.trim().split(',')
      if (n) noIncus.set(n, String(e).toUpperCase() === 'RUNNING')
    }
    for (const s of Object.values(this.estado.sessoes)) {
      if (!['ativa', 'criando'].includes(s.fase)) continue
      if (noIncus.has(s.instancia)) s.instRodando = noIncus.get(s.instancia)
      else if (s.destruindo) {
        s.fase = 'encerrada'
        this.log(
          `${s.chave}: a destruição de ${s.instancia} tinha terminado antes da queda; sessão encerrada`
        )
      } else if (s.fase === 'criando')
        this.log(`${s.chave}: criação interrompida e sem instância; recomeça no próximo pedido`)
      else {
        s.fase = 'perdida'
        s.ponteDePe = false
        s.instRodando = false
        this.bloquear(s, 'perdida', `a instância ${s.instancia} sumiu do Incus; nada foi recriado`)
        this.log(
          `${s.chave}: a instância ${s.instancia} sumiu do Incus; sessão marcada como perdida (nada recriado)`
        )
      }
    }
    for (const n of noIncus.keys())
      if (!Object.values(this.estado.sessoes).some((s) => s.instancia === n))
        this.log(`instância ${n} sem registro neste executor: deixada como está`)
    this.salvar()
    this.varrerBasesIA()
    // Sinais de vida que este executor escreveu (campo `executor`) e que não correspondem a nenhuma sessão viva do registro: uma
    // queda no meio da destruição, ou um estado apagado à mão, os deixa para sempre com `ponte: "parada"`. Os de outro executor e os
    // sem o campo ficam como estão.
    try {
      const manter = Object.values(this.estado.sessoes)
        .filter((s) => s.fase !== 'encerrada')
        .map((s) => chaveVpsDe(s))
      const r = await this.vpsOp('escrever', {
        varrerVivas: { executor: this.config.nome, manter }
      })
      if (r.removidas?.length)
        this.log(`sinais de vida sem sessão retirados da VPS: ${r.removidas.join(', ')}`)
    } catch (e) {
      this.log(
        `varredura dos sinais de vida falhou: ${e.message} (segue; o próximo tick não a repete)`
      )
    }
  }

  /**
   * Trabalho de UMA chave (sessão ou pedido da fila), sem sobreposição com outro da mesma chave e sem prender as demais: uma sessão
   * lenta continua em andamento enquanto os próximos ciclos cuidam das outras. Falha só entra no log: nunca derruba o resto.
   */
  tocar(chave, fn) {
    if (this.ocupadas.has(chave)) return null
    this.ocupadas.add(chave)
    const p = fn()
      .catch((e) => this.logErro(chave, `${chave}: ${e.message}`))
      .finally(() => {
        this.ocupadas.delete(chave)
        this.pendentes.delete(p)
      })
    this.pendentes.add(p)
    return p
  }

  /** Um ciclo de fila e espelho (a cada 2 s). Uma chamada à VPS traz tudo; cada sessão e cada pedido seguem em paralelo. */
  async ciclo() {
    if (this.emCiclo || this.parando) return
    this.emCiclo = true
    let r
    try {
      r = await this.vpsOp('ciclo', {
        chaves: this.sessoesAtivas().map((s) => ({ chave: chaveVpsDe(s), slugs: s.slugs ?? [] }))
      })
    } catch (e) {
      this.logErro('ciclo', `ciclo: ${e.message}`)
      return
    } finally {
      this.emCiclo = false
    }
    const tarefas = []
    const iniciar = (chave, fn) => {
      const t = this.tocar(chave, fn)
      if (t) tarefas.push(t)
    }
    for (const entrada of r.fila ?? []) iniciar(entrada.chave, () => this.atenderFila(entrada))
    for (const s of this.sessoesAtivas()) {
      const vr = r.sessoes?.[chaveVpsDe(s)]
      if (vr) iniciar(chaveVpsDe(s), () => this.cicloDaSessao(s, vr))
    }
    for (const s of Object.values(this.estado.sessoes))
      if (s.fase === 'encerrada' && this.faltaLimpar(s))
        iniciar(chaveVpsDe(s), () => this.limparControle(s))
    await Promise.all(tarefas)
  }

  /** O batimento do executor e o sinal de vida das sessões, a cada 10 s, num laço PRÓPRIO: não espera transferência do ciclo. */
  async tickDeVida() {
    if (this.emTick) return
    this.emTick = true
    try {
      const { vivas, bloqueadas, agoraIso } = this.montarVivas()
      const visiveis = this.sessoesVisiveis()
      const ativas = this.sessoesAtivas().filter((s) => s.pedidoId).length
      const agoraMs = this.agora()
      const porProjeto = {}
      for (const s of visiveis) {
        const p = (porProjeto[s.apelido] ??= { ativas: 0, bloqueadas: 0 })
        if (s.fase === 'ativa') p.ativas++
        if (bloqueioVisivel(s.bloqueios, agoraMs)) p.bloqueadas++
      }
      // Uma sessão encerrada tem o sinal retirado AQUI, na mesma chamada que grava os outros e depois deles: o tick é serializado
      // (`emTick`), então nenhuma gravação atrasada dele pode ressuscitar o arquivo de uma sessão que a destruição já retirou.
      const retirar = Object.values(this.estado.sessoes)
        .filter((s) => s.fase === 'encerrada' && !s.vivaRetirada)
        .map((s) => chaveVpsDe(s))
      await this.vpsOp('escrever', {
        batimento: {
          nome: this.config.nome,
          json: montarBatimento({
            nome: this.config.nome,
            agoraIso,
            ativas,
            bloqueadas,
            teto: this.teto,
            porProjeto
          })
        },
        vivas,
        ...(retirar.length ? { removerVivas: retirar } : {})
      })
      if (retirar.length) {
        for (const c of retirar) this.estado.sessoes[c].vivaRetirada = true
        this.salvar()
      }
    } catch (e) {
      this.logErro('tick', `batimento: ${e.message}`)
    } finally {
      this.emTick = false
    }
  }

  /** Liga os dois laços. Devolve uma função que os para e espera o trabalho em curso. */
  iniciar({ cicloMs = 2000, tickMs = LIMITES.BATIMENTO_A_CADA_MS } = {}) {
    let vivo = true
    const emVoo = new Set()
    const laco = (fn, ms, { esperar = true } = {}) => {
      const volta = async () => {
        while (vivo) {
          // O ciclo não é esperado: o trabalho lento de uma sessão não pode atrasar o início do próximo ciclo das outras.
          const p = fn().catch(() => {})
          if (esperar) await p
          else {
            emVoo.add(p)
            p.finally(() => emVoo.delete(p))
          }
          await this.dormir(ms)
        }
      }
      return volta()
    }
    const lacos = Promise.all([
      laco(() => this.ciclo(), cicloMs, { esperar: false }),
      laco(() => this.tickDeVida(), tickMs)
    ])
    return async () => {
      vivo = false
      this.parando = true
      await lacos
      await Promise.allSettled([...emVoo])
      while (this.pendentes.size) await Promise.allSettled([...this.pendentes])
      // Desligamento limpo: sem batimento a VPS sabe já que este executor saiu, sem esperar os 45 s.
      await this.vpsOp('escrever', { removerBatimento: this.config.nome }).catch(() => {})
    }
  }

  // --- a fila e o lançamento -----------------------------------------------------------------------------------------
  async atenderFila(entrada) {
    let req
    try {
      req = JSON.parse(entrada.texto)
    } catch {
      return // pedido ilegível: não é para este executor decidir
    }
    const cfgP = this.config.projetos?.[req?.apelido]
    // Só atende o que tem configurado; o resto fica na fila para quem for (ou para a VPS lançar como sempre).
    if (!cfgP || !NOME_APELIDO.test(req.apelido)) return
    if (typeof req.id !== 'string' || !req.id) return
    // Chave, apelido e slug têm de bater com a regra: a chave vira nome de arquivo e de instância, e uma que não bate (ou que aponta
    // para a atividade de outro) não pode nem chegar a criar nada.
    const v = validarPedido(req, entrada.chave)
    if (!v.ok) {
      this.log(`pedido ${entrada.chave} recusado: ${v.erro}`)
      await this.vpsOp('fila-falha', { chave: entrada.chave, id: req.id, erro: v.erro })
      return
    }
    const { chaveVps, slug } = v
    const nome = nomeDaInstancia({ apelido: req.apelido, slug })
    const sessao = this.estado.sessoes[chaveVps] ?? null
    const info = await this.infoDaInstancia(nome)
    let ponteDePe = false
    if (info.rodando && sessao)
      ponteDePe =
        (await this.instSh(nome, this.comandoDeVida(sessao), { aceita: [0, 1] })).codigo === 0
    const d = decidirLancamento({ instancia: info, sessao, pedidoId: req.id, ponteDePe })
    this.log(`pedido ${chaveVps} (${req.origem ?? '?'}): ${d.acao} — ${d.motivo}`)
    if (d.acao === 'apagar-pedido') {
      if (sessao && ponteDePe) {
        sessao.pedidoId = req.id
        sessao.ponteDePe = true
        this.salvar()
        await this.gravarVivas()
      }
      await this.vpsOp('fila-apagar', { chave: chaveVps, id: req.id })
      return
    }
    if (d.acao === 'recusar') {
      await this.vpsOp('fila-falha', { chave: chaveVps, id: req.id, erro: d.motivo })
      return
    }
    if (d.acao === 'criar-e-lancar') {
      // A pasta da atividade tem de existir na VPS antes de gastar uma instância (conferido ANTES do teto: do teto até o registro
      // da sessão (`lancar`) não pode haver espera, senão dois pedidos simultâneos passariam juntos pelo mesmo vão).
      if (slug) {
        const { slugs } = await this.vpsOp('atividades', { apelido: req.apelido, slug })
        if (!slugs.includes(slug)) {
          await this.vpsOp('fila-falha', {
            chave: chaveVps,
            id: req.id,
            erro: `a pasta atividades/${slug} não existe na VPS (ou já fechou)`
          })
          return
        }
      }
      const novo = !sessao || sessao.fase === 'encerrada'
      const t = novo
        ? decidirTeto({ sessoes: this.estado.sessoes, apelido: req.apelido, teto: this.teto })
        : { ok: true }
      if (!t.ok) {
        this.log(`pedido ${chaveVps} recusado pelo teto: ${t.motivo}`)
        await this.vpsOp('fila-falha', { chave: chaveVps, id: req.id, erro: t.motivo })
        return
      }
    }
    try {
      await this.lancar(req, cfgP, nome, d.acao, v)
    } catch (e) {
      this.log(`lançamento de ${chaveVps} falhou: ${e.message}`)
      await this.vpsOp('fila-falha', { chave: chaveVps, id: req.id, erro: e.message })
    }
  }

  /** Grava o sinal de vida de todas as sessões já lançadas, agora (usado no lançamento, ANTES de apagar o pedido da fila). */
  async gravarVivas() {
    const { vivas } = this.montarVivas()
    await this.vpsOp('escrever', { vivas })
  }

  async lancar(req, cfgP, nome, acao, v) {
    const chave = v.chaveVps
    if (!MODELO_OK.test(String(req.modelo ?? '')) || !SESSAO_OK.test(String(req.sessao ?? '')))
      throw new Error('modelo ou sessão do pedido com caracteres inválidos')
    if (!/^[A-Za-z0-9._-]+$/.test(String(this.config.nome)))
      throw new Error('nome do executor com caracteres inválidos')
    const criar = acao === 'criar-e-lancar'
    const token = this.config.tokenArquivo
    // O token é conferido ANTES de criar qualquer coisa: sem ele a atividade real nem deve nascer. Só existência e modo, nunca o conteúdo.
    if (!token || !existsSync(token) || statSync(token).size === 0)
      throw new Error('sem token do Claude no arquivo configurado')
    if ((statSync(token).mode & 0o077) !== 0)
      throw new Error('o arquivo do token precisa estar em modo 600')
    let s = this.estado.sessoes[chave]
    // Os repositórios, a base e os protegidos são resolvidos ANTES de gastar uma instância: pedido com `pasta` fora de
    // `projetos/<apelido>/` ou protegido inválido falha o lançamento sem criar nada.
    const resolvido = criar ? await this.resolverDaAtividade(v, req.apelido, cfgP, nome) : null
    const passos = sequenciaDoLancamento({ criar, iniciar: acao === 'iniciar-e-lancar' })
    for (const passo of passos) {
      if (passo === 'criar-instancia') {
        s = this.estado.sessoes[chave] = {
          chave,
          chaveVps: v.chaveVps,
          chaveLocal: v.chaveLocal,
          slug: v.slug,
          apelido: req.apelido,
          instancia: nome,
          fase: 'criando',
          pedidoId: null,
          eloId: `${req.id}-${this.agora()}`,
          instRodando: false,
          ponteDePe: false,
          paradaDesdeMs: null,
          guardado: {},
          jsonl: { offset: null },
          err: { offset: null },
          slugs: [],
          pastas: {},
          backlog: {},
          backlogInicial: [],
          refs: {},
          // O git a pedido: o último pedido respondido (o mesmo `id` não executa de novo), as branches que ESTA sessão publicou, os
          // cartões de merge vistos e o ok do Jean neles. A prova do ok fica aqui, no estado do executor, nunca em arquivo da instância.
          acao: null,
          publicadas: {},
          // Branches que JÁ EXISTIAM antes da atividade e foram publicadas porque o pedido as cita: nunca se apagam por procuração.
          preexistentes: {},
          // O pedido de leitura de ambiente: o último `id` atendido e se o resultado já chegou à instância.
          ambiente: null,
          // O texto do pedido da atividade (lido na VPS na criação, até 64 KB): só serve para conferir se um `push -u` de branch
          // preexistente foi pedido pelo dono. Nunca vem da instância.
          textoDoPedido: resolvido.textoDoPedido ?? '',
          gatesMerge: {},
          aprovMerge: null,
          ia: null,
          pontos: {},
          repositorios: resolvido.repositorios,
          protegidos: resolvido.protegidos
        }
        this.salvar() // o registro nasce ANTES do `incus copy`: uma queda no meio não deixa instância sem dono
        const inc = async (args) => {
          const r = await this.instancia.incus(args)
          if (r.codigo !== 0)
            throw new Error(
              `incus ${args[0]}: código ${r.codigo} ${r.erro.trim().split('\n').slice(-1)[0] ?? ''}`
            )
        }
        await inc(['copy', cfgP.snapshot, nome])
        if (cfgP.cpu) await inc(['config', 'set', nome, `limits.cpu=${cfgP.cpu}`])
        if (cfgP.memoria) await inc(['config', 'set', nome, `limits.memory=${cfgP.memoria}`])
        await inc(['start', nome])
        s.instRodando = true
        this.salvar()
        await this.esperarInstanciaPronta(nome)
      } else if (passo === 'preparar-instancia') {
        await this.preparar(s, cfgP)
        s.fase = 'ativa'
        this.salvar()
      } else if (passo === 'iniciar-instancia') {
        const r = await this.instancia.incus(['start', nome])
        if (r.codigo !== 0) throw new Error(`incus start: código ${r.codigo}`)
        s.instRodando = true
        this.salvar()
        await this.esperarInstanciaPronta(nome)
        if (s.fase === 'criando') {
          await this.preparar(s, cfgP)
          s.fase = 'ativa'
          this.salvar()
        }
      } else if (passo === 'espelhar-controle') {
        if (s.fase === 'criando') {
          await this.preparar(s, cfgP)
          s.fase = 'ativa'
        }
        if (!s.instRodando) s.instRodando = true
        // O que a VPS manda (pedido, resposta, recado, interromper, repositórios) vale sobre qualquer resto da instância.
        await this.espelhar(s, { forcarVps: true })
      } else if (passo === 'lancar-ponte') {
        const cmd = this.comandoDe(this.config.lancamento?.comando ?? COMANDO_LANCAR, s, {
          modelo: req.modelo,
          sessao: req.sessao ?? ''
        })
        await this.instSh(nome, cmd)
      } else if (passo === 'confirmar-ponte') {
        let de = false
        for (let i = 0; i < 8 && !de; i++) {
          de = (await this.instSh(nome, this.comandoDeVida(s), { aceita: [0, 1] })).codigo === 0
          if (!de) await this.dormir(500)
        }
        if (!de) throw new Error('a ponte não ficou de pé (a sessão não existe após o lançamento)')
        s.ponteDePe = true
        s.paradaDesdeMs = null
      } else if (passo === 'registrar-pedido') {
        s.pedidoId = req.id
        s.lancadaEm = this.agora()
        this.salvar()
      } else if (passo === 'gravar-vivas') {
        await this.gravarVivas()
      } else if (passo === 'apagar-fila') {
        await this.vpsOp('fila-apagar', { chave, id: req.id })
      }
    }
    this.log(`${chave}: ponte lançada em ${nome}`)
  }

  /** I5: o que a instância ganha na CRIAÇÃO (não nas relançadas). */
  async preparar(s, cfgP) {
    const nome = s.instancia
    const apelido = s.apelido
    const R = this.raizVpsSh
    const H = this.homeDe(nome)
    const vpsCmd = (cmd) => () => this.vps.spawnar(cmd)
    const instCmd = (cmd) => () => this.instancia.spawnarNa(nome, cmd)
    // `aceitaOrigem`: códigos de saída do comando da VPS que ainda contam como cópia feita (só o `tar` do clone, ver abaixo).
    const copiar = async (rotulo, cmdVps, cmdInst, { aceitaOrigem = [], ...opcoes } = {}) => {
      const r = await canalizar(vpsCmd(cmdVps), instCmd(cmdInst), opcoes)
      const origemOk = r.origem.codigo === 0 || aceitaOrigem.includes(r.origem.codigo)
      if (!origemOk || r.destino.codigo !== 0) {
        // O fim do stderr do tar (quem falhou, e por quê) vai para o registro: só os códigos não diagnosticavam a falha de 19/12.
        const fim = semCredencial(`${r.origem.erro ?? ''} ${r.destino.erro ?? ''}`)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(-300)
        throw new Error(
          `cópia de ${rotulo} falhou (vps ${r.origem.codigo}, instância ${r.destino.codigo})${fim ? `: ${fim}` : ''}`
        )
      }
      if (r.origem.codigo !== 0)
        this.log(
          `${s.chave}: cópia de ${rotulo}: o tar da VPS avisou (código ${r.origem.codigo}: arquivo mudou durante a leitura; seguiu)`
        )
    }
    await this.instSh(
      nome,
      `mkdir -p "${H}/atividades" "${H}/backlog" "${H}/regua" "${H}/mikoshi-ponte/sessoes" "${H}/projetos" "${H}/.config/mikoshi" && chmod 700 "${H}/.config/mikoshi"`
    )
    // Sessão que ficou em `criando` de antes desta mudança (ou pelo marco 1) ainda não tem a resolução: faz agora.
    if (!s.repositorios) {
      const r = await this.resolverDaAtividade(
        { chaveVps: chaveVpsDe(s) },
        apelido,
        cfgP,
        s.instancia
      )
      s.repositorios = r.repositorios
      s.protegidos = r.protegidos
    }
    // O clone: uma cópia fiel (com `.git` e os arquivos fora do git) no lugar do que a imagem trazia, MENOS os arquivos protegidos
    // (credencial do cliente, config com senha): eles nem saem da VPS. O padrão é ancorado e literal (`--no-wildcards`), entre aspas.
    const protegidos = exclusoesDoTar(apelido, s.protegidos ?? {})
    const semProtegidos = protegidos.length
      ? `--no-wildcards --anchored ${protegidos.map((p) => `--exclude=${aspas(p)}`).join(' ')} `
      : ''
    await copiar(
      `projetos/${apelido}`,
      `tar -c -C "${R}/projetos" ${semProtegidos}${apelido}`,
      `rm -rf "${H}/projetos/${apelido}" && tar -x --no-same-owner -C "${H}/projetos"`,
      // O clone pode estar em uso na VPS (uma atividade da pista "vps" editando): o GNU tar sai com 1 quando um arquivo muda durante
      // a leitura, e isso não é erro de cópia. O 2 (erro de verdade) e o `tar -x` da instância continuam exigindo sucesso.
      { aceitaOrigem: [1] }
    )
    await this.conferirCopiaLimpa(s)
    // A instância nasce NA BASE: o clone da VPS pode estar em branch de outra atividade, com mudança rastreada. Só mexe na cópia.
    await this.acertarBasesDaCopia(s)
    // A ponte implantada e a metodologia viva: a instância roda o que está no ar na VPS. As exclusões seguras valem sempre e a
    // configuração só acrescenta; cada padrão vai entre aspas para o shell remoto não o expandir.
    const padroes = [...new Set([...EXCLUIR_DA_PONTE, ...(cfgP.excluirDaPonte ?? [])])]
    for (const p of padroes)
      if (!PADRAO_EXCLUSAO.test(p)) throw new Error(`padrão de exclusão inválido: ${p}`)
    const fora = padroes.map((e) => `--exclude=${aspas(`./${e}`)}`).join(' ')
    await copiar(
      'mikoshi-ponte',
      `tar -c -C "${R}/mikoshi-ponte" ${fora} .`,
      `mkdir -p "${H}/mikoshi-ponte/sessoes" && tar -x --no-same-owner -C "${H}/mikoshi-ponte"`,
      // A ponte da VPS é viva (logs e arquivos de estado são regravados na raiz): o tar sai com 1 se um arquivo mudou durante a
      // leitura, igual ao clone acima. Em 19/12 isso derrubou um lançamento por 6 min. O 2 e o `tar -x` da instância seguem exigindo sucesso.
      { aceitaOrigem: [1] }
    )
    await copiar(
      'metodologia.md',
      `cat "${R}/metodologia.md"`,
      `cat > "${H}/metodologia.md.tmp" && mv "${H}/metodologia.md.tmp" "${H}/metodologia.md"`
    )
    // A ficha de acessos SINTÉTICA (só a política): a de verdade, com o texto do ambiente do cliente, nunca desce.
    await this.fichaSintetica(s)
    await this.fatosDeAmbiente(s)
    // A pasta da atividade (a web cria a `recebida` antes de pedir o lançamento) e os arquivos-ponto. Com slug desce SÓ a pasta dele:
    // a de outra atividade do mesmo apelido nunca vai para esta instância. Sem slug (marco 1, onboarding) valem as do apelido.
    const { slugs, estados } = await this.vpsOp(
      'atividades',
      s.slug ? { apelido, slug: s.slug } : { apelido }
    )
    // Lançada de uma `registrada`: a ponte é quem a assume (muda o estado); se ela parar sem isso, o fim é "não assumida".
    s.registrada = !!s.slug && estados?.[s.slug] === 'registrada'
    for (const slug of slugs) {
      await copiar(
        `atividades/${slug}`,
        `tar -c -C "${R}/atividades" ${slug}`,
        `tar -x --no-same-owner -C "${H}/atividades"`
      )
      const { lista } = await this.instOp(nome, 'listar', { raiz: 'atividades', slug })
      s.pastas[slug] = {
        assinatura: null,
        enviado: lista,
        ultimaReconciliacaoMs: this.agora(),
        propria: true,
        vista: true
      }
      if (!s.slugs.includes(slug)) s.slugs.push(slug)
    }
    if (s.slug && !s.slugs.includes(s.slug)) s.slugs.push(s.slug)
    // O histórico pequeno do backlog, ANTES do retrato que vira `backlogInicial`: o que já estava lá ao nascer nunca sobe nem conta
    // como fechamento. Só com slug (a cadeia de origem parte da atividade da sessão); `n: 0` desliga.
    if (s.slug) await this.descerHistorico(s, cfgP)
    // Pastas de referência de fora do projeto (`extras`): depois da cópia do clone, que apaga e refaz `projetos/<apelido>`. Descartáveis:
    // nada que desce aqui volta para a VPS (o retorno só enxerga os repositórios, a `.IA` deles, `atividades/` e `backlog/`).
    await this.descerExtras(s, cfgP)
    const ids = itensDoEspelho()
      .filter((i) => i.id.startsWith('p:'))
      .map((i) => i.id)
    const lidos = await this.vpsS(s, 'ler', { ids })
    const itens = ids.map((id) => ({ id, b64: lidos[id]?.existe ? lidos[id].b64 : null }))
    const gravados = await this.aplicarItens(s, 'inst', itens)
    for (const id of ids) {
      s.guardado[id] = {
        vps: { existe: !!lidos[id]?.existe, hash: lidos[id]?.hash ?? '' },
        inst: { existe: !!gravados[id]?.existe, hash: gravados[id]?.hash ?? '' }
      }
      // O que a instância sabe do arquivo ao nascer: base da mescla por chave quando ele subir (item "mesclar-ponto").
      if (lidos[id]?.existe)
        s.pontos[id] = hashesDoApelido(
          Buffer.from(lidos[id].b64, 'base64').toString('utf8'),
          apelido
        )
    }
    // O .jsonl e o .err: a instância nasce com a cópia do que a VPS tem AGORA, e o deslocamento começa no tamanho dela (o `.elo` da
    // VPS nasce junto, dizendo o mesmo). A ponte lê o próprio .jsonl inteiro (copiarSessaoParaAtividade, lerEventosDoJsonl), então a
    // história que veio da VPS precisa estar lá. O arquivo da VPS é o da chave da VPS e o da instância o da chave local.
    for (const arq of ['jsonl', 'err']) {
      const dados = await this.vpsS(
        s,
        'jsonl-completo',
        { arquivo: arq, pedidoId: s.eloId },
        { bruto: true }
      )
      await this.instS(s, 'escrever-bruto', { arquivo: arq }, { entrada: dados })
      s[arq] = { offset: dados.length }
    }
    // O token: do arquivo do host para um arquivo 600 do `jean`, sem passar por argumento, tela ou log.
    await this.instSh(
      nome,
      `umask 077 && mkdir -p "${H}/.config/mikoshi" && cat > "${H}/.config/mikoshi/claude-token.tmp" && chmod 600 "${H}/.config/mikoshi/claude-token.tmp" && mv "${H}/.config/mikoshi/claude-token.tmp" "${H}/.config/mikoshi/claude-token"`,
      { entrada: readFileSync(this.config.tokenArquivo) }
    )
    await this.instSh(
      nome,
      `cat > "${H}/lancar-ponte.sh.tmp" && chmod 700 "${H}/lancar-ponte.sh.tmp" && mv "${H}/lancar-ponte.sh.tmp" "${H}/lancar-ponte.sh"`,
      { entrada: Buffer.from(lancarPonteSh(this.config.nome), 'utf8') }
    )
    // O ponto de partida do git (I7): o que a instância tinha ao nascer veio da VPS, então não precisa voltar.
    const repos = s.repositorios.map((r) => r.rel)
    const ir = await this.instS(s, 'retrato', { vivaCmd: null, repos })
    for (const R of s.repositorios) {
      const r = ir.repos[R.rel]
      if (!r) {
        this.log(`${s.chave}: ${R.rel} não é um repositório git na instância (ignorado)`)
        continue
      }
      R.base ??= r.head
      s.refs[R.rel] = {
        base: R.base,
        inicial: { ...r.heads },
        devolvido: { ...r.heads },
        // As remotas do clone ao nascer: uma branch que já existia no remoto do cliente nunca é "nova desta atividade".
        remotasIniciais: { ...(r.remotas ?? {}) }
      }
    }
    s.backlogInicial = Object.keys(ir.pastas.backlog)
    // O retrato da base de conhecimento que não está no git (`.IA`): o documentador a altera dentro da instância e, sem isto, a
    // mudança morreria com ela. No fechamento o que mudou volta para o clone da VPS (devolverIA).
    const ia = await this.instOp(nome, 'ia-retrato', { repos: this.raizesDaIA(s, cfgP) })
    s.ia = ia.repos
    await this.guardarBaseIA(s, ia)
    if (ia.grandes?.length)
      this.log(
        `${s.chave}: .IA com arquivo acima de 4 MB, que não será devolvido: ${ia.grandes.join(', ')}`
      )
    this.log(`${s.chave}: instância ${nome} preparada`)
  }
  /**
   * `acessos/<apelido>/ACESSOS.md` da instância: só a ficha sintética que o script da ponte gera na VPS (estado `ok`), e NADA mais em
   * `acessos/`. Sem ficha (ausente, inválida, sem script, script que falha, JSON ilegível, markdown fora do padrão) o arquivo não
   * existe e a atividade roda assim mesmo (como o Laboratório). Nunca lança e nunca imprime o conteúdo do markdown.
   * Nenhuma outra cópia deste executor leva `acessos/`: o `tar` do projeto é só `projetos/<apelido>`, a ponte copia `mikoshi-ponte`
   * (a ficha mora em `~/acessos`, fora dela), e o resto é `metodologia.md`, `atividades/`, `backlog/` e arquivos de `sessoes/`.
   */
  async fichaSintetica(s) {
    let estado = 'falhou'
    let motivo = ''
    let markdown = null
    let nomes = null
    try {
      const r = await this.vpsOp('ficha-sintetica', { apelido: s.apelido }, { timeoutMs: 45_000 })
      estado = String(r.estado ?? 'ilegivel').slice(0, 40)
      // O motivo de `invalida` vem do validador da ficha e pode citar um pedaço do json torto dela (texto do cliente): nunca vai
      // para o registro. Os motivos que este executor mesmo produz (tempo, código de saída, markdown fora do padrão) aparecem.
      motivo = estado === 'invalida' ? '' : motivoCurto(r.motivo ?? '')
      if (estado === 'ok') {
        const m = r.markdown
        if (typeof m !== 'string' || !m.trim())
          [estado, motivo] = ['markdown-fora-do-padrao', 'vazio ou não é texto']
        else if (m.includes('\0'))
          [estado, motivo] = ['markdown-fora-do-padrao', 'tem caractere NUL']
        else if (Buffer.byteLength(m, 'utf8') > 8 * 1024)
          [estado, motivo] = ['markdown-fora-do-padrao', 'passa de 8 KB']
        else markdown = m
        // "com VPN" só quando o tipo é uma VPN de verdade: `nenhuma` também chega como campo `vpn` e não é VPN.
        // Os nomes do ambiente (só nomes, sem segredo): campo que a ponte nova devolve. Ausente (ponte antiga) não é erro; fora da
        // forma não grava e vai ao registro SEM os nomes.
        if (r.nomes !== undefined) {
          const n = validarNomesDoAmbiente(r.nomes)
          if (n.ok) nomes = { ...JSON.parse(n.texto), _prefixos: n.prefixos }
          else
            this.logErro(
              s.chave,
              `${s.chave}: nomes do ambiente: fora da forma (${n.motivo}); a atividade roda sem eles`
            )
        }
      }
    } catch (e) {
      estado = 'falhou'
      motivo = motivoCurto(semCredencial(e.message))
    }
    const decisoes = await this.decisoesDoProjeto(s)
    try {
      // As decisões vão no stdin (até 256 KB não cabem num argumento); a ficha segue no argumento, como sempre. Cada uma é
      // independente: projeto sem ficha pode ter decisões e vice-versa.
      const r = await this.instS(
        s,
        'ficha-gravar',
        {
          apelido: s.apelido,
          markdown,
          ...(decisoes ? { comDecisoes: true } : {}),
          ...(nomes ? { nomes: { prefixosDoBanco: nomes.prefixosDoBanco, vpn: nomes.vpn } } : {})
        },
        decisoes ? { entrada: Buffer.from(decisoes, 'utf8') } : {}
      )
      if (decisoes) {
        // Só o NÚMERO vai ao registro: o texto de uma decisão nunca.
        if (typeof r.decisoes === 'number')
          this.log(
            `${s.chave}: decisões registradas do projeto: ${r.decisoes} desceram para a instância`
          )
        else
          this.logErro(
            s.chave,
            `${s.chave}: decisões registradas do projeto: a instância recusou o arquivo; a atividade roda sem elas`
          )
      }
      if (nomes) {
        // Só contagens no registro: os nomes (prefixos, tipo da VPN) nunca.
        if (r.nomes === true)
          this.log(
            `${s.chave}: nomes do ambiente: ${nomes._prefixos} prefixo(s) do banco${nomes.vpn && nomes.vpn.tipo !== 'nenhuma' ? ', com VPN' : ', sem VPN'} desceram para a instância`
          )
        else
          this.logErro(
            s.chave,
            `${s.chave}: nomes do ambiente: a instância recusou o arquivo; a atividade roda sem eles`
          )
      }
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: ficha de acessos: não consegui acertar acessos/ na instância: ${motivoCurto(e.message)}`
      )
      return
    }
    if (markdown !== null) this.log(`${s.chave}: ficha de acessos sintética gravada na instância`)
    else if (estado === 'ausente')
      this.log(`${s.chave}: ficha de acessos: ausente (a atividade roda sem ficha)`)
    else
      this.logErro(
        s.chave,
        `${s.chave}: ficha de acessos: ${estado}; a atividade roda sem ficha${estado === 'invalida' ? ' (o motivo está na ficha, na VPS)' : motivo ? ` (${motivo})` : ''}`
      )
  }
  /**
   * As decisões registradas do dono do projeto (`acessos/<apelido>/decisoes.json` na VPS), como TEXTO JSON reserializado pelo
   * auxiliar da VPS, ou null. Nunca lança e nunca registra o conteúdo: `ausente` não é erro; `invalido`, `grande-demais` e falha
   * da operação vão por `logErro` só com o estado. Confere a forma de novo aqui, porque o que volta da VPS é dado, não confiança.
   */
  async decisoesDoProjeto(s) {
    let r
    try {
      r = await this.vpsOp('decisoes-do-projeto', { apelido: s.apelido }, { timeoutMs: 45_000 })
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: decisões registradas do projeto: falhou (${motivoCurto(semCredencial(e.message))}); a atividade roda sem elas`
      )
      return null
    }
    const estado = String(r?.estado ?? 'ilegivel').slice(0, 40)
    if (estado === 'ausente') {
      this.log(`${s.chave}: decisões registradas do projeto: ausente (nada a descer)`)
      return null
    }
    let ok = false
    if (
      estado === 'ok' &&
      typeof r.decisoes === 'string' &&
      Buffer.byteLength(r.decisoes, 'utf8') <= 256 * 1024
    ) {
      try {
        const o = JSON.parse(r.decisoes)
        ok = !!o && typeof o === 'object' && !Array.isArray(o) && Array.isArray(o.decisoes)
      } catch {
        // torto
      }
    }
    if (!ok) {
      this.logErro(
        s.chave,
        `${s.chave}: decisões registradas do projeto: ${estado === 'ok' ? 'invalido' : estado}; a atividade roda sem elas`
      )
      return null
    }
    return r.decisoes
  }
  /**
   * Os fatos de ambiente do projeto (`~/claude/<apelido>/fatos-de-ambiente.md`, que na VPS costuma ser um link para a memória do
   * Claude Code): sem eles a PO e a Arquiteta da instância não sabem o que o chat mediu no ambiente de teste. A VPS resolve o link e
   * só devolve o texto se o alvo real for arquivo comum de até 256 KB dentro das duas raízes permitidas; a instância o grava como
   * ARQUIVO COMUM 600. Nunca lança e o registro leva só o estado e o tamanho, nunca o texto.
   */
  async fatosDeAmbiente(s) {
    let r
    try {
      r = await this.vpsOp('fatos-de-ambiente', { apelido: s.apelido }, { timeoutMs: 45_000 })
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: fatos de ambiente: falhou (${motivoCurto(semCredencial(e.message))}); a atividade roda sem eles`
      )
      return
    }
    const estado = String(r?.estado ?? 'ilegivel').slice(0, 40)
    if (estado === 'ausente') {
      this.log(`${s.chave}: fatos de ambiente: ausente`)
      return
    }
    const texto = r?.texto
    // O que volta da VPS é dado: confere a forma de novo antes de gravar.
    if (
      estado !== 'ok' ||
      typeof texto !== 'string' ||
      !texto ||
      texto.includes('\0') ||
      Buffer.byteLength(texto, 'utf8') > 256 * 1024
    ) {
      this.logErro(
        s.chave,
        `${s.chave}: fatos de ambiente: ${estado === 'ok' ? 'invalido' : estado}; a atividade roda sem eles`
      )
      return
    }
    try {
      const g = await this.instS(
        s,
        'fatos-gravar',
        { apelido: s.apelido },
        { entrada: Buffer.from(texto, 'utf8') }
      )
      if (g?.ok) this.log(`${s.chave}: fatos de ambiente: ok, ${g.tamanho} byte(s) gravados`)
      else this.logErro(s.chave, `${s.chave}: fatos de ambiente: a instância recusou o arquivo`)
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: fatos de ambiente: não gravou na instância (${motivoCurto(e.message)})`
      )
    }
  }
  /** Os nomes (basename) dos arquivos protegidos de todos os repositórios: o filtro das pastas inteiras e dos extras compara por eles. */
  nomesProtegidos(s) {
    return [
      ...new Set(
        Object.values(s.protegidos ?? {})
          .flat()
          .map((p) => String(p).split('/').pop())
          .filter(Boolean)
      )
    ]
  }
  /**
   * Copia para a instância as pastas de referência de `cfgP.extras` (caminhos relativos à casa, sob `projetos/`), cada uma para o
   * MESMO caminho. A VPS valida de novo, aplica o filtro das pastas inteiras do histórico e o teto `extrasTetoMb` (padrão 200): o extra
   * que não cabe inteiro não vai. Extra que se sobrepõe a um repositório da atividade é recusado (o clone é refeito por outra cópia
   * e a `.IA` dele volta no fechamento). Nunca impede a atividade de nascer: qualquer falha vira linha de registro.
   */
  async descerExtras(s, cfgP) {
    const lista = cfgP.extras
    if (lista == null || (Array.isArray(lista) && !lista.length)) return
    try {
      if (!Array.isArray(lista)) {
        this.logErro(
          s.chave,
          `${s.chave}: extras: a configuração precisa ser uma lista; nada desceu`
        )
        return
      }
      const reservados = [...(s.repositorios ?? []).map((r) => r.rel), `projetos/${s.apelido}`]
      const caminhos = []
      for (const c of [...new Set(lista)].slice(0, 20)) {
        const m = motivoDeExtraInvalido(c)
        if (m) {
          this.logErro(s.chave, `${s.chave}: extras: ${String(c).slice(0, 80)} recusado (${m})`)
        } else if (
          reservados.some((r) => c === r || c.startsWith(`${r}/`) || r.startsWith(`${c}/`))
        ) {
          this.logErro(
            s.chave,
            `${s.chave}: extras: ${c} recusado (se sobrepõe a um repositório da atividade)`
          )
        } else caminhos.push(c)
      }
      if (!caminhos.length) return
      const tetoMb =
        Number.isFinite(cfgP.extrasTetoMb) && cfgP.extrasTetoMb >= 0 ? cfgP.extrasTetoMb : 200
      const r = await this.vpsOp(
        'extras',
        { caminhos, tetoMb, protegidos: this.nomesProtegidos(s) },
        { timeoutMs: 180_000 }
      )
      for (const it of r.itens ?? []) {
        if (it.estado === 'ok') continue
        const porque =
          it.estado === 'teto'
            ? `não cabe inteiro no teto de ${tetoMb} MB`
            : it.estado === 'ausente'
              ? 'ausente na VPS'
              : 'caminho inválido na VPS'
        this.logErro(
          s.chave,
          `${s.chave}: extras: ${String(it.caminho).slice(0, 120)} não desceu (${porque})`
        )
      }
      if (!r.arquivos?.length) return
      const R = this.raizVpsSh
      const H = this.homeDe(s.instancia)
      const c = await canalizar(
        () => this.vps.spawnar(`tar -c --ignore-failed-read -C "${R}" --null -T -`),
        () => this.instancia.spawnarNa(s.instancia, `tar -x --no-same-owner -C "${H}"`),
        { entradaOrigem: Buffer.from(r.arquivos.join('\0')) }
      )
      if (!c.ok) throw new Error(`vps ${c.origem.codigo}, instância ${c.destino.codigo}`)
      const ok = (r.itens ?? []).filter((it) => it.estado === 'ok')
      const mb = Math.round(ok.reduce((t, it) => t + (it.bytes ?? 0), 0) / (1024 * 1024))
      const fora = Object.values(r.fora ?? {}).reduce((t, n) => t + (Number(n) || 0), 0)
      this.log(
        `${s.chave}: extras desceram: ${ok.length} pasta(s), ${r.arquivos.length} arquivo(s) (${mb} MB), ${fora} arquivo(s) fora por regra`
      )
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: extras não desceram: ${motivoCurto(semCredencial(e.message))}`
      )
    }
  }
  /**
   * Copia para o `~/backlog` da instância o recorte que a VPS lista (op `historico`): os cinco arquivos das `n` atividades mais
   * recentes e da cadeia de origem, MAIS pastas inteiras (filtradas) da cadeia de origem e das `inteiras` mais recentes da mesma task,
   * até `tetoMb`. A VPS aplica o filtro (sem `node_modules`/`.git`/link/sessão/prompts/observações, sem arquivo protegido ou de nome
   * proibido, sem arquivo acima de 64 MB). Arquivo que some entre a lista e a cópia não derruba a criação (`--ignore-failed-read` faz o
   * `tar` avisar e sair com 0), e qualquer falha daqui só empobrece o contexto dos agentes: vira linha de registro, nunca impede a
   * atividade de nascer.
   */
  async descerHistorico(s, cfgP) {
    const n = cfgP.historico?.n ?? 10
    if (!(n > 0)) return
    const naoNeg = (v, padrao) => (Number.isFinite(v) && v >= 0 ? v : padrao)
    const inteiras = Math.floor(naoNeg(cfgP.historico?.inteiras, 3))
    const tetoMb = naoNeg(cfgP.historico?.tetoMb, 800)
    try {
      const { arquivos, resumo } = await this.vpsOp(
        'historico',
        {
          apelido: s.apelido,
          slug: s.slug,
          n,
          inteiras,
          tetoMb,
          protegidos: this.nomesProtegidos(s)
        },
        { timeoutMs: 180_000 }
      )
      if (!arquivos?.length) {
        this.log(`${s.chave}: histórico: nada no backlog da VPS para descer`)
        return
      }
      const R = this.raizVpsSh
      const H = this.homeDe(s.instancia)
      const r = await canalizar(
        () => this.vps.spawnar(`tar -c --ignore-failed-read -C "${R}/backlog" --null -T -`),
        () => this.instancia.spawnarNa(s.instancia, `tar -x --no-same-owner -C "${H}/backlog"`),
        { entradaOrigem: Buffer.from(arquivos.join('\0')) }
      )
      if (!r.ok) throw new Error(`vps ${r.origem.codigo}, instância ${r.destino.codigo}`)
      const pastas = new Set(arquivos.map((a) => a.split('/')[0])).size
      if (!inteiras) {
        this.log(`${s.chave}: histórico desceu: ${pastas} pasta(s), ${arquivos.length} arquivo(s)`)
        return
      }
      const inteirasDescidas = resumo?.inteiras ?? []
      const mb = Math.round(
        inteirasDescidas.reduce((t, i) => t + (i.bytes ?? 0), 0) / (1024 * 1024)
      )
      const fora = Object.values(resumo?.fora ?? {}).reduce((t, v) => t + (Number(v) || 0), 0)
      this.log(
        `${s.chave}: histórico desceu: ${pastas} pasta(s), ${inteirasDescidas.length} inteira(s) (${mb} MB), ${resumo?.resumidas?.length ?? 0} resumida(s) por teto, ${fora} arquivo(s) fora por regra`
      )
      // Só nomes de pasta (slug da atividade): nunca o caminho de um arquivo.
      if (inteirasDescidas.length || resumo?.resumidas?.length)
        this.log(
          `${s.chave}: histórico, pastas inteiras: ${inteirasDescidas.map((i) => i.pasta).join(', ') || 'nenhuma'}${resumo?.resumidas?.length ? `; resumidas por teto: ${resumo.resumidas.join(', ')}` : ''}`
        )
    } catch (e) {
      this.logErro(s.chave, `${s.chave}: histórico não desceu: ${e.message}`)
    }
  }
  /** Onde fica a cópia de base da `.IA` de uma sessão: uma pasta por sessão dentro do estado do executor. */
  pastaDaBaseIA(s) {
    return join(this.dirEstado, 'ia-base', s.chave)
  }
  /**
   * Guarda o CONTEÚDO que a `.IA` tinha quando a instância nasceu (igual ao da VPS naquele momento): sem ele o fechamento só sabe
   * "mudou na VPS" e cada atividade paralela que toca o mesmo arquivo vira conflito manual; com ele há mescla de três vias. Só arquivo
   * de até IA_BASE_POR_ARQUIVO e até IA_BASE_POR_SESSAO no total; o que ficar de fora (ou qualquer falha aqui) mantém o comportamento
   * sem mescla, e uma falha nunca impede a instância de nascer.
   */
  async guardarBaseIA(s, ia) {
    s.iaBase = false
    const pasta = this.pastaDaBaseIA(s)
    rmSync(pasta, { recursive: true, force: true }) // restos de uma sessão anterior com a mesma chave
    try {
      let total = 0
      let guardados = 0
      let fora = 0
      for (const [rel, arquivos] of Object.entries(ia.repos ?? {})) {
        const tam = ia.tamanhos?.[rel] ?? {}
        const quero = []
        for (const c of Object.keys(arquivos).sort()) {
          const t = tam[c]
          if (
            !caminhoDeIASeguro(c) ||
            typeof t !== 'number' ||
            t > LIMITES.IA_BASE_POR_ARQUIVO ||
            total + t > LIMITES.IA_BASE_POR_SESSAO
          ) {
            fora++
            continue
          }
          total += t
          quero.push(c)
        }
        for (let i = 0; i < quero.length; i += 50) {
          const caminhos = quero.slice(i, i + 50)
          const lidos = await this.instOp(s.instancia, 'ia-ler', { repo: rel, caminhos })
          for (const c of caminhos) {
            if (lidos[c]?.hash !== arquivos[c]) {
              fora++ // mudou entre o retrato e a leitura: não é a base que o retrato diz
              continue
            }
            const destino = join(pasta, encodeURIComponent(rel), c)
            mkdirSync(dirname(destino), { recursive: true })
            writeFileSync(destino, Buffer.from(lidos[c].b64, 'base64'))
            guardados++
          }
        }
      }
      s.iaBase = guardados > 0
      this.log(
        `${s.chave}: base da .IA guardada para a mescla: ${guardados} arquivo(s)${fora ? `, ${fora} fora (acima do limite por arquivo ou do total da sessão)` : ''}`
      )
    } catch (e) {
      s.iaBase = false
      rmSync(pasta, { recursive: true, force: true })
      this.logErro(
        s.chave,
        `${s.chave}: base da .IA não guardada (sem mescla no fechamento): ${e.message}`
      )
    }
  }
  /** O conteúdo de base de um arquivo, em base64, ou null (sem cópia, apagada, ou que não confere com o hash do nascimento). */
  lerBaseIA(s, rel, caminho, hash) {
    if (!s.iaBase || !hash || !caminhoDeIASeguro(caminho)) return null
    try {
      const dados = readFileSync(join(this.pastaDaBaseIA(s), encodeURIComponent(rel), caminho))
      return createHash('sha1').update(dados).digest('hex') === hash
        ? dados.toString('base64')
        : null
    } catch {
      return null
    }
  }
  apagarBaseIA(s) {
    rmSync(this.pastaDaBaseIA(s), { recursive: true, force: true })
  }
  /** Pastas de base de sessões que já não precisam delas (encerrada, perdida, devolvida ou sem registro): sobras de queda. */
  varrerBasesIA() {
    const raiz = join(this.dirEstado, 'ia-base')
    let nomes = []
    try {
      nomes = readdirSync(raiz)
    } catch {
      return
    }
    for (const n of nomes) {
      const s = this.estado.sessoes[n]
      if (!s || !['ativa', 'criando'].includes(s.fase) || s.iaDevolvida)
        rmSync(join(raiz, n), { recursive: true, force: true })
    }
  }
  /** Os repositórios da sessão: os resolvidos na criação (pedido ou configuração); sessão anterior a isso segue na configuração. */
  reposDe(s, cfgP) {
    return s.repositorios?.map((r) => r.rel) ?? cfgP.repositorios ?? [`projetos/${s.apelido}`]
  }
  /** Onde procurar `.IA`: cada repositório do projeto e a pasta do projeto (que pode não ser um repositório). */
  raizesDaIA(s, cfgP) {
    return [...new Set([...this.reposDe(s, cfgP), `projetos/${s.apelido}`])]
  }
  /**
   * Quais repositórios, que base e quais protegidos esta atividade tem: a lista do `pedido.json` da VPS (`projeto.repositorios`) manda;
   * sem ela vale a configuração. Falha com motivo claro (lançamento recusado) em vez de adivinhar.
   */
  async resolverDaAtividade(v, apelido, cfgP, nomeInst) {
    const lidos = await this.vpsOp('ler', { ids: ['c:pedido.json'], chave: v.chaveVps })
    let lista = null
    let pastaDoPedido = null
    let casas = []
    let textoDoPedido = ''
    if (lidos['c:pedido.json']?.existe) {
      let pedido
      try {
        pedido = JSON.parse(Buffer.from(lidos['c:pedido.json'].b64, 'base64').toString('utf8'))
      } catch {
        throw new Error('o pedido.json da atividade na VPS não é um JSON legível')
      }
      // A ordem: `projeto.repositorios` (lista não vazia), senão `repositoriosDoExecutor` (a mesma forma, no nível de cima do pedido).
      // As duas passam pela mesma validação em `resolverRepositorios`.
      const naoVazia = (l) => (Array.isArray(l) && l.length ? l : null)
      lista = naoVazia(pedido?.projeto?.repositorios) ?? naoVazia(pedido?.repositoriosDoExecutor)
      if (typeof pedido?.projeto?.pasta === 'string') pastaDoPedido = pedido.projeto.pasta
      // O texto que o dono escreveu (a web grava em `pedidoBase64`). Base64 ilegível ou ausente: sem texto, nenhuma branch preexistente
      // é liberada.
      if (typeof pedido?.pedidoBase64 === 'string')
        textoDoPedido = Buffer.from(pedido.pedidoBase64, 'base64')
          .toString('utf8')
          .slice(0, 64 * 1024)
      if ((Array.isArray(lista) && lista.length) || pastaDoPedido) {
        const c = await this.vpsOp('casa')
        // A `pasta` do pedido pode ser o caminho da VPS ou o da INSTÂNCIA (a ponte, lá dentro, vê `<casa da instância>/projetos/...` e
        // usa o que o pedido traz como está). Em produção as duas casas são `/home/jean`; com `vps.raiz` (árvore isolada) diferem.
        // O caminho relativo à casa é o mesmo nos dois lados, e o resto da validação (dentro de `projetos/<apelido>/`) vale igual.
        casas = [c.casa, c.real, this.homeDe(nomeInst)]
      }
    }
    const r = resolverRepositorios({ apelido, cfgP, lista, casas, pastaDoPedido })
    if (r.erro) throw new Error(`repositórios da atividade: ${r.erro}`)
    if (r.deduzido)
      this.log(
        `${apelido}: repositório deduzido pela pasta do pedido (${r.repositorios[0].rel}), sem lista de repositórios no pedido nem na configuração`
      )
    return { ...r, textoDoPedido }
  }
  /**
   * Para cada repositório de base CONHECIDA (do pedido ou da configuração; base nula = "a branch em uso", como no Laboratório, não
   * entra): na CÓPIA da instância, HEAD fora da base ou mudança em arquivo rastreado vira `git checkout -f <base>`. Sem `git clean`:
   * arquivo não rastreado (a `.IA` fora do git, `node_modules`) fica. Base que não existe no clone copiado falha o lançamento.
   * O que foi descartado entra no registro (branch de origem e quantos arquivos, nunca conteúdo). Roda ANTES do retrato inicial de
   * refs, para `inicial` e `remotasIniciais` descreverem a instância já na base.
   */
  async acertarBasesDaCopia(s) {
    for (const R of s.repositorios ?? []) {
      if (R.base == null) continue
      const r = await this.instS(s, 'acertar-base', { repo: R.rel, branchBase: R.base })
      if (r.ausente) continue
      if (!r.ok) throw new Error(`${R.rel}: ${r.motivo}`)
      if (r.mudou)
        this.log(
          `${s.chave}: ${R.rel}: a cópia saiu de ${r.de} (${r.arquivos} arquivo(s) rastreado(s) com mudança) e foi para a base ${R.base}; o clone da VPS não foi tocado`
        )
    }
  }
  /**
   * Depois da cópia do clone: (1) nenhum arquivo protegido pode existir na instância; (2) nenhum clone leva credencial do remoto
   * (seções `credential.*`, cabeçalhos de autorização e `usuario:senha@` nas URLs). Qualquer falha aqui falha o lançamento.
   */
  async conferirCopiaLimpa(s) {
    const H = this.homeDe(s.instancia)
    const caminhos = Object.entries(s.protegidos ?? {}).flatMap(([rel, itens]) =>
      itens.map((p) => `${rel}/${p}`)
    )
    if (caminhos.length) {
      const script = caminhos
        .map(
          (c) =>
            `if [ -e ${aspas(`${H}/${c}`)} ] || [ -L ${aspas(`${H}/${c}`)} ]; then echo ${aspas(c)}; fi`
        )
        .join('\n')
      const r = await this.instSh(s.instancia, script)
      const achados = r.saida.toString('utf8').split('\n').filter(Boolean)
      if (achados.length)
        throw new Error(`arquivo protegido chegou à instância: ${achados.join(', ')}`)
    }
    const sane = await this.instS(s, 'sanear-git', { repos: s.repositorios.map((r) => r.rel) })
    for (const [rel, r] of Object.entries(sane ?? {})) {
      if (r?.erro) throw new Error(`não consegui limpar a credencial do clone ${rel}: ${r.erro}`)
      if (r?.insteadOfComCredencial)
        throw new Error(
          `o .git/config de ${rel} tem url.*.insteadOf com credencial: o executor não o copia (corrija o clone da VPS)`
        )
    }
  }

  // --- o espelho do ciclo --------------------------------------------------------------------------------------------
  async cicloDaSessao(s, vr) {
    if (!s.instRodando) {
      s.ponteDePe = false
      return
    }
    const nome = s.instancia
    const cfgP = this.config.projetos?.[s.apelido]
    if (!cfgP) return
    const repos = this.reposDe(s, cfgP)
    let ir
    // A hora (relógio de verdade) do retrato: um pedido de ambiente visto nele que já foi entregue DEPOIS disto é retrato velho.
    const retratoEm = Date.now()
    try {
      ir = await this.instS(s, 'retrato', { vivaCmd: this.comandoDeVida(s), repos })
    } catch (e) {
      // A instância pode ter parado por fora (reinício do notebook): o Incus diz.
      const info = await this.infoDaInstancia(nome).catch(() => null)
      if (info && !info.rodando) {
        s.instRodando = false
        s.ponteDePe = false
        this.salvar()
        this.log(`${s.chave}: a instância ${nome} não está rodando`)
        return
      }
      throw e
    }
    const agora = this.agora()
    s.ponteDePe = ir.viva
    if (ir.viva) s.paradaDesdeMs = null
    else if (s.paradaDesdeMs == null) s.paradaDesdeMs = agora

    const espelho = await this.espelhar(s, { vr, ir })
    // O git a pedido vem DEPOIS do espelho: o ok do cartão de merge que chegou neste ciclo já vale. Uma falha aqui não derruba o resto.
    try {
      await this.servirAcao(s, ir)
    } catch (e) {
      this.logErro(s.chave, `${s.chave}: git a pedido: ${motivoCurto(semCredencial(e.message))}`)
    }
    // A leitura do ambiente NÃO é esperada aqui: sai em segundo plano (um pedido por sessão) e o ciclo segue.
    try {
      this.servirAmbiente(s, ir, retratoEm)
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: ambiente a pedido: ${motivoCurto(semCredencial(e.message))}`
      )
    }
    await this.acrescentarSessao(s, ir)
    await this.sincronizarPastas(s, vr, ir, espelho.cartaoNovo)
    await this.devolverCodigo(s, ir)
    await this.cuidarDaInstancia(s, vr, ir, espelho)
    this.salvar()
  }

  /** I1. Sem `ctx`, busca os dois retratos (o lançamento usa assim, antes da ponte subir). */
  async espelhar(s, { forcarVps = false, vr = null, ir = null } = {}) {
    if (!vr) vr = await this.retratoVps(s)
    if (!ir) ir = await this.instS(s, 'retrato', { vivaCmd: null, repos: [] })
    const { acoes, novoGuardado, conflitos } = decidirEspelho({
      itens: itensDoEspelho(),
      guardado: s.guardado,
      vps: vr.arquivos,
      inst: ir.arquivos,
      forcarVps
    })
    for (const c of conflitos)
      this.log(`${s.chave}: conflito em ${c}, resolvido pela regra do arquivo`)
    const guardado = { ...s.guardado }
    for (const [id, g] of Object.entries(novoGuardado))
      if (!acoes.some((a) => a.id === id)) guardado[id] = g
    let cartaoNovo = false
    for (const [de, para] of [
      ['vps', 'inst'],
      ['inst', 'vps']
    ]) {
      const lote = acoes.filter((a) => a.de === de)
      if (!lote.length) continue
      try {
        const copiar = lote.filter((a) => a.tipo === 'copiar').map((a) => a.id)
        const lidos = copiar.length
          ? await (de === 'vps'
              ? this.vpsS(s, 'ler', { ids: copiar })
              : this.instS(s, 'ler', { ids: copiar }))
          : {}
        // Quem sumiu entre o retrato e a leitura fica para o próximo ciclo.
        const prontos = lote.filter((a) => a.tipo === 'apagar' || lidos[a.id]?.existe)
        // O arquivo-ponto que sobe NÃO substitui o da VPS (outra instância e outros projetos têm chaves nele): é mesclado.
        const mesclar = para === 'vps' ? prontos.filter((a) => a.id.startsWith('p:')) : []
        const diretos = prontos.filter((a) => !mesclar.includes(a))
        const itens = diretos.map((a) => ({
          id: a.id,
          b64: a.tipo === 'copiar' ? lidos[a.id].b64 : null
        }))
        const gravados = itens.length ? await this.aplicarItens(s, para, itens) : {}
        for (const a of diretos) {
          const r = gravados[a.id]
          guardado[a.id] = {
            vps: { existe: !!r?.existe, hash: r?.hash ?? '' },
            inst: { existe: !!r?.existe, hash: r?.hash ?? '' }
          }
          if (a.id === 'c:pergunta.json' && de === 'inst' && a.tipo === 'copiar') cartaoNovo = true
          if (a.tipo === 'copiar') {
            this.notarGateDeMerge(s, a.id, de, lidos[a.id]?.b64)
            this.notarCartaoDeEscrita(s, a.id, de, lidos[a.id]?.b64)
          }
        }
        for (const a of mesclar) guardado[a.id] = await this.mesclarPonto(s, a, lidos[a.id])
        if (!prontos.length) continue
        this.log(
          `${s.chave}: espelho ${de}->${para}: ${prontos.map((a) => `${a.tipo === 'apagar' ? '-' : '+'}${a.id}`).join(' ')}`
        )
      } catch (e) {
        this.logErro(s.chave, `${s.chave}: espelho ${de}->${para} falhou: ${e.message}`)
      }
    }
    s.guardado = guardado
    return { cartaoNovo, emDia: acoes.length === 0 }
  }

  /**
   * O arquivo-ponto da instância entra no da VPS só nas chaves do apelido da sessão (operação `mesclar-ponto`). Devolve o retrato
   * guardado do arquivo. Quando a VPS recusa a mescla (um dos lados não é objeto JSON) nada muda lá, o retrato guardado passa a
   * valer como "em dia" para não repetir a tentativa a cada ciclo, e o motivo vai para o log.
   */
  async mesclarPonto(s, acao, lido) {
    const id = acao.id
    const copiar = acao.tipo === 'copiar'
    const entrada = copiar ? Buffer.from(lido.b64, 'base64') : null
    const r = await this.vpsOp(
      'mesclar-ponto',
      // `baseDoPonto` e não `base`: `vpsOp` põe a raiz da VPS em `base`, e o mesmo nome apagava os hashes e trocava a mescla por chave pela troca simples.
      {
        nome: id.slice(2),
        apelido: s.apelido,
        ausente: !copiar,
        baseDoPonto: s.pontos?.[id] ?? null
      },
      { entrada }
    )
    if (r.ok)
      (s.pontos ??= {})[id] = copiar ? hashesDoApelido(entrada.toString('utf8'), s.apelido) : {}
    else this.logErro(s.chave, `${s.chave}: ${id} não mesclado: ${r.motivo}`)
    return {
      vps: { existe: !!r.existe, hash: r.hash ?? '' },
      inst: { existe: copiar, hash: copiar ? (lido.hash ?? '') : '' }
    }
  }

  /** I2: o `.jsonl` e o `.err`, da instância para a VPS, por acréscimo. */
  async acrescentarSessao(s, ir) {
    for (const arq of ['jsonl', 'err']) {
      const estadoArq = s[arq]
      if (estadoArq.offset == null) continue
      if (estadoArq.bloqueado) {
        // Bloqueio vindo de um estado anterior a este campo: passa a contar daqui.
        this.bloquear(s, arq, `.${arq} bloqueado: ${estadoArq.bloqueado}`)
        continue
      }
      for (let volta = 0; volta < 8; volta++) {
        const plano = planejarAcrescimo({ tamanhoInst: ir[arq].tam, offset: estadoArq.offset })
        if (plano?.divergencia) {
          estadoArq.bloqueado = plano.divergencia
          this.bloquear(s, arq, `.${arq} bloqueado: ${plano.divergencia}`)
          this.log(`${s.chave}: .${arq} bloqueado: ${plano.divergencia}`)
          break
        }
        if (!plano) break
        const max = plano.ate - plano.de
        const trecho = (
          await this.instS(s, 'trecho', { arquivo: arq, de: plano.de, max }, { bruto: true })
        ).saida
        // Com a ponte parada o que sobrar sem quebra de linha também sobe (o .err pode acabar no meio de uma linha).
        const corte = cortarEmLinha(trecho, trecho.length >= max || !s.ponteDePe)
        if (corte === 0) break
        const chunk = trecho.subarray(0, corte)
        const res = await this.vpsS(
          s,
          'acrescentar',
          { arquivo: arq, esperado: estadoArq.offset, pedidoId: s.eloId },
          { entrada: chunk }
        )
        if (res.ok) {
          await this.gancho('depois-de-acrescentar', { chave: s.chave, arquivo: arq })
          estadoArq.offset = res.recebido
          this.salvar()
          continue
        }
        const r = resolverRecusa({
          recebidoNaVps: res.recebido,
          tamanhoInst: ir[arq].tam,
          offset: estadoArq.offset
        })
        if (r.tipo === 'realinhar') {
          this.log(
            `${s.chave}: .${arq} realinhado de ${estadoArq.offset} para ${r.offset} (o elo da VPS sabia mais)`
          )
          estadoArq.offset = r.offset
          this.salvar()
          continue
        }
        estadoArq.bloqueado = r.motivo
        this.bloquear(s, arq, `.${arq} bloqueado: ${r.motivo}`)
        this.log(`${s.chave}: .${arq} bloqueado: ${r.motivo}`)
        break
      }
    }
  }

  /** I3: a pasta da atividade (instância -> VPS) e o fechamento. */
  async sincronizarPastas(s, vr, ir, cartaoNovo) {
    const agora = this.agora()
    const nome = s.instancia
    const H = this.homeDe(nome)
    const tar = (slug, raiz, lista) =>
      lista
        ? {
            cmd: `tar -c -C "${H}/${raiz}" --null -T -`,
            entrada: Buffer.from(lista.map((r) => `${slug}/${r}`).join('\0'))
          }
        : {
            // A pasta inteira (o backlog do fechamento) também deixa de fora os registros de preview da instância (`ARQUIVOS_DA_INSTANCIA`):
            // `--anchored` vem antes do `--exclude` para valer só o nome na raiz da pasta.
            cmd: `tar -c -C "${H}/${raiz}" --anchored ${ARQUIVOS_DA_INSTANCIA.map((n) => `--exclude="${slug}/${n}"`).join(' ')} ${slug}`,
            entrada: null
          }
    const enviar = async (slug, raiz, modo, lista, remover) => {
      const t = tar(slug, raiz, lista)
      // O auxiliar viaja sozinho (não importa o nucleo.mjs): a lista dos arquivos que nascem na VPS chega pelos args.
      const args = {
        raiz,
        slug,
        modo,
        remover,
        preservar: ARQUIVOS_DA_VPS,
        ignorar: ARQUIVOS_DA_INSTANCIA
      }
      const r = await canalizar(
        () => this.instancia.spawnarNa(nome, t.cmd),
        () =>
          this.vps.spawnar(
            comandoDoAuxiliar('auxiliar-vps.mjs', 'receber', {
              ...args,
              ...(this.raizVps ? { base: this.raizVps } : {})
            })
          ),
        { entradaOrigem: t.entrada }
      )
      if (!r.ok)
        throw new Error(
          `envio de ${raiz}/${slug} falhou (instância ${r.origem.codigo}, vps ${r.destino.codigo})`
        )
    }
    for (const [slug, assinatura] of Object.entries(ir.pastas.atividades)) {
      if (!s.slugs.includes(slug)) s.slugs.push(slug)
      const p = (s.pastas[slug] ??= {
        assinatura: null,
        enviado: {},
        ultimaReconciliacaoMs: 0,
        nova: true
      })
      if (slug === s.slug) p.vista = true
      // Só a pasta da própria atividade é reconciliada com remoção. Uma pasta NOVA que a instância criou (uma sub-atividade
      // registrada) sobe uma vez e quando mudar, mas nunca é comparada com a VPS nem reenviada por faltar lá: alguém pode tê-la
      // cancelado de lá, e remover (ou ressuscitar) pasta de outra atividade não é decisão deste executor.
      const propria = s.slug ? slug === s.slug : !p.nova
      if (!propria) {
        if (assinatura === p.assinatura) continue
        try {
          const { lista } = await this.instOp(nome, 'listar', { raiz: 'atividades', slug })
          if (!Object.keys(lista).length) continue
          const diff = diffIncremental(lista, p.enviado)
          if (diff.enviar.length) {
            await enviar(slug, 'atividades', 'incremental', diff.enviar, [])
            this.log(`${s.chave}: pasta nova ${slug}: +${diff.enviar.length} arquivo(s)`)
          }
          p.enviado = lista
          p.assinatura = assinatura
        } catch (e) {
          this.logErro(s.chave, `${s.chave}: pasta nova ${slug}: ${e.message}`)
        }
        continue
      }
      const d = decidirPasta({
        assinaturaInst: assinatura,
        assinaturaEnviada: p.assinatura,
        agoraMs: agora,
        ultimaReconciliacaoMs: p.ultimaReconciliacaoMs,
        cartaoNovo
      })
      if (!d.incremental && !d.reconciliar) continue
      try {
        const { lista } = await this.instOp(nome, 'listar', { raiz: 'atividades', slug })
        if (!Object.keys(lista).length) continue // lista vazia nunca autoriza remoção: pode ser a pasta mudando de lugar (fechamento)
        if (d.reconciliar) {
          const { lista: naVps } = await this.vpsOp('listar', { raiz: 'atividades', slug })
          const diff = diffReconciliar(lista, naVps)
          if (diff.enviar.length || diff.remover.length) {
            await enviar(
              slug,
              'atividades',
              'incremental',
              diff.enviar.length ? diff.enviar : null,
              diff.remover
            )
            this.log(
              `${s.chave}: pasta ${slug} reconciliada (${d.motivo}): +${diff.enviar.length} -${diff.remover.length}`
            )
          }
          p.ultimaReconciliacaoMs = agora
        } else {
          const diff = diffIncremental(lista, p.enviado)
          if (diff.enviar.length) {
            await enviar(slug, 'atividades', 'incremental', diff.enviar, [])
            this.log(`${s.chave}: pasta ${slug}: +${diff.enviar.length} arquivo(s)`)
          }
        }
        p.enviado = lista
        p.assinatura = assinatura
      } catch (e) {
        this.logErro(s.chave, `${s.chave}: pasta ${slug}: ${e.message}`)
      }
    }
    for (const [slug, assinatura] of Object.entries(ir.pastas.backlog)) {
      if (s.backlogInicial.includes(slug)) continue
      if (!s.slugs.includes(slug)) s.slugs.push(slug) // o próximo ciclo da VPS passa a dizer se `atividades/<slug>` ainda existe lá
      const b = (s.backlog[slug] ??= { assinaturaEnviada: null, atividadeRemovida: false })
      const f = decidirFechamento({
        backlogNaInst: true,
        assinaturaBacklogInst: assinatura,
        assinaturaBacklogEnviada: b.assinaturaEnviada,
        atividadeNaVps: vr.atividades?.[slug] === true && !b.atividadeRemovida
      })
      for (const passo of f.passos) {
        try {
          if (passo === 'enviar-backlog') {
            await enviar(slug, 'backlog', 'substituir', null, [])
            b.assinaturaEnviada = assinatura
            this.log(`${s.chave}: backlog/${slug} enviado inteiro`)
          } else if (passo === 'remover-atividade-na-vps') {
            // SÓ DEPOIS do backlog confirmado: o passo anterior lança se falhar e este não roda.
            await this.vpsOp('remover-pasta', { raiz: 'atividades', slug })
            b.atividadeRemovida = true
            this.log(`${s.chave}: atividades/${slug} removida da VPS`)
          }
        } catch (e) {
          this.logErro(s.chave, `${s.chave}: fechamento de ${slug}: ${e.message}`)
          break
        }
      }
    }
  }

  /** I7: as branches novas da instância voltam para o clone da VPS (bundle -> fetch), sem tocar árvore de trabalho, HEAD nem a base. */
  async devolverCodigo(s, ir, soRel = null) {
    for (const [rel, r] of Object.entries(s.refs)) {
      if (soRel && rel !== soRel) continue
      const info = ir.repos[rel]
      if (!info) continue
      const refs = refsADevolver({ heads: info.heads, base: r.base, devolvido: r.devolvido })
      const tipo = `codigo:${rel}`
      if (!refs.length) {
        this.liberar(s, tipo)
        continue
      }
      try {
        const excluir = [...new Set(Object.values(r.inicial))]
        const b = await this.instOp(
          s.instancia,
          'bundle',
          { repo: rel, refs, excluir },
          { bruto: true, aceita: [0, 3] }
        )
        if (b.codigo === 3) {
          for (const ref of refs) r.devolvido[ref] = info.heads[ref]
          this.liberar(s, tipo)
          this.log(`${s.chave}: ${rel}: ${refs.join(', ')} sem objetos novos para levar`)
          continue
        }
        // `esperado`: o que este executor mesmo entregou antes (devolvido diferente do que a instância tinha ao nascer). Só essas
        // branches podem ser reescritas na VPS (a Arquiteta emenda o próprio commit); o resto continua só-avanço.
        const esperado = {}
        for (const ref of refs)
          if (r.devolvido[ref] && r.devolvido[ref] !== r.inicial[ref])
            esperado[ref] = r.devolvido[ref]
        const res = await this.vpsOp(
          'fetch-bundle',
          { repo: rel, refs, esperado },
          { entrada: b.saida }
        )
        const recusadas = []
        for (const ref of refs) {
          if (res[ref]?.ok) {
            r.devolvido[ref] = info.heads[ref]
            this.log(
              `${s.chave}: ${rel}: branch ${ref} ${res[ref].reescrita ? 'REESCRITA no clone da VPS (a Arquiteta emendou o commit entregue antes)' : 'levada para o clone da VPS'}`
            )
          } else {
            recusadas.push(`${ref}: ${res[ref]?.motivo ?? '?'}`)
            this.logErro(
              s.chave,
              `${s.chave}: ${rel}: branch ${ref} NÃO levada: ${res[ref]?.motivo ?? '?'}`
            )
          }
        }
        if (recusadas.length)
          this.bloquear(s, tipo, `código de ${rel} recusado: ${recusadas.join('; ')}`)
        else this.liberar(s, tipo)
      } catch (e) {
        this.bloquear(s, tipo, `devolução de código de ${rel} falhou: ${e.message}`)
        this.logErro(s.chave, `${s.chave}: devolução de código de ${rel}: ${e.message}`)
      }
    }
  }

  // --- o git remoto a pedido da instância ---------------------------------------------------------------------------
  /**
   * O espelho viu passar o cartão de merge (pergunta `gate-merge` da instância) e a resposta do Jean (da VPS). A PROVA de que ele
   * aprovou fica aqui, no estado do executor: um arquivo da instância (que a ponte e os agentes escrevem) não prova nada.
   * Só vale resposta com o `id` de um `gate-merge` visto, `aprovado: true` e sem `respondidoPor` (o dublê da rodada de teste, o
   * prazo e a conferência do chat gravam a marca e nunca são o ok dele).
   */
  notarGateDeMerge(s, id, de, b64) {
    if (!b64 || (id !== 'c:pergunta.json' && id !== 'c:resposta.json')) return
    let o
    try {
      o = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
    } catch {
      return
    }
    if (typeof o?.id !== 'string' || !o.id) return
    if (id === 'c:pergunta.json' && de === 'inst') {
      if (o.tipo === 'gate-merge') {
        // Um cartão de merge novo desfaz o ok de um cartão anterior: a decisão é por cartão.
        if (s.aprovMerge && s.aprovMerge.id !== o.id) s.aprovMerge = null
        this.guardarGate((s.gatesMerge ??= {}), o.id)
      } else if (o.tipo === 'gate-plano') {
        // O mesmo molde para o ok do PLANO (a publicação por plano com `autorizacao: 'plano'`): um gate novo, ainda sem resposta aprovada,
        // desfaz o ok do anterior, e só o gate mais recente pode ser aprovado (uma resposta antiga reapresentada não ressuscita o ok).
        if (s.aprovPlano && s.aprovPlano.id !== o.id) s.aprovPlano = null
        this.guardarGate((s.gatesPlano ??= {}), o.id)
        s.gatePlanoAtual = o.id
      }
    } else if (id === 'c:resposta.json' && de === 'vps') {
      if (o.aprovado !== true || o.respondidoPor != null) return
      if (s.gatesMerge?.[o.id] && s.aprovMerge?.id !== o.id) {
        s.aprovMerge = { id: o.id, emMs: this.agora() }
        this.log(
          `${s.chave}: o Jean aprovou o cartão de merge ${o.id}: o push na base vale por ${ACAO.APROVACAO_VALE_MS / 60_000} min`
        )
      } else if (s.gatesPlano?.[o.id] && s.gatePlanoAtual === o.id && s.aprovPlano?.id !== o.id) {
        s.aprovPlano = { id: o.id, emMs: this.agora() }
        this.log(`${s.chave}: o Jean aprovou o plano ${o.id}: vale enquanto esta sessão viver`)
      }
    }
  }
  /** Guarda o `id` de um cartão de ok visto e fica com os 20 mais recentes (o estado não cresce). */
  guardarGate(g, id) {
    g[id] ??= this.agora()
    for (const velho of Object.keys(g)
      .sort((x, y) => g[x] - g[y])
      .slice(0, -20))
      delete g[velho]
  }
  /**
   * O mesmo molde para o cartão da ESCRITA no ambiente do cliente: a pergunta que o espelho viu vir da instância (com `acao` e o comando
   * entre cercas no texto) e a resposta "Executar — ..." que viu vir da VPS ficam no estado da sessão (`cartoesDeEscrita`, só o
   * necessário, ver `notarCartaoDeEscrita`). O que a instância escreve na pasta dela nunca prova o ok do dono.
   */
  notarCartaoDeEscrita(s, id, de, b64) {
    if (!b64 || (id !== 'c:pergunta.json' && id !== 'c:resposta.json')) return
    let o
    try {
      o = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
    } catch {
      return
    }
    notarCartaoDeEscrita((s.cartoesDeEscrita ??= {}), { id, de, objeto: o, agoraMs: this.agora() })
  }
  /** O ok do cartão de merge está de pé (visto pelo executor, há menos de 30 min)? */
  aprovacaoDoMerge(s) {
    return aprovacaoVale(s.aprovMerge, this.agora())
  }
  /** Uma fila por repositório da VPS: duas sessões do mesmo projeto não fazem git remoto no mesmo clone ao mesmo tempo. */
  comRepoDaVps(rel, fn) {
    const fila = this.travasDeRepo.get(rel) ?? Promise.resolve()
    const p = fila.then(fn)
    const fim = p.catch(() => {})
    this.travasDeRepo.set(rel, fim)
    fim.then(() => {
      if (this.travasDeRepo.get(rel) === fim) this.travasDeRepo.delete(rel)
    })
    return p
  }
  /** Grava o resultado dentro da instância (atômico) e só então o pedido some de lá. */
  async gravarResultadoDeAcao(s, resultado) {
    // No stdin, como o canal de ambiente: a saída de git de até 64 KB não pode viajar na linha de comando (teto de 131 072 bytes por argumento).
    await this.instS(
      s,
      'acao-gravar',
      { canal: 'git' },
      { entrada: Buffer.from(JSON.stringify(resultado), 'utf8') }
    )
  }
  /**
   * O pedido de git que a ponte deixou na instância (`<chave>.acao.json`, vindo no retrato). Um pedido por vez. O mesmo `id` do último
   * já respondido não executa de novo (regrava o mesmo resultado); a resposta é guardada no estado ANTES de ir para a instância.
   */
  async servirAcao(s, ir) {
    if (!ir.acao) return
    const texto = ir.acao.texto ?? ''
    let pedido = null
    try {
      pedido = JSON.parse(texto)
    } catch {
      // ilegível (ou grande demais): sem `id` válido não há a quem responder
    }
    const v = validarPedidoDeAcao(pedido)
    if (!v.ok) {
      this.logErro(s.chave, `${s.chave}: pedido de git recusado: ${v.motivo}`)
      if (v.id) await this.gravarResultadoDeAcao(s, this.resultadoDeAcao(v.id, false, v.motivo))
      return
    }
    if (s.acao?.id === v.id) {
      await this.gravarResultadoDeAcao(s, s.acao.resultado)
      return
    }
    const r = await this.executarAcao(s, v, ir)
    const resultado = this.resultadoDeAcao(v.id, r.ok, r.saida)
    s.acao = { id: v.id, resultado }
    this.salvar()
    const f = interpretarGit(v.args)
    const alvo = f.ok ? (f.branch ?? f.base ?? f.ref ?? '-') : '-'
    this.log(
      `${s.chave}: git a pedido ${f.ok ? f.verbo : '?'} ${v.repositorio} ${f.ok && f.sha ? `${f.sha.slice(0, 8)}->` : ''}${alvo}${v.nota ? ` (${v.nota})` : ''}: ${r.ok ? 'ok' : motivoCurto(semCredencial(r.saida))}`
    )
    await this.gravarResultadoDeAcao(s, resultado)
  }
  resultadoDeAcao(id, ok, saida) {
    return { id, ok: !!ok, saida: aparar(saida), em: new Date(this.agora()).toISOString() }
  }
  // --- a leitura do ambiente do cliente a pedido da instância (segundo canal) ---------------------------------------------
  /**
   * O pedido de leitura que a ponte deixou (`<chave>.acao-amb.json`, vindo no retrato). É um canal À PARTE do git: arquivo de pedido e
   * de resultado próprios, o seu próprio último `id` atendido, e roda em SEGUNDO PLANO (a VPN pode levar minutos) com um só pedido em
   * curso por sessão: o espelho da sessão (cartões, diário) e o git a pedido não esperam por ele nem ele por eles.
   */
  servirAmbiente(s, ir, retratoEm = Date.now()) {
    if (!ir.acaoAmb) return
    const chave = chaveVpsDe(s)
    if (this.ambEmCurso.has(chave)) return
    this.ambEmCurso.add(chave)
    const p = this.atenderAmbiente(s, ir.acaoAmb, retratoEm)
      .catch((e) =>
        this.logErro(
          s.chave,
          `${s.chave}: ambiente a pedido: ${motivoCurto(semCredencial(e.message))}`
        )
      )
      .finally(() => {
        this.ambEmCurso.delete(chave)
        this.pendentes.delete(p)
      })
    this.pendentes.add(p)
  }
  /** A resposta do canal de ambiente: `{ id, ok: true, resultado, em }` quando a função rodou, `{ id, ok: false, saida: motivo, em }` senão. */
  respostaDeAmbiente(id, r) {
    const em = new Date(this.agora()).toISOString()
    return r.ok
      ? { id, ok: true, resultado: r.resultado, em }
      : { id, ok: false, saida: aparar(r.saida, 300), em }
  }
  /** Grava a resposta na instância (atômica; o resultado vai no stdin) e só então o pedido some de lá. */
  async entregarAmbiente(s, resposta) {
    await this.instS(
      s,
      'acao-gravar',
      { canal: 'amb' },
      { entrada: Buffer.from(JSON.stringify(resposta), 'utf8') }
    )
    if (s.ambiente?.id === resposta.id) {
      s.ambiente.entregue = true
      this.salvar()
    }
    const g = this.ambResultados.get(chaveVpsDe(s))
    if (g?.id === resposta.id) g.entregueEm = Date.now()
  }
  async atenderAmbiente(s, pa, retratoEm) {
    const chave = chaveVpsDe(s)
    let pedido = null
    if (!pa.grande) {
      try {
        pedido = JSON.parse(pa.texto ?? '')
      } catch {
        // ilegível: sem `id` válido não há a quem responder
      }
    }
    const id = pa.grande ? pa.id : pedido?.id
    // Idempotência por canal, como no git: o mesmo `id` não roda duas vezes, regrava o mesmo resultado. Exceção: um retrato tirado
    // ANTES de a entrega terminar ainda mostra o pedido (que a gravação apaga); regravar aí ressuscitaria um resultado que a ponte
    // talvez já tenha consumido. Sem o resultado guardado (o executor reiniciou), a resposta manda pedir de novo com outro `id`.
    if (typeof id === 'string' && s.ambiente?.id === id) {
      const guardado = this.ambResultados.get(chave)
      if (guardado?.id === id && guardado.entregueEm && retratoEm < guardado.entregueEm) return
      const resposta =
        guardado?.id === id
          ? guardado.resposta
          : this.respostaDeAmbiente(id, {
              ok: false,
              saida:
                'o executor reiniciou e não guarda mais o resultado deste id: peça de novo, com outro id'
            })
      await this.entregarAmbiente(s, resposta)
      return
    }
    const entrega = async (r, linha) => {
      const resposta = this.respostaDeAmbiente(id, r)
      s.ambiente = { id, ok: !!r.ok, entregue: false }
      this.ambResultados.set(chave, { id, resposta })
      this.salvar()
      this.log(`${s.chave}: ${linha}`)
      await this.entregarAmbiente(s, resposta)
    }
    const idOk = typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id)
    if (pa.grande) {
      if (!idOk)
        return this.logErro(
          s.chave,
          `${s.chave}: pedido de ambiente grande demais e sem id legível`
        )
      return entrega(
        { ok: false, saida: 'o pedido de ambiente passa de 64 KB' },
        'ambiente a pedido recusado: o pedido passa de 64 KB'
      )
    }
    const v = validarPedidoDeAmbiente(pedido, s.apelido, s.slug)
    if (!v.ok) {
      if (!idOk)
        return this.logErro(s.chave, `${s.chave}: pedido de ambiente recusado: ${v.motivo}`)
      return entrega({ ok: false, saida: v.motivo }, `ambiente a pedido recusado: ${v.motivo}`)
    }
    const ini = Date.now()
    const escrita = v.funcao === 'escrita'
    const comCartao = AMBIENTE.FUNCOES_COM_CARTAO.includes(v.funcao)
    const cartaoNoLog = comCartao ? (v.cartao ? ', com cartão' : ', sem cartão') : ''
    const nPassos = (tipo) => v.plano?.passos.filter((p) => p.tipo === tipo).length
    // O registro leva a função, a pasta, QUANTOS passos e o tamanho do texto: nunca os passos (podem ter texto digitado). O do envio, a
    // quantidade e o tamanho do que foi para a espera (`atenderEnvio` acrescenta): nunca origem, destino nem nome de arquivo. O dos
    // dados de teste leva a operação (criar ou limpar); o do legado, QUANTAS rotas: nunca a rota.
    const quem =
      v.funcao === 'plano'
        ? `plano ${v.ambiente} ${v.pasta} (${nPassos('comando')} comando(s), ${nPassos('enviar')} envio(s), autorização ${v.plano.autorizacao})`
        : v.funcao === 'tela'
          ? `tela ${v.pasta} (${v.passos} passo(s), texto de ${v.texto.length} caracteres)`
          : v.funcao === 'card'
            ? // só o número do card (e depois a contagem do que voltou): nunca título, comentário nem nome de anexo
              `card ${v.card}`
            : v.funcao === 'api'
              ? // só a função e o tamanho do texto: nunca url, corpo, cabeçalho, nome de token nem de arquivo (podem ter dado do cliente)
                `api (texto de ${v.texto.length} caracteres)`
              : v.funcao === 'envio'
              ? `envio ${v.ambiente} ${v.pasta} (${v.cartao ? 'com cartão' : 'sem cartão'})`
              : v.funcao === 'dados-de-teste'
                ? `dados-de-teste ${v.operacao} ${v.ambiente} ${v.pasta} (${v.cartao ? 'com cartão' : 'sem cartão'})`
                : v.funcao === 'ler-legado'
                  ? `ler-legado ${v.ambiente} ${v.pasta} (${v.rotas.length} rota(s))`
                  : `${v.funcao} ${v.ambiente} ${v.pasta} (texto de ${v.texto.length} caracteres${cartaoNoLog})`
    if (v.funcao === 'tela') return this.atenderTela(s, v, entrega, quem, ini)
    if (v.funcao === 'card') return this.atenderCard(s, v, entrega, quem, ini)
    if (v.funcao === 'api') return this.atenderApi(s, v, entrega, quem, ini)
    if (v.funcao === 'envio') return this.atenderEnvio(s, v, entrega, quem, ini)
    if (v.funcao === 'plano') return this.atenderPlano(s, v, entrega, quem, ini)
    // A escrita e os dados de teste COM cartão só rodam se o executor viu o ok do dono (ver `decidirEscrita`); o ok é de uso único e
    // fica marcado e salvo ANTES de mandar à VPS, para uma queda no meio não deixar rodar duas vezes. Sem cartão a VPS decide (prova
    // pela ficha dela).
    if (comCartao && v.cartao) {
      const c = await this.conferirOkDaEscrita(s, v)
      if (!c.ok)
        return entrega(
          { ok: false, saida: c.motivo },
          `ambiente a pedido ${quem}: recusado (${c.motivo})`
        )
    }
    let r
    try {
      const x =
        v.funcao === 'dados-de-teste'
          ? await this.vpsOp(
              'ambiente-dados',
              {
                apelido: s.apelido,
                pasta: v.pasta,
                ambiente: v.ambiente,
                modo: v.cartao ? 'cartao' : 'prova',
                operacao: v.operacao,
                ...(v.ambienteDoTexto ? { ambienteDoTexto: v.ambienteDoTexto } : {}),
                timeoutMs: v.timeoutMs
              },
              { timeoutMs: v.timeoutMs + 30_000 }
            )
          : v.funcao === 'ler-legado'
            ? await this.vpsOp(
                'ambiente-legado',
                {
                  apelido: s.apelido,
                  pasta: v.pasta,
                  ambiente: v.ambiente,
                  timeoutMs: v.timeoutMs
                },
                {
                  // As rotas vão no stdin (como o texto da leitura): a linha de comando do ssh já leva o código inteiro do auxiliar.
                  entrada: Buffer.from(JSON.stringify({ rotas: v.rotas }), 'utf8'),
                  timeoutMs: v.timeoutMs + 30_000
                }
              )
            : escrita
              ? await this.vpsOp(
                  'ambiente-escrever',
                  {
                    apelido: s.apelido,
                    pasta: v.pasta,
                    ambiente: v.ambiente,
                    modo: v.cartao ? 'cartao' : 'prova',
                    timeoutMs: v.timeoutMs
                  },
                  {
                    // O texto e as branches vão no stdin (nenhum dos dois pode pesar na linha de comando). As branches são as que ESTA sessão
                    // publicou, do estado do executor: nada que a instância escreve entra aqui. Só a prova sem cartão as usa.
                    entrada: Buffer.from(
                      JSON.stringify({
                        texto: v.texto,
                        ...(v.cartao ? {} : { branches: this.branchesPublicadas(s) })
                      }),
                      'utf8'
                    ),
                    timeoutMs: v.timeoutMs + 30_000
                  }
                )
              : await this.vpsOp(
                  'ambiente-ler',
                  {
                    apelido: s.apelido,
                    pasta: v.pasta,
                    funcao: v.funcao,
                    ambiente: v.ambiente,
                    timeoutMs: v.timeoutMs
                  },
                  { entrada: Buffer.from(v.texto, 'utf8'), timeoutMs: v.timeoutMs + 30_000 }
                )
      const resultado = x.ok === true ? resultadoDeAmbienteValido(x.resultado) : null
      if (resultado) r = { ok: true, resultado }
      else
        r = {
          ok: false,
          saida:
            x.ok === true
              ? 'a VPS devolveu um resultado fora da forma'
              : motivoCurto(semCredencial(x.saida))
        }
    } catch (e) {
      r = { ok: false, saida: `o executor não conseguiu: ${motivoCurto(semCredencial(e.message))}` }
    }
    // O registro leva a função, o ambiente, a pasta, o TAMANHO do texto e o desfecho: nunca a consulta nem a saída (que podem trazer dado do cliente).
    const estado = !r.ok ? `falhou (${r.saida})` : r.resultado.ok ? 'ok' : 'recusado pela guarda'
    await entrega(r, `ambiente a pedido ${quem}: ${estado} em ${Date.now() - ini} ms`)
  }

  /**
   * A prova de tela a pedido da instância: a VPS roda o `tela-pela-vps.mjs` (navegador, endereços da ficha e logins moram lá) e deixa a
   * pasta da prova numa área de espera só desta chamada; se a prova passou, o CONTEÚDO dela é copiado para `<casa>/<destino>` na
   * instância e SÓ DEPOIS a resposta é gravada (a ponte lê o `resultado.json` da pasta assim que a vê). A área de espera é apagada
   * ao fim, com a cópia boa ou ruim. Prova que não passou volta como resultado, sem pasta. Nunca lança: falha vira `ok: false`.
   */
  async atenderTela(s, v, entrega, quem, ini) {
    const chave = chaveVpsDe(s)
    let r
    let volta = null
    try {
      const x = await this.vpsOp(
        'tela-rodar',
        {
          apelido: s.apelido,
          slug: s.slug,
          pasta: v.pasta,
          chave,
          id: v.id,
          timeoutMs: v.timeoutMs
        },
        { entrada: Buffer.from(v.texto, 'utf8'), timeoutMs: v.timeoutMs + 30_000 }
      )
      const resultado = x.ok === true ? resultadoDeAmbienteValido(x.resultado) : null
      if (!resultado)
        r = {
          ok: false,
          saida:
            x.ok === true
              ? 'a VPS devolveu um resultado fora da forma'
              : motivoCurto(semCredencial(x.saida))
        }
      else if (!resultado.ok) r = { ok: true, resultado }
      else {
        volta = await this.trazerPastaDaTela(s, v, x)
        r = { ok: true, resultado }
      }
    } catch (e) {
      volta = null
      r = { ok: false, saida: `o executor não conseguiu: ${motivoCurto(semCredencial(e.message))}` }
    } finally {
      // Sempre: a área de espera tem o que a prova gravou (capturas, texto digitado) e não pode ficar na VPS.
      await this.vpsOp('tela-apagar-espera', { chave, id: v.id }).catch((e) =>
        this.logErro(
          s.chave,
          `${s.chave}: área de espera da prova de tela não foi apagada: ${e.message}`
        )
      )
    }
    // Só a quantidade e o tamanho do que voltou: nunca nome de arquivo, passo ou saída.
    const estado = !r.ok ? `falhou (${r.saida})` : r.resultado.ok ? 'ok' : 'recusado pela guarda'
    const mb = volta
      ? `, ${volta.arquivos} arquivo(s) e ${(volta.bytes / (1024 * 1024)).toFixed(1)} MB voltaram`
      : ''
    await entrega(r, `ambiente a pedido ${quem}: ${estado}${mb} em ${Date.now() - ini} ms`)
  }
  /**
   * Copia a lista que a VPS fez (`x.arquivos`, relativos à área de espera) para `<casa>/<destino>` da instância, pelo mesmo caminho do
   * histórico (tar da VPS para o tar da instância). A lista vem da VPS e é conferida de novo aqui (nada de `..`, de caminho absoluto
   * ou de NUL). Qualquer falha lança, depois de esvaziar o que a cópia pela metade deixou na pasta de destino.
   */
  async trazerPastaDaTela(s, v, x, area = 'tela') {
    const arquivos = x.arquivos
    if (
      !Array.isArray(arquivos) ||
      arquivos.length > 5000 ||
      arquivos.some(
        (a) =>
          typeof a !== 'string' ||
          !a ||
          a.length > 400 ||
          a.includes('\0') ||
          a.startsWith('/') ||
          a.split('/').some((p) => !p || p === '.' || p === '..')
      )
    )
      throw new Error(
        area === 'card'
          ? 'a VPS devolveu a lista de arquivos do card fora da forma'
          : area === 'api'
            ? 'a VPS devolveu a lista de arquivos da chamada de API fora da forma'
            : 'a VPS devolveu a lista de arquivos da prova fora da forma'
      )
    const bytes = Number.isFinite(x.bytes) ? x.bytes : 0
    if (!arquivos.length) return { arquivos: 0, bytes: 0 }
    const R = this.raizVpsSh
    const H = this.homeDe(s.instancia)
    const destino = `${H}/${v.destino}` // `v.destino` já foi conferido contra o slug da sessão (validarPedidoDeAmbiente)
    // A chamada de API deixa as provas em `provas/qa` da área de espera (a lista da VPS é relativa a ela).
    const espera = `${R}/.cache/mikoshi-executor/${area}/${chaveVpsDe(s)}/${v.id}${area === 'api' ? '/provas/qa' : ''}`
    // O card é uma pasta só dele: uma leitura anterior (o dono mandou "tentar de novo") não pode deixar anexo velho misturado com os novos.
    const preparo = area === 'card' ? `mkdir -p "${destino}" && find "${destino}" -mindepth 1 -delete` : `mkdir -p "${destino}"`
    const c = await canalizar(
      () => this.vps.spawnar(`tar -c -C "${espera}" --null -T -`),
      () =>
        this.instancia.spawnarNa(
          s.instancia,
          `${preparo} && tar -x --no-same-owner -C "${destino}"`
        ),
      { entradaOrigem: Buffer.from(arquivos.join('\0')) }
    )
    if (!c.ok) {
      // A `api` copia para `provas/qa`, onde já estão as provas das chamadas anteriores: a limpeza tira SÓ o que esta cópia trouxe (a lista que ela
      // levou) e as pastas `<n>` que ficaram vazias, nunca a pasta inteira.
      if (area === 'api') {
        const pastas = [...new Set(arquivos.map((a) => a.split('/').slice(0, -1).join('/')).filter(Boolean))]
        await executar(
          () =>
            this.instancia.spawnarNa(
              s.instancia,
              `cd "${destino}" && xargs -0 rm -f -- && for d in ${pastas.map((d) => aspas(d)).join(' ')}; do rmdir -- "$d" 2>/dev/null; done; true`
            ),
          { entrada: Buffer.from(arquivos.join('\0')), timeoutMs: 60_000 }
        )
      } else
        await executar(
          () => this.instancia.spawnarNa(s.instancia, `find "${destino}" -mindepth 1 -delete`),
          { timeoutMs: 60_000 }
        )
      throw new Error(
        `${area === 'card' ? 'a pasta do card não voltou' : area === 'api' ? 'as provas da chamada de API não voltaram' : 'a pasta da prova não voltou'} para a instância (vps ${c.origem.codigo}, instância ${c.destino.codigo})`
      )
    }
    return { arquivos: arquivos.length, bytes }
  }
  /**
   * A leitura do card do Azure a pedido da instância (no fim da atividade): a VPS roda o `card-pela-vps.mjs` (a web e o retrato moram lá) e
   * deixa o retrato e os anexos numa área de espera só desta chamada; se a CLI leu, o CONTEÚDO dela é copiado para `<casa>/atividades/<slug>/card`
   * e SÓ DEPOIS a resposta é gravada. A resposta leva em `resultado.saida` a linha de JSON que a CLI imprimiu (a instância a interpreta: leitura,
   * recusa da web ou falha). A área de espera é apagada ao fim, com a cópia boa ou ruim. Nunca lança: falha vira `ok: false`.
   */
  async atenderCard(s, v, entrega, quem, ini) {
    const chave = chaveVpsDe(s)
    let r
    let volta = null
    try {
      const x = await this.vpsOp(
        'card-ler',
        { apelido: s.apelido, slug: s.slug, chave, id: v.id, timeoutMs: v.timeoutMs },
        { entrada: Buffer.from(v.texto, 'utf8'), timeoutMs: v.timeoutMs + 30_000 }
      )
      const resultado = x.ok === true ? resultadoDeAmbienteValido(x.resultado) : null
      if (!resultado)
        r = {
          ok: false,
          saida:
            x.ok === true
              ? 'a VPS devolveu um resultado fora da forma'
              : motivoCurto(semCredencial(x.saida))
        }
      else if (!resultado.ok) r = { ok: true, resultado }
      else {
        volta = await this.trazerPastaDaTela(s, v, x, 'card')
        r = { ok: true, resultado }
      }
    } catch (e) {
      volta = null
      r = { ok: false, saida: `o executor não conseguiu: ${motivoCurto(semCredencial(e.message))}` }
    } finally {
      // Sempre: a área de espera tem o retrato e os anexos do card (texto de terceiros) e não pode ficar na VPS.
      await this.vpsOp('card-apagar-espera', { chave, id: v.id }).catch((e) =>
        this.logErro(
          s.chave,
          `${s.chave}: área de espera da leitura do card não foi apagada: ${e.message}`
        )
      )
    }
    // Só o número do card e a quantidade/tamanho do que voltou: nunca título, comentário nem nome de arquivo.
    const estado = !r.ok ? `falhou (${r.saida})` : r.resultado.ok ? 'ok' : 'recusado pela guarda'
    const mb = volta
      ? `, ${volta.arquivos} arquivo(s) e ${(volta.bytes / (1024 * 1024)).toFixed(1)} MB voltaram`
      : ''
    await entrega(r, `ambiente a pedido ${quem}: ${estado}${mb} em ${Date.now() - ini} ms`)
  }
  /**
   * O `chamar_api` a pedido da instância (22/12/2026): a VPS roda o `api-pela-vps.mjs` (VPN, ficha, `segredos.env` e porta-tokens moram lá) com o
   * texto no stdin e as provas numa área de espera só desta chamada; se a chamada RODOU, o CONTEÚDO de `<espera>/provas/qa/` é copiado para
   * `<casa>/atividades/<slug>/provas/qa` SEM esvaziá-lo (as provas das chamadas anteriores ficam) e SÓ DEPOIS a resposta é gravada. `resultado.saida` é a
   * linha de JSON da CLI (a instância a interpreta). A área de espera é apagada ao fim, com a cópia boa ou ruim. Nunca lança: falha vira `ok: false`.
   */
  async atenderApi(s, v, entrega, quem, ini) {
    const chave = chaveVpsDe(s)
    let r
    let volta = null
    try {
      const x = await this.vpsOp(
        'api-chamar',
        { apelido: s.apelido, slug: s.slug, pasta: v.pasta, chave, id: v.id, timeoutMs: v.timeoutMs },
        { entrada: Buffer.from(v.texto, 'utf8'), timeoutMs: v.timeoutMs + 30_000 }
      )
      const resultado = x.ok === true ? resultadoDeAmbienteValido(x.resultado) : null
      if (!resultado)
        r = {
          ok: false,
          saida:
            x.ok === true
              ? 'a VPS devolveu um resultado fora da forma'
              : motivoCurto(semCredencial(x.saida))
        }
      else if (!resultado.ok) r = { ok: true, resultado }
      else {
        volta = await this.trazerPastaDaTela(s, v, x, 'api')
        r = { ok: true, resultado }
      }
    } catch (e) {
      volta = null
      r = { ok: false, saida: `o executor não conseguiu: ${motivoCurto(semCredencial(e.message))}` }
    } finally {
      // Sempre: a área de espera tem as provas da chamada (corpo da API do cliente) e não pode ficar na VPS.
      await this.vpsOp('api-apagar-espera', { chave, id: v.id }).catch((e) =>
        this.logErro(
          s.chave,
          `${s.chave}: área de espera da chamada de API não foi apagada: ${e.message}`
        )
      )
    }
    // Só o estado e a quantidade/tamanho do que voltou: nunca url, corpo, nome de token nem de arquivo.
    const estado = !r.ok ? `falhou (${r.saida})` : r.resultado.ok ? 'ok' : 'recusado pela guarda'
    const kb = volta ? `, ${volta.arquivos} arquivo(s) e ${Math.ceil(volta.bytes / 1024)} KB voltaram` : ''
    await entrega(r, `ambiente a pedido ${quem}: ${estado}${kb} em ${Date.now() - ini} ms`)
  }
  /**
   * No fim da atividade (fechada ou cancelada: as duas passam pela destruição da instância): as sessões de login da prova de tela
   * moram na VPS e as áreas de espera também; tudo daquela atividade sai. Uma vez só por sessão e NUNCA impede o fechamento: falha
   * vira linha de registro. Ponte da VPS sem o `tela-pela-vps.mjs` é o caso comum de uma ponte antiga: registro discreto.
   */
  async fecharTela(s) {
    if (s.telaFechada) return
    s.telaFechada = true
    try {
      const r = await this.vpsOp(
        'tela-fechar',
        { apelido: s.apelido, ...(s.slug ? { slug: s.slug } : {}), chave: chaveVpsDe(s) },
        { timeoutMs: 90_000 }
      )
      // O porta-tokens do `chamar_api` (só na VPS): registro discreto quando a ponte de lá ainda não tem o script, e aviso quando a limpeza falhou.
      if (r.api === 'falhou')
        this.logErro(s.chave, `${s.chave}: o porta-tokens do chamar_api não foi apagado na VPS`)
      else if (r.api === 'rodou') this.log(`${s.chave}: porta-tokens do chamar_api apagado`)
      if (r.ok !== true) throw new Error(String(r.motivo ?? 'falhou').slice(0, 200))
      if (r.script === 'ausente')
        this.log(`${s.chave}: tela-pela-vps.mjs ausente na VPS; nada a limpar da prova de tela`)
      else if (r.script === 'rodou')
        this.log(`${s.chave}: sessões de login da prova de tela apagadas`)
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: limpeza da prova de tela: ${motivoCurto(semCredencial(e.message))}`
      )
    }
  }

  /**
   * O ENVIO de uma pasta da instância para o servidor do cliente. A pasta `origem` (da instância) é copiada para uma área de espera só
   * desta chamada na VPS e é a VPS que a envia (`ambiente.mjs envio`): a instância não tem VPN nem credencial. Com cartão, o ok do dono
   * é conferido aqui e a impressão digital que o dono LEU no cartão vai à VPS (`MIKOSHI_DIGEST_ESPERADO`), que recalcula a da pasta de
   * espera e recusa se diferir: o que chegou ao servidor é o que o dono aprovou. Sem cartão, a VPS decide pela ficha dela
   * (`envio-de-prova`). A área de espera é apagada SEMPRE ao fim. Nunca lança: falha vira `ok: false`.
   */
  async atenderEnvio(s, v, entrega, quem, ini) {
    const chave = chaveVpsDe(s)
    let r
    let espera = null
    let recusa = null
    let comEspera = false
    try {
      if (v.cartao) {
        // Confere (sem consumir) antes de copiar: pedido sem ok do dono não custa a cópia de até 200 MB.
        const c = await this.conferirOkDaEscrita(s, v, { consumir: false })
        if (!c.ok) recusa = c.motivo
      }
      if (recusa === null) {
        comEspera = true
        espera = await this.levarOrigemParaEspera(s, v)
        let digest = null
        if (v.cartao) {
          // O ok é consumido e salvo AGORA, depois da cópia e antes de mandar à VPS (uma queda no meio não deixa enviar duas vezes).
          const c = await this.conferirOkDaEscrita(s, v)
          if (!c.ok) recusa = c.motivo
          else digest = c.digest
        }
        if (recusa === null) {
          const x = await this.vpsOp(
            'ambiente-envio',
            {
              apelido: s.apelido,
              pasta: v.pasta,
              ambiente: v.ambiente,
              chave,
              id: v.id,
              destino: v.destino,
              modo: v.cartao ? 'cartao' : 'prova',
              ...(digest ? { digest } : {}),
              timeoutMs: v.timeoutMs
            },
            { timeoutMs: v.timeoutMs + 30_000 }
          )
          const resultado = x.ok === true ? resultadoDeAmbienteValido(x.resultado) : null
          if (resultado) {
            r = { ok: true, resultado }
            // Quanto foi para a espera, na conta da VPS (a que vale); sem ela, a da instância.
            if (Number.isFinite(x.arquivos) && Number.isFinite(x.bytes))
              espera = { arquivos: x.arquivos, bytes: x.bytes }
          } else
            r = {
              ok: false,
              saida:
                x.ok === true
                  ? 'a VPS devolveu um resultado fora da forma'
                  : motivoCurto(semCredencial(x.saida))
            }
        }
      }
    } catch (e) {
      r = { ok: false, saida: `o executor não conseguiu: ${motivoCurto(semCredencial(e.message))}` }
    } finally {
      // Sempre: a área de espera tem a cópia da pasta (pode ter dado do cliente) e não pode ficar na VPS.
      if (comEspera)
        await this.vpsOp('envio-apagar-espera', { chave, id: v.id }).catch((e) =>
          this.logErro(s.chave, `${s.chave}: área de espera do envio não foi apagada: ${e.message}`)
        )
    }
    if (recusa !== null)
      return entrega(
        { ok: false, saida: recusa },
        `ambiente a pedido ${quem}: recusado (${recusa})`
      )
    // Só a quantidade e o tamanho do que foi para a espera: nunca nome de arquivo, origem, destino nem saída.
    const estado = !r.ok ? `falhou (${r.saida})` : r.resultado.ok ? 'ok' : 'recusado pela guarda'
    const mb = espera
      ? `, ${espera.arquivos} arquivo(s) e ${(espera.bytes / (1024 * 1024)).toFixed(1)} MB na espera`
      : ''
    await entrega(r, `ambiente a pedido ${quem}: ${estado}${mb} em ${Date.now() - ini} ms`)
  }
  /**
   * A PUBLICAÇÃO POR PLANO: uma lista de passos (enviar pasta, rodar comando) no servidor do cliente, a pedido da atividade. É a ação mais
   * forte deste canal, e a instância não é confiável, então a autorização é conferida AQUI, por uma das três provas (`motivoDaAutorizacao`):
   * o cartão do dono com ESTE plano, o ok do plano (gate-plano) visto pelo espelho ou o merge aprovado e já empurrado para a base. Sem ela
   * nada vai à VPS. A ordem é a do envio: confere sem consumir, lista TODAS as origens (o teto do total vale antes de copiar qualquer byte),
   * copia cada uma para a sua pasta de espera numerada (`<id>/1`, `<id>/2`...), confere e consome DE NOVO e só então manda rodar. A área de
   * espera é apagada SEMPRE ao fim. Nunca lança: falha vira `ok: false`.
   */
  async atenderPlano(s, v, entrega, quem, ini) {
    const chave = chaveVpsDe(s)
    const P = v.plano
    let r
    let espera = null
    let recusa = null
    let comEspera = false
    try {
      recusa = await this.motivoDaAutorizacao(s, v, { consumir: false })
      if (recusa === null) {
        const enviar = P.passos.filter((p) => p.tipo === 'enviar')
        const listas = []
        let total = 0
        for (const p of enviar) {
          const l = await this.listarOrigemDeEnvio(s, p.origem)
          listas.push(l)
          total += l.bytes
        }
        if (total > AMBIENTE.PLANO_TOTAL_MAXIMO)
          throw new Error(
            `o plano leva mais de ${AMBIENTE.PLANO_TOTAL_MAXIMO / (1024 * 1024)} MB no total: nada foi copiado`
          )
        if (enviar.length) {
          comEspera = true
          await this.vpsOp('plano-espera', { chave, id: v.id, quantas: enviar.length })
          const area = `${this.raizVpsSh}/.cache/mikoshi-executor/envio/${chave}/${v.id}`
          for (const [i, p] of enviar.entries())
            await this.copiarOrigemParaEspera(s, p.origem, listas[i].arquivos, `${area}/${i + 1}`)
          espera = { arquivos: listas.reduce((a, l) => a + l.arquivos.length, 0), bytes: total }
        }
        // O ok é consumido e salvo AGORA, depois da cópia e antes de mandar à VPS (uma queda no meio não deixa publicar duas vezes). Os
        // dois outros ok também se conferem de novo: um gate-plano novo pode ter surgido durante a cópia.
        recusa = await this.motivoDaAutorizacao(s, v, { consumir: true })
        if (recusa === null) {
          // Os 30 min do plano são contados desde o pedido, e a espera da ponte (30 min + 60 s) também: o que a cópia das pastas já gastou sai
          // do tempo que a VPS tem para rodar, senão um plano grande passaria da espera e a ponte desistiria com o servidor ainda sendo trocado.
          const restanteMs = Math.max(ACAO.TIMEOUT_MIN_MS, v.timeoutMs - (Date.now() - ini))
          const x = await this.vpsOp(
            'ambiente-plano',
            {
              apelido: s.apelido,
              pasta: v.pasta,
              ambiente: v.ambiente,
              chave,
              id: v.id,
              modo: P.autorizacao,
              timeoutMs: restanteMs
            },
            {
              // Passos, conferência, opções e digests vão no stdin: o plano tem até 60 000 caracteres e a linha de comando já leva o código.
              entrada: Buffer.from(
                JSON.stringify({
                  passos: P.passos,
                  conferir: P.conferir,
                  opcoes: P.opcoes,
                  digests: P.digests
                }),
                'utf8'
              ),
              timeoutMs: restanteMs + 30_000
            }
          )
          const resultado = x.ok === true ? resultadoDeAmbienteValido(x.resultado) : null
          if (resultado) {
            r = { ok: true, resultado }
            // Quanto foi para a espera, na conta da VPS (a que vale); sem ela, a da instância.
            if (Number.isFinite(x.arquivos) && Number.isFinite(x.bytes))
              espera = { arquivos: x.arquivos, bytes: x.bytes }
          } else
            r = {
              ok: false,
              saida:
                x.ok === true
                  ? 'a VPS devolveu um resultado fora da forma'
                  : motivoCurto(semCredencial(x.saida))
            }
        }
      }
    } catch (e) {
      r = { ok: false, saida: `o executor não conseguiu: ${motivoCurto(semCredencial(e.message))}` }
    } finally {
      // Sempre: as pastas de espera têm cópias do que vai ao cliente (podem ter dado dele) e não podem ficar na VPS.
      if (comEspera)
        await this.vpsOp('envio-apagar-espera', { chave, id: v.id }).catch((e) =>
          this.logErro(s.chave, `${s.chave}: área de espera do plano não foi apagada: ${e.message}`)
        )
    }
    if (recusa !== null)
      return entrega(
        { ok: false, saida: recusa },
        `ambiente a pedido ${quem}: recusado (${recusa})`
      )
    // Só a quantidade e o tamanho do que foi para a espera: nunca comando, origem, destino, conferência nem saída.
    const estado = !r.ok ? `falhou (${r.saida})` : r.resultado.ok ? 'ok' : 'recusado pela guarda'
    const mb = espera
      ? `, ${espera.arquivos} arquivo(s) e ${(espera.bytes / (1024 * 1024)).toFixed(1)} MB na espera`
      : ''
    await entrega(r, `ambiente a pedido ${quem}: ${estado}${mb} em ${Date.now() - ini} ms`)
  }
  /**
   * Por que este plano NÃO pode rodar (frase fixa), ou `null` se a autorização que ele diz ter está de pé. `cartao`: o ok do dono para
   * este plano (`decidirEscrita`, que espera até 20 s o espelho ver o cartão); `plano`: o ok do plano visto nesta sessão; `merge`: o ok do
   * merge ainda dentro dos 30 min E um push na base que deu certo. As frases nunca repetem comando, origem nem destino.
   */
  async motivoDaAutorizacao(s, v, { consumir }) {
    const aut = v.plano.autorizacao
    if (aut === 'cartao') {
      const c = await this.conferirOkDaEscrita(s, v, { consumir })
      return c.ok ? null : c.motivo
    }
    if (aut === 'plano')
      return Number.isFinite(s.aprovPlano?.emMs)
        ? null
        : 'o executor não viu o ok do plano (cartão gate-plano aprovado pelo dono): sem ele não há publicação'
    if (!this.aprovacaoDoMerge(s))
      return 'o merge precisa do ok do Jean no cartão de merge (visto pelo executor, há menos de 30 min) antes de publicar'
    if (!(s.pushNaBase?.n > 0))
      return 'o merge ainda não foi empurrado para a base nesta sessão: publicar só depois dele'
    return null
  }
  /**
   * Copia a pasta `origem` da instância para a área de espera do envio na VPS (`<casa>/.cache/mikoshi-executor/envio/<chave>/<id>`,
   * modo 700), pelo mesmo caminho do histórico (tar da instância para o tar da VPS). Só arquivo comum entra (link não vai e não é
   * seguido) e NENHUM nome é filtrado aqui: a impressão digital tem de bater com a que o dono aprovou, e quem recusa nome de segredo
   * é a guarda da VPS (recusa o envio inteiro). A lista vem da instância (não confiável) e é conferida de novo aqui; os tetos
   * (200 MB e 5000 arquivos) valem antes de qualquer byte sair. Devolve `{ arquivos, bytes }`; qualquer falha lança.
   */
  async levarOrigemParaEspera(s, v) {
    const l = await this.listarOrigemDeEnvio(s, v.origem)
    const espera = `${this.raizVpsSh}/.cache/mikoshi-executor/envio/${chaveVpsDe(s)}/${v.id}`
    // A VPS prepara a área (apaga o resto de uma chamada com o mesmo id, cria em 700) e só então a cópia começa.
    await this.vpsOp('envio-espera', { chave: chaveVpsDe(s), id: v.id })
    await this.copiarOrigemParaEspera(s, v.origem, l.arquivos, espera)
    return { arquivos: l.arquivos.length, bytes: l.bytes }
  }
  /**
   * Pergunta à instância o que há na `origem` e confere a resposta (a lista vem de quem não é confiável): forma, tetos de 200 MB e 5000
   * arquivos, pasta não vazia. Nada é copiado aqui: o plano lista TODAS as origens antes de copiar a primeira, para o teto do total valer
   * antes de qualquer byte sair. Devolve `{ arquivos: [relativos], bytes }`; qualquer falha lança.
   */
  async listarOrigemDeEnvio(s, origem) {
    const l = await this.instOp(s.instancia, 'listar-envio', {
      origem,
      apelido: s.apelido,
      slug: s.slug ?? null
    })
    if (l.ok !== true)
      throw new Error(String(l.motivo ?? 'a origem não pôde ser lida').slice(0, 200))
    const arquivos = l.arquivos
    if (
      !Array.isArray(arquivos) ||
      arquivos.length > AMBIENTE.ENVIO_ARQUIVOS_MAXIMO ||
      arquivos.some(
        (a) =>
          typeof a !== 'string' ||
          !a ||
          a.length > 400 ||
          a.includes('\0') ||
          a.startsWith('/') ||
          a.split('/').some((p) => !p || p === '.' || p === '..')
      )
    )
      throw new Error('a instância devolveu a lista de arquivos do envio fora da forma')
    const bytes = Number.isFinite(l.bytes) ? l.bytes : 0
    if (bytes > AMBIENTE.ENVIO_TOTAL_MAXIMO)
      throw new Error(
        `a pasta passa de ${AMBIENTE.ENVIO_TOTAL_MAXIMO / (1024 * 1024)} MB: nada foi copiado`
      )
    if (!arquivos.length)
      throw new Error('a pasta de origem está vazia (ou só tem links): nada a enviar')
    return { arquivos, bytes }
  }
  /** O tar da instância (a `origem`, só a lista conferida) para o tar da VPS na pasta `espera` já preparada. Falha lança. */
  async copiarOrigemParaEspera(s, origem, arquivos, espera) {
    const H = this.homeDe(s.instancia)
    const c = await canalizar(
      () =>
        this.instancia.spawnarNa(s.instancia, `tar -c -C ${aspas(`${H}/${origem}`)} --null -T -`),
      () => this.vps.spawnar(`tar -x --no-same-owner -C "${espera}"`),
      { entradaOrigem: Buffer.from(arquivos.join('\0')) }
    )
    if (!c.ok)
      throw new Error(
        `a pasta não chegou à área de espera (instância ${c.origem.codigo}, vps ${c.destino.codigo})`
      )
  }

  /** Os nomes das branches que ESTA sessão publicou, de todos os repositórios (sem repetição, em ordem). */
  branchesPublicadas(s) {
    return [...new Set(Object.values(s.publicadas ?? {}).flatMap((m) => Object.keys(m)))].sort()
  }
  /**
   * O ok do dono para uma escrita, um envio ou dados de teste com cartão, conferido contra o que o ESPELHO viu (`decidirEscrita`). Se o
   * pedido chegou antes de o executor ver a pergunta ou a resposta (o ok chega pelo espelho, uns segundos depois), espera até
   * `ESPERA_DO_OK_MS` olhando o estado que o espelho alimenta; qualquer outra recusa é imediata. Aprovado: marca `consumido` e SALVA
   * antes de devolver. Com `consumir: false` só confere (o envio confere ANTES de copiar a pasta, para um pedido forjado não custar
   * a cópia, e consome depois dela, para uma cópia que falha não queimar o ok do dono).
   */
  async conferirOkDaEscrita(s, v, { consumir = true } = {}) {
    const ini = this.agora()
    for (;;) {
      const d = decidirEscrita({
        registro: s.cartoesDeEscrita,
        cartao: v.cartao,
        pedido: v,
        agoraMs: this.agora()
      })
      if (d.ok) {
        if (consumir) {
          s.cartoesDeEscrita[v.cartao].consumido = true
          this.salvar()
        }
        return d
      }
      if (!d.aguardar || this.parando || this.agora() - ini >= ESCRITA.ESPERA_DO_OK_MS) return d
      await this.dormir(500)
    }
  }

  /** Valida o pedido contra a sessão e o executa. Nunca lança: qualquer falha vira `{ ok: false, saida }`. */
  async executarAcao(s, p, ir) {
    const recusa = (saida) => ({ ok: false, saida })
    if (!s.repositorios)
      return recusa('esta atividade nasceu antes do git a pedido: sem repositórios resolvidos')
    const R = s.repositorios.find((x) => x.rel === p.repositorio)
    if (!R || !s.refs[R.rel]) return recusa('o repositório não é um dos desta atividade')
    const f = interpretarGit(p.args)
    if (!f.ok) return recusa(f.motivo)
    if (R.somenteLeitura && f.verbo.startsWith('push'))
      return recusa(`${R.rel} é somente leitura nesta atividade: não recebe push`)
    try {
      return await this.comRepoDaVps(R.rel, () => this.gitDaAcao(s, R, p, f, ir))
    } catch (e) {
      return recusa(`o executor não conseguiu: ${motivoCurto(semCredencial(e.message))}`)
    }
  }
  /** `git` remoto no clone da VPS (forma já validada aqui e validada de novo lá). */
  remoto(s, rel, args, timeoutMs) {
    return this.vpsOp(
      'git-remoto',
      { repo: rel, apelido: s.apelido, args, timeoutMs },
      { timeoutMs: timeoutMs + 30_000 }
    )
  }
  /** Deixa `refs/remotes/origin/*` da instância iguais às do clone da VPS nas refs que mudaram (bundle do que falta, aplicado com `+`). */
  async levarRemotasParaInstancia(s, rel) {
    const v = await this.vpsOp('git-refs', { repo: rel, apelido: s.apelido })
    const i = await this.instS(s, 'git-refs', { repo: rel })
    const mudou = Object.keys(v.remotas ?? {}).filter(
      (n) => n !== 'HEAD' && v.remotas[n] !== i.remotas?.[n]
    )
    if (!mudou.length) return { ok: true }
    const refs = mudou.map((n) => `refs/remotes/origin/${n}`)
    // O que a instância já tem (as pontas dela) vai no stdin: o bundle leva só o que falta.
    const conhecidos = [
      ...new Set([...Object.values(i.heads ?? {}), ...Object.values(i.remotas ?? {})])
    ]
    const b = await this.vpsOp(
      'bundle-refs',
      { repo: rel, apelido: s.apelido, refs },
      { entrada: Buffer.from(conhecidos.join('\n')), aceita: [0, 3], comCodigo: true }
    )
    // `git bundle` deixa FORA do pacote, sem erro (só um aviso no stderr), a ref cuja ponta a instância já alcança (ex.: a base que
    // avançou para um commit que ela tinha por outra ref) e sai com 0 pelas demais; pedir essa ref ao `aplicar-bundle` fazia o fetch
    // morrer com "couldn't find remote ref" e NENHUMA ref chegava. As que ficaram fora só precisam mudar de ponta.
    const noPacote = b.codigo === 3 ? new Set() : refsDoBundle(b.saida)
    const dentro = noPacote ? refs.filter((r) => noPacote.has(r)) : refs
    const fora = noPacote ? refs.filter((r) => !noPacote.has(r)) : []
    if (b.codigo !== 3 && fora.length)
      this.log(
        `${s.chave}: ${rel}: ${fora.length} ref(s) remota(s) já estavam na instância por outra ref: só a ponta mudou`
      )
    if (dentro.length) {
      const ap = await this.instS(
        s,
        'aplicar-bundle',
        { repo: rel, mapa: dentro.map((r) => ({ de: r, para: r })) },
        { entrada: b.saida }
      )
      if (!ap.ok)
        return { ok: false, nota: `a instância não recebeu as refs: ${motivoCurto(ap.erro)}` }
    }
    if (!fora.length) return { ok: true }
    // Os commits delas já estão na instância (por isso o git as tirou do pacote, ou o pacote veio vazio): só as pontas mudam de lugar.
    const novas = Object.fromEntries(
      fora.map((r) => [r, v.remotas[r.slice('refs/remotes/origin/'.length)]])
    )
    const d = await this.instS(s, 'definir-refs', { repo: rel, refs: novas })
    return d.ok
      ? { ok: true }
      : { ok: false, nota: `a instância não recebeu as refs: ${d.erros.join('; ')}` }
  }
  /**
   * Põe na instância um commit que só o clone da VPS tem (não está em `refs/remotes/origin`, que é o que `levarRemotasParaInstancia`
   * leva): o bundle sai por uma ref temporária de ação, que quem chama apaga nos dois lados quando termina.
   */
  async levarCommitDaVpsParaInstancia(s, rel, sha, temp) {
    await this.vpsOp('definir-refs', { repo: rel, apelido: s.apelido, refs: { [temp]: sha } })
    const i = await this.instS(s, 'git-refs', { repo: rel })
    const conhecidos = [
      ...new Set([...Object.values(i.heads ?? {}), ...Object.values(i.remotas ?? {})])
    ]
    const b = await this.vpsOp(
      'bundle-refs',
      { repo: rel, apelido: s.apelido, refs: [temp] },
      { entrada: Buffer.from(conhecidos.join('\n')), aceita: [0, 3], comCodigo: true }
    )
    // Código 3: o bundle ficaria vazio porque a instância já tem tudo; não há o que aplicar.
    if (b.codigo === 3) return { ok: true }
    const ap = await this.instS(
      s,
      'aplicar-bundle',
      { repo: rel, mapa: [{ de: temp, para: temp }] },
      { entrada: b.saida }
    )
    return ap.ok ? { ok: true } : { ok: false, nota: motivoCurto(ap.erro) }
  }
  /**
   * Antes de publicar uma branch, confere se alguém commitou nela FORA da instância (as pontas de fora: `refs/remotes/origin/<branch>`
   * do clone da VPS, depois de um `fetch` só dela, e a `refs/heads/<branch>` do clone). Devolve `{}` quando não há nada de fora a
   * levar (igual, atrás, ou só o que esta própria atividade já entregou/publicou antes: o caminho de sempre) ou `{ recusa }` com o
   * texto para a Arquiteta: avanço rápido (a instância já foi atualizada; nada publicado), divergência ou impedimento do avanço.
   * Sem conseguir conferir o remoto (rede, credencial), recusa em vez de publicar no escuro, como o `ls-remote` de antes.
   */
  async conferirPontaDeFora(s, R, branch, sha, { ausenteNoRemoto = false, p } = {}) {
    const rel = R.rel
    const r = s.refs[rel]
    if (!ausenteNoRemoto) {
      const f = await this.remoto(
        s,
        rel,
        ['fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`],
        p.timeoutMs
      )
      // Branch que o remoto não tem (nunca publicada, ou apagada) não é falha: só não há ponta de fora no remoto.
      if (!f.ok && !/couldn't find remote ref/i.test(String(f.saida)))
        return {
          recusa: `não deu para conferir no remoto se ${branch} recebeu commit de fora da instância (${motivoCurto(f.saida)}): nada foi publicado`
        }
    }
    const v = await this.vpsOp('git-refs', { repo: rel, apelido: s.apelido })
    // O que esta atividade mesma já entregou, publicou ou herdou ao nascer não é "de fora": segue o caminho de sempre.
    const proprios = new Set(
      [
        s.publicadas?.[rel]?.[branch],
        r.devolvido?.[branch],
        r.inicial?.[branch],
        r.remotasIniciais?.[branch]
      ].filter(Boolean)
    )
    const candidatas = {}
    const remoto = v.remotas?.[branch]
    const daVps = v.heads?.[branch]
    if (remoto) candidatas.remoto = remoto
    // O clone da VPS no mesmo commit do remoto é a mesma ponta: uma só entra na conta.
    if (daVps && daVps !== remoto) candidatas.vps = daVps
    for (const [n, x] of Object.entries(candidatas))
      if (x === sha || proprios.has(x)) delete candidatas[n]
    if (!Object.keys(candidatas).length) return {}

    const temp = `refs/mikoshi/acao/ponta-${sha.slice(0, 12)}`
    let comTemp = false
    try {
      if (candidatas.remoto) {
        const sync = await this.levarRemotasParaInstancia(s, rel)
        if (!sync.ok) return { recusa: `${sync.nota}: nada foi publicado` }
      }
      const comparar = () =>
        this.instS(s, 'comparar-commits', { repo: rel, sha, pontas: candidatas })
      let c = await comparar()
      if (candidatas.vps && !c.vps?.existe) {
        comTemp = true
        const lv = await this.levarCommitDaVpsParaInstancia(s, rel, candidatas.vps, temp)
        if (!lv.ok)
          return {
            recusa: `o commit ${candidatas.vps.slice(0, 8)} do clone da VPS não chegou à instância (${lv.nota}): nada foi publicado`
          }
        c = await comparar()
      }
      for (const n of Object.keys(candidatas))
        if (!c[n]?.existe)
          return {
            recusa: `o commit ${candidatas[n].slice(0, 8)} (${n === 'remoto' ? 'do remoto' : 'do clone da VPS'}) não chegou à instância: nada foi publicado`
          }
      const pontas = Object.fromEntries(
        Object.entries(candidatas).map(([n, x]) => [n, { sha: x, relacao: c[n].relacao }])
      )
      const d = decidirPontaDeFora({ pontas, entre: c.entre ?? null })
      if (d.decisao === 'divergiu') {
        this.log(`${s.chave}: ${rel}: ${branch} divergiu do que foi feito fora da instância`)
        return {
          recusa: recusaPorDivergencia({
            branch,
            sha,
            pontas: d.divergentes.map((n) => ({
              nome: n,
              sha: candidatas[n],
              commits: c[n].commits ?? [],
              total: c[n].total
            }))
          })
        }
      }
      if (d.decisao !== 'frente') return {}
      const av = await this.instS(s, 'avancar-branch', { repo: rel, branch, para: d.para })
      if (!av.ok) return { recusa: `${av.erro}: nada foi publicado e a instância não mudou` }
      this.log(
        `${s.chave}: ${rel}: ${branch} avançou ${sha.slice(0, 8)} -> ${d.para.slice(0, 8)} (${av.total} commit(s) feito(s) fora da instância)`
      )
      return {
        recusa: recusaPorCommitsDeFora({
          branch,
          sha,
          para: d.para,
          commits: av.commits,
          total: av.total
        })
      }
    } finally {
      if (comTemp) {
        await this.vpsOp('definir-refs', {
          repo: rel,
          apelido: s.apelido,
          refs: { [temp]: null }
        }).catch((e) =>
          this.logErro(s.chave, `${s.chave}: ref ${temp} não saiu da VPS: ${e.message}`)
        )
        await this.instS(s, 'definir-refs', { repo: rel, refs: { [temp]: null } }).catch((e) =>
          this.logErro(s.chave, `${s.chave}: ref ${temp} não saiu da instância: ${e.message}`)
        )
      }
    }
  }
  async gitDaAcao(s, R, p, f, ir) {
    const rel = R.rel
    const r = s.refs[rel]
    const recusa = (saida) => ({ ok: false, saida })
    if (f.verbo === 'ls-remote') return this.remoto(s, rel, p.args, p.timeoutMs)
    if (f.verbo === 'fetch') {
      const res = await this.remoto(s, rel, p.args, p.timeoutMs)
      if (!res.ok) return res
      const sync = await this.levarRemotasParaInstancia(s, rel)
      return { ok: sync.ok, saida: sync.ok ? res.saida : `${res.saida}\n${sync.nota}`.trim() }
    }
    if (f.verbo === 'push-u') {
      const branch = f.branch
      const dados = {
        branch,
        base: r.base,
        inicial: r.inicial,
        remotasIniciais: r.remotasIniciais ?? {},
        publicadas: s.publicadas?.[rel] ?? {},
        pedidoCita: citaBranch(s.textoDoPedido, branch)
      }
      let dec = decidirPush(dados)
      // O `ls-remote` abaixo já provou que a branch ainda não existe no remoto: aí não há commit de fora a buscar no `origin`.
      let ausenteNoRemoto = false
      // A VPS pode não ter conhecido a branch quando a instância nasceu e ela já existir no remoto: confere ANTES do primeiro push
      // (só se ainda era "nascida na atividade" pelas listas). Sem conseguir conferir, não publica.
      if (
        !dec.motivo &&
        !(branch in dados.publicadas) &&
        !(branch in dados.inicial) &&
        !(branch in dados.remotasIniciais)
      ) {
        const l = await this.remoto(s, rel, ['ls-remote', '--heads', 'origin', branch], p.timeoutMs)
        if (!l.ok)
          return recusa(
            `não deu para conferir no remoto se ${branch} já existia: nada foi publicado`
          )
        const noRemoto = String(l.saida)
          .split('\n')
          .some((x) => x.trim().split(/\s+/)[1] === `refs/heads/${branch}`)
        dec = decidirPush({ ...dados, noRemoto })
        ausenteNoRemoto = !noRemoto
      }
      if (dec.motivo) return recusa(dec.motivo)
      // Preexistente liberada pelo pedido: o registro do push diz isso, e depois de publicada ela é marcada à parte (nunca se apaga).
      if (dec.porCitacao) p.nota = 'branch que já existia, liberada porque o pedido a cita'
      const sha = ir.repos[rel]?.heads?.[branch]
      if (!sha) return recusa(`a branch ${branch} não existe na instância`)
      // Alguém pode ter commitado nesta branch FORA da instância (um conflito resolvido à mão, já no clone da VPS e/ou no remoto): a
      // devolução abaixo exige que a VPS fique no mesmo commit da instância e recusava, sem saída. Aqui se descobre e, se for avanço
      // rápido, a instância acompanha (sem publicar nesta chamada: a Arquiteta precisa ver o que entrou).
      const fora = await this.conferirPontaDeFora(s, R, branch, sha, { ausenteNoRemoto, p })
      if (fora.recusa) return recusa(fora.recusa)
      // A branch da VPS tem de estar no mesmo sha da instância antes do push: é a devolução de código de sempre.
      await this.devolverCodigo(s, ir, rel)
      const v = await this.vpsOp('git-refs', { repo: rel, apelido: s.apelido })
      if (v.heads?.[branch] !== sha)
        return recusa(
          `a branch ${branch} não chegou ao clone da VPS no mesmo commit (${sha.slice(0, 8)}); nada foi publicado`
        )
      const res = await this.remoto(s, rel, p.args, p.timeoutMs)
      if (!res.ok) return res
      // Publicada: daqui em diante é desta sessão (push de novo e `--delete` valem), mesmo que a instância ainda falhe em anotar.
      ;((s.publicadas ??= {})[rel] ??= {})[branch] = sha
      if (p.nota) ((s.preexistentes ??= {})[rel] ??= {})[branch] = true
      this.salvar()
      const d = await this.instS(s, 'definir-refs', {
        repo: rel,
        refs: { [`refs/remotes/origin/${branch}`]: sha },
        upstream: [branch]
      })
      return d.ok
        ? res
        : {
            ok: false,
            saida:
              `${res.saida}\npublicada no remoto, mas a instância não anotou: ${d.erros.join('; ')}`.trim()
          }
    }
    if (f.verbo === 'push-delete') {
      if (s.preexistentes?.[rel]?.[f.branch])
        return recusa(`${f.branch} já existia antes desta atividade: apagar é com o Jean`)
      if (!(f.branch in (s.publicadas?.[rel] ?? {})))
        return recusa(
          `${f.branch} não foi publicada por esta atividade: só se apaga o que ela publicou`
        )
      const res = await this.remoto(s, rel, p.args, p.timeoutMs)
      if (!res.ok) return res
      delete s.publicadas[rel][f.branch]
      this.salvar()
      await this.limparBranchDevolvida(s, rel, f.branch)
      await this.instS(s, 'definir-refs', {
        repo: rel,
        refs: { [`refs/remotes/origin/${f.branch}`]: null }
      })
      return res
    }
    if (f.verbo === 'push-base') {
      if (f.base !== r.base)
        return recusa(`${f.base} não é a base de ${rel} (${r.base}): só a base recebe push direto`)
      if (!this.aprovacaoDoMerge(s))
        return recusa('o merge na base precisa do ok do Jean no cartão de merge')
      return this.pushNaBase(s, R, p, f)
    }
    return recusa('a forma do git não é aceita')
  }
  /**
   * Depois de apagar a branch no `origin`, tira também `refs/heads/<branch>` do clone da VPS (que a devolução de código criou): só se
   * ela está no sha que ESTA sessão devolveu e não é o HEAD do clone. O `devolvido[branch]` fica: é ele que impede a devolução do ciclo
   * seguinte de recriar a branch enquanto a instância ainda a tem no mesmo commit.
   */
  async limparBranchDevolvida(s, rel, branch) {
    const sha = s.refs[rel]?.devolvido?.[branch]
    if (!sha) {
      this.log(`${s.chave}: ${rel}: ${branch} fica no clone da VPS (esta sessão não a devolveu)`)
      return
    }
    try {
      const r = await this.vpsOp('apagar-branch', { repo: rel, apelido: s.apelido, branch, sha })
      this.log(
        r.ok
          ? `${s.chave}: ${rel}: branch ${branch} apagada do clone da VPS (${r.motivo ?? 'estava no sha devolvido'})`
          : `${s.chave}: ${rel}: branch ${branch} FICA no clone da VPS: ${r.motivo}`
      )
    } catch (e) {
      this.logErro(
        s.chave,
        `${s.chave}: ${rel}: limpeza da branch ${branch} na VPS falhou: ${motivoCurto(e.message)}`
      )
    }
  }
  /** O merge na base do cliente: o commit sobe da instância por bundle (pode não estar em branch nenhuma) numa ref temporária. */
  async pushNaBase(s, R, p, f) {
    const rel = R.rel
    const temp = `refs/mikoshi/acao/${p.id}`
    try {
      const v0 = await this.vpsOp('git-refs', { repo: rel, apelido: s.apelido })
      const conhecidos = [
        ...new Set([...Object.values(v0.heads ?? {}), ...Object.values(v0.remotas ?? {})])
      ]
      const b = await this.instS(
        s,
        'bundle-refs',
        { repo: rel, refs: [temp], criar: { ref: temp, sha: f.sha } },
        { entrada: Buffer.from(conhecidos.join('\n')), bruto: true, aceita: [0, 3, 4] }
      )
      if (b.codigo === 4) return { ok: false, saida: 'a instância não tem esse commit' }
      if (b.codigo === 0) {
        const rec = await this.vpsOp(
          'receber-bundle',
          { repo: rel, apelido: s.apelido, mapa: [{ de: temp, para: temp }] },
          { entrada: b.saida }
        )
        if (!rec.ok) return { ok: false, saida: `o clone da VPS não recebeu o commit: ${rec.erro}` }
      }
      // código 3: o bundle ficou vazio porque a VPS já tem tudo; o push segue direto pelo sha.
      const res = await this.remoto(s, rel, p.args, p.timeoutMs)
      if (!res.ok) return res
      // O plano publicado com `autorizacao: 'merge'` só vale depois de o merge ter ido de fato à base: a marca fica no estado do executor.
      s.pushNaBase = { n: (s.pushNaBase?.n ?? 0) + 1, emMs: this.agora() }
      this.salvar()
      const pontas = { [`refs/remotes/origin/${f.base}`]: f.sha }
      await this.vpsOp('definir-refs', { repo: rel, apelido: s.apelido, refs: pontas })
      await this.instS(s, 'definir-refs', { repo: rel, refs: pontas })
      return res
    } finally {
      // Com sucesso ou não, a ref temporária some dos dois lados.
      const limpar = { [temp]: null }
      await this.vpsOp('definir-refs', { repo: rel, apelido: s.apelido, refs: limpar }).catch((e) =>
        this.logErro(s.chave, `${s.chave}: ref temporária ${temp} não saiu da VPS: ${e.message}`)
      )
      await this.instS(s, 'definir-refs', { repo: rel, refs: limpar }).catch((e) =>
        this.logErro(
          s.chave,
          `${s.chave}: ref temporária ${temp} não saiu da instância: ${e.message}`
        )
      )
    }
  }

  /** I4: parar ou destruir. Na dúvida, não destrói: deixa parada e registra o que faltou. */
  async cuidarDaInstancia(s, vr, ir, espelho) {
    const fechados = Object.keys(ir.pastas.backlog).filter(
      (slug) => !s.backlogInicial.includes(slug)
    )
    // Com slug, a atividade fechou quando A PASTA DELA foi para o backlog (pasta de sub-atividade fechando não encerra a sessão). Se a
    // própria pasta sumiu de `atividades/` sem aparecer em `backlog/` (a ponte a renomeou?), não se adivinha: bloqueio visível e a
    // instância fica.
    const propriaSumiu =
      !!s.slug &&
      s.pastas[s.slug]?.vista === true &&
      !(s.slug in ir.pastas.atividades) &&
      !(s.slug in ir.pastas.backlog)
    if (propriaSumiu)
      this.bloquear(
        s,
        'pasta-sumiu',
        `a pasta atividades/${s.slug} sumiu da instância sem aparecer em backlog: instância mantida`
      )
    else this.liberar(s, 'pasta-sumiu')
    const agora = this.agora()
    const paradaHaMs = s.paradaDesdeMs == null ? 0 : agora - s.paradaDesdeMs
    // Lançada de uma `registrada` e a ponte parou sem a assumir: não há o que fechar nem o que registrar, só uma instância a
    // devolver. Tratada como fechamento (mesmas provas de que nada se perde) mas SEM backlog, SEM remover a pasta da VPS e SEM
    // pós-fechamento: a `registrada` continua onde estava, esperando outro lançamento. Recalculada a cada ciclo (não fica marcada)
    // porque um novo pedido pode religar a ponte e ela assumir a atividade.
    const naoAssumida =
      !!s.registrada &&
      !ir.viva &&
      paradaHaMs >= LIMITES.NAO_ASSUMIDA_APOS_MS &&
      s.slug in ir.pastas.atividades &&
      !(s.slug in ir.pastas.backlog) &&
      (await this.instOp(s.instancia, 'estado-da-atividade', { slug: s.slug })).estado ===
        'registrada'
    const atividadeFechada =
      naoAssumida || (s.slug ? fechados.includes(s.slug) : fechados.length > 0)
    const pendeCodigo = Object.entries(s.refs).some(
      ([rel, r]) =>
        ir.repos[rel] &&
        refsADevolver({ heads: ir.repos[rel].heads, base: r.base, devolvido: r.devolvido }).length >
          0
    )
    const confirmacoes = {
      'ponte parada e quieta': !ir.viva && paradaHaMs >= 4000,
      'controle em dia': espelho.emDia,
      'jsonl e err enviados': ['jsonl', 'err'].every(
        (a) => s[a].offset === ir[a].tam && !s[a].bloqueado
      ),
      'backlog enviado': fechados.every(
        (slug) => s.backlog[slug]?.assinaturaEnviada === ir.pastas.backlog[slug]
      ),
      'atividades removida da VPS': fechados.every(
        (slug) => s.backlog[slug]?.atividadeRemovida === true && vr.atividades?.[slug] === false
      ),
      'código devolvido': !pendeCodigo,
      // O que a instância tem da pasta já subiu: destruir sem isto perderia o que a ponte escreveu antes de parar.
      ...(naoAssumida
        ? { 'pasta enviada': s.pastas[s.slug]?.assinatura === ir.pastas.atividades[s.slug] }
        : {})
    }
    const d = decidirInstancia({
      rodando: true,
      ponteDePe: ir.viva,
      paradaHaMs,
      atividadeFechada,
      confirmacoes
    })
    // A destruição adiada por prova faltando: conta como bloqueio enquanto a atividade está fechada e algo não se confirma.
    if (atividadeFechada && d.faltam)
      this.bloquear(s, 'destruicao', `destruição adiada: falta ${d.faltam.join(', ')}`)
    else this.liberar(s, 'destruicao')
    if (d.acao === 'nada') {
      if (d.faltam && s.ultimoFalta !== d.faltam.join()) {
        s.ultimoFalta = d.faltam.join()
        this.log(
          `${s.chave}: atividade fechada, instância mantida; falta confirmar: ${d.faltam.join(', ')}`
        )
      }
      return
    }
    if (d.acao === 'parar') {
      const r = await this.instancia.incus(['stop', s.instancia])
      if (r.codigo === 0) {
        s.instRodando = false
        s.ponteDePe = false
        this.log(`${s.chave}: instância ${s.instancia} parada (${d.motivo})`)
      }
      return
    }
    if (d.acao === 'destruir') {
      // Antes de destruir: o que só existe na instância e não volta pelo git (a `.IA`), depois o pós-fechamento na VPS. Falha de
      // qualquer um adia a destruição com bloqueio visível; conflito de `.IA` não é falha (fica anotado e a instância cai).
      if (!(await this.concluirFechamento(s, fechados, naoAssumida))) return
      await this.fecharTela(s)
      await this.gancho('antes-de-destruir', { chave: s.chave, instancia: s.instancia })
      s.destruindo = true
      this.salvar()
      const r = await this.instancia.incus(['delete', '--force', s.instancia])
      if (r.codigo !== 0) throw new Error(`incus delete: código ${r.codigo}`)
      s.fase = 'encerrada'
      s.instRodando = false
      s.ponteDePe = false
      s.encerradaEm = new Date(agora).toISOString()
      this.apagarBaseIA(s)
      this.salvar()
      await this.vpsOp('escrever', { removerVivas: [chaveVpsDe(s)] })
      this.log(
        naoAssumida
          ? `${s.chave}: a atividade ${s.slug} não foi assumida (a ponte parou com ela ainda registrada); instância ${s.instancia} destruída e a pasta segue registrada na VPS`
          : `${s.chave}: atividade fechada e confirmada; instância ${s.instancia} destruída`
      )
      await this.limparControle(s).catch((e) =>
        this.logErro(s.chave, `${s.chave}: limpeza dos arquivos de controle: ${e.message}`)
      )
    }
  }

  /** Os arquivos de controle `at-<slug>.*` de uma sessão encerrada ainda estão na VPS? (`arq-<apelido>` nunca é limpa.) */
  faltaLimpar(s) {
    return chaveVpsDe(s).startsWith('at-') && !s.controleLimpo
  }
  /** Depois de a instância cair e o sinal de vida sair: apaga os arquivos de controle da chave `at-<slug>`. O `.jsonl` fica. */
  async limparControle(s) {
    if (!this.faltaLimpar(s)) return
    await this.vpsOp('limpar-controle', { chave: chaveVpsDe(s) })
    s.controleLimpo = true
    this.salvar()
  }

  /**
   * As etapas finais antes de destruir, uma vez por sessão (a marca fica no estado): `.IA` fora do git e pós-fechamento. Devolve
   * false quando algo falhou (bloqueio registrado, nada destruído) ou quando a nova tentativa ainda não é hora.
   */
  async concluirFechamento(s, fechados, naoAssumida = false) {
    const faltaIA = !!s.ia && !s.iaDevolvida
    const faltaPos = !!s.slug && !s.posFechamento && !naoAssumida // a pós-fechamento registra o que a atividade FEZ: aqui não fez nada
    if (!faltaIA && !faltaPos) return true
    const agora = this.agora()
    if (
      s.fechamentoTentouEm != null &&
      agora - s.fechamentoTentouEm < LIMITES.FECHAMENTO_TENTA_A_CADA_MS
    )
      return false
    s.fechamentoTentouEm = agora
    if (faltaIA) {
      try {
        await this.devolverIA(s, fechados)
        s.iaDevolvida = true
        this.apagarBaseIA(s) // devolvida uma vez: a base não serve mais
        this.liberar(s, 'ia')
        this.salvar()
      } catch (e) {
        this.bloquear(s, 'ia', `devolução da .IA falhou: ${e.message}`)
        this.logErro(s.chave, `${s.chave}: devolução da .IA: ${e.message}`)
        return false
      }
    }
    if (faltaPos) {
      try {
        await this.posFechamento(s)
        this.liberar(s, 'posfechamento')
        this.salvar()
      } catch (e) {
        this.bloquear(s, 'posfechamento', e.message)
        this.logErro(s.chave, `${s.chave}: ${e.message}`)
        return false
      }
    }
    return true
  }

  /**
   * A `.IA` que está só no disco da instância (fora do git) e mudou desde que ela nasceu volta para o clone da VPS. A VPS decide por
   * arquivo: grava se o de lá ainda é o do nascimento; se mudou no meio-tempo, mescla em três vias (base guardada na criação, VPS
   * de agora, instância) e grava o resultado quando limpo; se a mescla não é possível ou tem conflito, grava ao lado
   * `<arquivo>.conflito-<slug>` e anota em `backlog/<slug>/observacoes/ia-em-conflito.md` (o do clone fica intacto, sem marcadores).
   * O que está no git volta pela branch, como sempre.
   */
  async devolverIA(s, fechados) {
    const slug = s.slug ?? fechados[0]
    if (!slug) return
    const agora = await this.instOp(s.instancia, 'ia-retrato', { repos: Object.keys(s.ia) })
    for (const [rel, arquivos] of Object.entries(agora.repos)) {
      const base = s.ia[rel] ?? {}
      const mudou = [...new Set([...Object.keys(arquivos), ...Object.keys(base)])].filter(
        (c) => base[c] !== arquivos[c]
      )
      // A ficha das guardas (criada, alterada ou apagada na instância) não volta: a versão da VPS é a que vale. Só o caminho no registro.
      // Exceção do ONBOARDING (sessão sem slug): o `ambientes.json` que NÃO existia no retrato inicial segue para a VPS, que só o cria se
      // lá também não existir (e a forma for a mínima). Em sessão com slug nada nasce.
      const nascem = new Set(
        s.slug == null
          ? mudou.filter(
              (c) => c in arquivos && !(c in base) && esteCaminhoDeIAPodeNascerNoOnboarding(c)
            )
          : []
      )
      for (const c of mudou.filter((c) => esteCaminhoDeIAFicaNaVps(c) && !nascem.has(c)).sort())
        this.log(
          `${s.chave}: .IA ${rel}/${c}: mudança ignorada (a ficha das guardas não volta da instância)`
        )
      // O `navegador.json` é misto (guarda do dono + roteiros da QA): só as chaves da QA voltam, por chave e sobre o arquivo de agora da VPS.
      for (const c of mudou.filter((c) => c in arquivos && esteCaminhoDeIAEhMisto(c)).sort())
        await this.devolverRoteiros(s, slug, rel, c, base[c])
      const mudados = mudou
        .filter(
          (c) =>
            c in arquivos &&
            (nascem.has(c) || !esteCaminhoDeIAFicaNaVps(c)) &&
            !esteCaminhoDeIAEhMisto(c)
        )
        .sort()
      for (let i = 0; i < mudados.length; i += 50) {
        const caminhos = mudados.slice(i, i + 50)
        const lidos = await this.instOp(s.instancia, 'ia-ler', { repo: rel, caminhos })
        const itens = caminhos.map((caminho) => {
          const baseB64 = this.lerBaseIA(s, rel, caminho, base[caminho])
          return {
            caminho,
            b64: lidos[caminho].b64,
            base: base[caminho] ?? null,
            ...(baseB64 != null ? { baseB64 } : {}),
            ...(nascem.has(caminho) ? { criarSeAusente: true } : {})
          }
        })
        const r = await this.vpsOp(
          'aplicar-ia',
          { slug, repo: rel },
          { entrada: Buffer.from(JSON.stringify({ itens }), 'utf8') }
        )
        const conflitos = caminhos.filter((c) => r[c] === 'conflito')
        const dizer = {
          gravado: 'gravado direto',
          mesclado: 'mesclado',
          conflito: 'conflito',
          igual: 'igual na VPS',
          criado: 'criado na VPS (a ficha de ambientes do onboarding não existia lá)',
          ignorado: 'ignorado (a ficha das guardas que já existe na VPS não muda)'
        }
        for (const c of caminhos) {
          const res = String(r[c] ?? '')
          this.log(
            res.startsWith('recusado: ')
              ? `${s.chave}: .IA ${rel}/${c}: não criado na VPS, a ficha tem forma inválida (${res.slice(10, 200)})`
              : `${s.chave}: .IA ${rel}/${c}: ${dizer[r[c]] ?? `resultado desconhecido (${r[c]})`}`
          )
        }
        this.log(
          `${s.chave}: .IA de ${rel}: ${caminhos.length - conflitos.length} devolvido(s)${conflitos.length ? `, ${conflitos.length} em conflito (${conflitos.join(', ')})` : ''}`
        )
      }
    }
  }

  /**
   * Devolve da instância só os ROTEIROS do `navegador.json` (as chaves que a QA grava; ver `esteCaminhoDeIAEhMisto`). A VPS aplica por
   * chave sobre o arquivo dela de agora: o que o dono mudou lá (endereços, logins, ambiente de teste) fica como está. Arquivo da
   * instância que não é JSON de objeto não volta. O registro leva só os NOMES das chaves de configuração que vieram diferentes.
   */
  async devolverRoteiros(s, slug, rel, caminho, hashBase) {
    const lidos = await this.instOp(s.instancia, 'ia-ler', { repo: rel, caminhos: [caminho] })
    const baseB64 = this.lerBaseIA(s, rel, caminho, hashBase)
    const r = await this.vpsOp(
      'aplicar-navegador',
      { slug, repo: rel, caminho },
      {
        entrada: Buffer.from(
          JSON.stringify({
            b64: lidos[caminho].b64,
            base: hashBase ?? null,
            ...(baseB64 != null ? { baseB64 } : {})
          }),
          'utf8'
        )
      }
    )
    const dizer = {
      gravado: `roteiros devolvidos (${r.aplicados ?? 0})`,
      igual: 'sem roteiro novo',
      invalido: 'não volta (o arquivo da instância não é JSON de objeto)',
      ausente: 'não volta (a ficha não existe na VPS)',
      ilegivel: 'não volta (a ficha da VPS não é JSON de objeto)',
      corrida: 'não volta (a ficha da VPS mudou duas vezes durante a devolução)'
    }
    this.log(
      `${s.chave}: .IA ${rel}/${caminho}: ${dizer[r.resultado] ?? `resultado desconhecido (${r.resultado})`}`
    )
    if (r.invalidos || r.foraDoTeto)
      this.log(
        `${s.chave}: .IA ${rel}/${caminho}: ${r.invalidos ?? 0} roteiro(s) fora da forma e ${r.foraDoTeto ?? 0} acima do teto ficaram de fora`
      )
    if (Array.isArray(r.ignoradas) && r.ignoradas.length)
      this.log(
        `${s.chave}: .IA ${rel}/${caminho}: configuração diferente na instância foi ignorada (chaves: ${r.ignoradas
          .slice(0, 20)
          .map((k) => String(k).slice(0, 40))
          .join(', ')})`
      )
  }

  /**
   * O pós-fechamento na VPS (registrar, lições, recado), UMA vez por atividade. `pos-fechamento.mjs` inexistente = ponte da VPS
   * ainda não atualizada: vai para o log e não bloqueia. Qualquer outra falha (código, saída que não é o JSON esperado, `ok` falso)
   * lança, e quem chama a vira bloqueio visível e adia a destruição. É idempotente: repetir depois de uma falha é seguro.
   */
  async posFechamento(s) {
    const R = this.raizVpsSh
    const arq = `${R}/mikoshi-ponte/pos-fechamento.mjs`
    const t = await executar(() => this.vps.spawnar(`[ -f "${arq}" ]`))
    if (t.codigo === 1) {
      s.posFechamento = { estado: 'ausente' }
      this.log(
        `${s.chave}: pos-fechamento.mjs ausente na VPS; nada a rodar (a ponte de lá ainda não foi atualizada)`
      )
      return
    }
    if (t.codigo !== 0)
      throw new Error(`pós-fechamento: não consegui conferir o script (${t.codigo})`)
    const r = await executar(() => this.vps.spawnar(`node "${arq}" ${s.slug} --home "${R}"`), {
      timeoutMs: 180_000
    })
    const linha = r.saida.toString('utf8').trim().split('\n').filter(Boolean).at(-1)
    let j = null
    try {
      j = JSON.parse(linha)
    } catch {
      // sem a linha de JSON do contrato
    }
    if (r.codigo !== 0 || j?.ok !== true)
      throw new Error(
        `pós-fechamento falhou: ${j?.erro ?? (r.erro.trim().split('\n').at(-1) || `código ${r.codigo}`)}`
      )
    s.posFechamento = {
      estado: 'feito',
      registradas: j.registradas?.length ?? 0,
      licoes: j.licoes ?? 0,
      recado: !!j.recado
    }
    this.log(
      `${s.chave}: pós-fechamento de ${s.slug}: ${s.posFechamento.registradas} registrada(s), ${s.posFechamento.licoes} lição(ões)`
    )
  }
}
