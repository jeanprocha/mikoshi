// O EXECUTOR: liga a plataforma (na VPS) às instâncias Incus do notebook. Este arquivo é a parte que EXECUTA: lê os retratos dos
// dois lados, pergunta ao núcleo puro (nucleo.mjs) o que fazer e cumpre. O notebook está atrás de NAT: é ele que abre a conexão (ssh),
// e a VPS nunca inicia nada aqui. A instância não recebe credencial da VPS: só este processo, no host, fala com os dois lados.
//
// Todo ciclo é idempotente (I8): o que importa fica em disco (`estado.json`, atômico) e o que o estado não sabe o executor
// reaprende olhando os dois lados. Nada aqui imprime token nem conteúdo de arquivo de `sessoes/` (I9): só nomes, tamanhos e decisões.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canalizar, comandoDoAuxiliar, executar } from './transportes.mjs'
import {
  LIMITES,
  decidirFechamento,
  decidirInstancia,
  decidirLancamento,
  decidirPasta,
  decidirEspelho,
  diffIncremental,
  diffReconciliar,
  cortarEmLinha,
  itensDoEspelho,
  bloqueioVisivel,
  montarBatimento,
  motivoCurto,
  montarSinalDeVida,
  planejarAcrescimo,
  refsADevolver,
  resolverRecusa,
  sequenciaDoLancamento
} from './nucleo.mjs'

const NOME_APELIDO = /^[a-z0-9][a-z0-9-]{0,40}$/
const NOME_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const MODELO_OK = /^[A-Za-z0-9._:[\]-]+$/
const SESSAO_OK = /^[A-Za-z0-9-]*$/

const COMANDO_LANCAR = `tmux new-session -d -s {sessaoTmux} "$HOME/lancar-ponte.sh {chave} '{modelo}' '{sessao}'" </dev/null >/dev/null 2>&1`
const COMANDO_VIVA = 'tmux has-session -t {sessaoTmux}'

/** O que lança a ponte dentro da instância (a prova manual): token do arquivo, sem chave de API, `exec` do rodar-arquiteta.sh. */
const LANCAR_PONTE_SH = `#!/bin/sh
# Lança a ponte desta instância: o mesmo que \`rodar-arquiteta.sh <chave> <modelo> <sessao>\`, com a credencial vinda do arquivo.
set -eu
arq="$HOME/.config/mikoshi/claude-token"
[ -s "$arq" ] || { echo "sem token em $arq" >&2; exit 1; }
CLAUDE_CODE_OAUTH_TOKEN="$(tr -d '\\r\\n' < "$arq")"
export CLAUDE_CODE_OAUTH_TOKEN
# Sem chave de API: o claude a prefere ao token do plano quando as duas existem.
unset ANTHROPIC_API_KEY
exec "$HOME/mikoshi-ponte/rodar-arquiteta.sh" "$1" "$2" "$3"
`

const preencher = (modelo, valores) =>
  modelo.replace(/\{(\w+)\}/g, (_, k) => String(valores[k] ?? ''))
const nomeDaInstancia = (apelido) => `mk-at-${apelido}`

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
    this.emCiclo = false
    this.emTick = false
    this.parando = false
    this.estado = this.lerEstado()
    // A raiz do lado da VPS (padrão: o HOME remoto) e o home da instância (padrão: /home/jean). Entram em comandos de shell entre
    // aspas duplas, então só aceitam caracteres de caminho comum: nada de `$`, aspas ou crase.
    const raizVps = config.vps?.raiz ?? null
    this.homeInst = config.homeInstancia ?? '/home/jean'
    for (const c of [raizVps, this.homeInst])
      if (c != null && !/^(~\/)?[A-Za-z0-9._/-]+$/.test(c))
        throw new Error(`caminho de configuração inválido: ${c}`)
    this.raizVps = raizVps
    this.raizVpsSh =
      raizVps == null ? '$HOME' : raizVps.startsWith('~/') ? `$HOME/${raizVps.slice(2)}` : raizVps
    this.homeInstSh = this.homeInst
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
        chave: s.chave,
        json: montarSinalDeVida({
          chave: s.chave,
          apelido: s.apelido,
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
  async vpsOp(op, args = {}, { entrada = null, bruto = false, timeoutMs } = {}) {
    const cmd = comandoDoAuxiliar('auxiliar-vps.mjs', op, {
      ...args,
      ...(this.raizVps ? { base: this.raizVps } : {})
    })
    const r = await executar(() => this.vps.spawnar(cmd), { entrada, timeoutMs })
    if (r.codigo !== 0)
      throw new Error(
        `vps ${op}: código ${r.codigo} ${r.erro.trim().split('\n').slice(-1)[0] ?? ''}`
      )
    return bruto ? r.saida : JSON.parse(r.saida.toString('utf8') || '{}')
  }
  async vpsSh(cmd, { entrada = null } = {}) {
    const r = await executar(() => this.vps.spawnar(cmd), { entrada })
    if (r.codigo !== 0)
      throw new Error(`vps sh: código ${r.codigo} ${r.erro.trim().split('\n').slice(-1)[0] ?? ''}`)
    return r.saida
  }
  async instOp(nome, op, args = {}, { entrada = null, bruto = false, aceita = [0] } = {}) {
    const cmd = comandoDoAuxiliar('auxiliar-instancia.mjs', op, { ...args, base: this.homeInst })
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
    return preencher(modelo, { sessaoTmux: `mikoshi-${s.chave}`, chave: s.chave, ...extras })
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
    // Sinais de vida que este executor escreveu (campo `executor`) e que não correspondem a nenhuma sessão viva do registro: uma
    // queda no meio da destruição, ou um estado apagado à mão, os deixa para sempre com `ponte: "parada"`. Os de outro executor e os
    // sem o campo ficam como estão.
    try {
      const manter = Object.values(this.estado.sessoes)
        .filter((s) => s.fase !== 'encerrada')
        .map((s) => s.chave)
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

  /** Um ciclo de fila e espelho (a cada 2 s). Sem sobreposição: se o anterior não acabou, este não roda. */
  async ciclo() {
    if (this.emCiclo || this.parando) return
    this.emCiclo = true
    try {
      const ativas = this.sessoesAtivas()
      const r = await this.vpsOp('ciclo', {
        chaves: ativas.map((s) => ({ chave: s.chave, slugs: s.slugs ?? [] }))
      })
      for (const entrada of r.fila ?? [])
        await this.atenderFila(entrada).catch((e) =>
          this.logErro(entrada.chave, `fila ${entrada.chave}: ${e.message}`)
        )
      for (const s of this.sessoesAtivas()) {
        const vr = r.sessoes?.[s.chave]
        if (!vr) continue
        await this.cicloDaSessao(s, vr).catch((e) =>
          this.logErro(s.chave, `${s.chave}: ${e.message}`)
        )
      }
    } catch (e) {
      this.logErro('ciclo', `ciclo: ${e.message}`)
    } finally {
      this.emCiclo = false
    }
  }

  /** O batimento do executor e o sinal de vida das sessões, a cada 10 s, num laço PRÓPRIO: não espera transferência do ciclo. */
  async tickDeVida() {
    if (this.emTick) return
    this.emTick = true
    try {
      const { vivas, bloqueadas, agoraIso } = this.montarVivas()
      const ativas = this.sessoesAtivas().filter((s) => s.pedidoId).length
      // Uma sessão encerrada tem o sinal retirado AQUI, na mesma chamada que grava os outros e depois deles: o tick é serializado
      // (`emTick`), então nenhuma gravação atrasada dele pode ressuscitar o arquivo de uma sessão que a destruição já retirou.
      const retirar = Object.values(this.estado.sessoes)
        .filter((s) => s.fase === 'encerrada' && !s.vivaRetirada)
        .map((s) => s.chave)
      await this.vpsOp('escrever', {
        batimento: {
          nome: this.config.nome,
          json: montarBatimento({ nome: this.config.nome, agoraIso, ativas, bloqueadas })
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

  /** Liga os dois laços. Devolve uma função que os para e espera o ciclo em curso. */
  iniciar({ cicloMs = 2000, tickMs = LIMITES.BATIMENTO_A_CADA_MS } = {}) {
    let vivo = true
    const laco = (fn, ms) => {
      const volta = async () => {
        while (vivo) {
          await fn().catch(() => {})
          await this.dormir(ms)
        }
      }
      return volta()
    }
    const lacos = Promise.all([
      laco(() => this.ciclo(), cicloMs),
      laco(() => this.tickDeVida(), tickMs)
    ])
    return async () => {
      vivo = false
      this.parando = true
      await lacos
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
    if (!NOME_SEGURO.test(String(req.chave ?? '')) || typeof req.id !== 'string' || !req.id) return
    const nome = nomeDaInstancia(req.apelido)
    const sessao = this.estado.sessoes[req.chave] ?? null
    const info = await this.infoDaInstancia(nome)
    let ponteDePe = false
    if (info.rodando && sessao)
      ponteDePe =
        (await this.instSh(nome, this.comandoDeVida(sessao), { aceita: [0, 1] })).codigo === 0
    const d = decidirLancamento({ instancia: info, sessao, pedidoId: req.id, ponteDePe })
    this.log(`pedido ${req.chave} (${req.origem ?? '?'}): ${d.acao} — ${d.motivo}`)
    if (d.acao === 'apagar-pedido') {
      if (sessao && ponteDePe) {
        sessao.pedidoId = req.id
        sessao.ponteDePe = true
        this.salvar()
        await this.gravarVivas()
      }
      await this.vpsOp('fila-apagar', { chave: req.chave, id: req.id })
      return
    }
    if (d.acao === 'recusar') {
      await this.vpsOp('fila-falha', { chave: req.chave, id: req.id, erro: d.motivo })
      return
    }
    try {
      await this.lancar(req, cfgP, nome, d.acao)
    } catch (e) {
      this.log(`lançamento de ${req.chave} falhou: ${e.message}`)
      await this.vpsOp('fila-falha', { chave: req.chave, id: req.id, erro: e.message })
    }
  }

  /** Grava o sinal de vida de todas as sessões já lançadas, agora (usado no lançamento, ANTES de apagar o pedido da fila). */
  async gravarVivas() {
    const { vivas } = this.montarVivas()
    await this.vpsOp('escrever', { vivas })
  }

  async lancar(req, cfgP, nome, acao) {
    const chave = req.chave
    if (!MODELO_OK.test(String(req.modelo ?? '')) || !SESSAO_OK.test(String(req.sessao ?? '')))
      throw new Error('modelo ou sessão do pedido com caracteres inválidos')
    const criar = acao === 'criar-e-lancar'
    const token = this.config.tokenArquivo
    // O token é conferido ANTES de criar qualquer coisa: sem ele a atividade real nem deve nascer. Só existência e modo, nunca o conteúdo.
    if (!token || !existsSync(token) || statSync(token).size === 0)
      throw new Error('sem token do Claude no arquivo configurado')
    if ((statSync(token).mode & 0o077) !== 0)
      throw new Error('o arquivo do token precisa estar em modo 600')
    let s = this.estado.sessoes[chave]
    const passos = sequenciaDoLancamento({ criar, iniciar: acao === 'iniciar-e-lancar' })
    for (const passo of passos) {
      if (passo === 'criar-instancia') {
        s = this.estado.sessoes[chave] = {
          chave,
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
          refs: {}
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
    const H = this.homeInstSh
    const vpsCmd = (cmd) => () => this.vps.spawnar(cmd)
    const instCmd = (cmd) => () => this.instancia.spawnarNa(nome, cmd)
    const copiar = async (rotulo, cmdVps, cmdInst, opcoes) => {
      const r = await canalizar(vpsCmd(cmdVps), instCmd(cmdInst), opcoes)
      if (!r.ok)
        throw new Error(
          `cópia de ${rotulo} falhou (vps ${r.origem.codigo}, instância ${r.destino.codigo})`
        )
    }
    await this.instSh(
      nome,
      `mkdir -p "${H}/atividades" "${H}/backlog" "${H}/regua" "${H}/mikoshi-ponte/sessoes" "${H}/projetos" "${H}/.config/mikoshi" && chmod 700 "${H}/.config/mikoshi"`
    )
    // O clone: uma cópia fiel (com `.git` e os arquivos fora do git) no lugar do que a imagem trazia.
    await copiar(
      `projetos/${apelido}`,
      `tar -c -C "${R}/projetos" ${apelido}`,
      `rm -rf "${H}/projetos/${apelido}" && tar -x --no-same-owner -C "${H}/projetos"`
    )
    // A ponte implantada e a metodologia viva: a instância roda o que está no ar na VPS.
    const fora = (cfgP.excluirDaPonte ?? ['sessoes', 'executores'])
      .map((e) => `--exclude=./${e}`)
      .join(' ')
    await copiar(
      'mikoshi-ponte',
      `tar -c -C "${R}/mikoshi-ponte" ${fora} .`,
      `mkdir -p "${H}/mikoshi-ponte/sessoes" && tar -x --no-same-owner -C "${H}/mikoshi-ponte"`
    )
    await copiar(
      'metodologia.md',
      `cat "${R}/metodologia.md"`,
      `cat > "${H}/metodologia.md.tmp" && mv "${H}/metodologia.md.tmp" "${H}/metodologia.md"`
    )
    // A(s) pasta(s) da atividade (a web cria a `recebida` antes de pedir o lançamento) e os arquivos-ponto.
    const { slugs } = await this.vpsOp('atividades', { apelido })
    for (const slug of slugs) {
      await copiar(
        `atividades/${slug}`,
        `tar -c -C "${R}/atividades" ${slug}`,
        `tar -x --no-same-owner -C "${H}/atividades"`
      )
      const { lista } = await this.instOp(nome, 'listar', { raiz: 'atividades', slug })
      s.pastas[slug] = { assinatura: null, enviado: lista, ultimaReconciliacaoMs: this.agora() }
      if (!s.slugs.includes(slug)) s.slugs.push(slug)
    }
    const ids = itensDoEspelho()
      .filter((i) => i.id.startsWith('p:'))
      .map((i) => i.id)
    const lidos = await this.vpsOp('ler', { chave: s.chave, ids })
    const itens = ids.map((id) => ({ id, b64: lidos[id]?.existe ? lidos[id].b64 : null }))
    const gravados = await this.instOp(nome, 'aplicar', { chave: s.chave, itens })
    for (const id of ids)
      s.guardado[id] = {
        vps: { existe: !!lidos[id]?.existe, hash: lidos[id]?.hash ?? '' },
        inst: { existe: !!gravados[id]?.existe, hash: gravados[id]?.hash ?? '' }
      }
    // O .jsonl e o .err: a instância nasce com a cópia do que a VPS tem AGORA, e o deslocamento começa no tamanho dela (o `.elo` da
    // VPS nasce junto, dizendo o mesmo). A ponte lê o próprio .jsonl inteiro (copiarSessaoParaAtividade, lerEventosDoJsonl), então a
    // história que veio da VPS precisa estar lá.
    for (const arq of ['jsonl', 'err']) {
      const dados = await this.vpsOp(
        'jsonl-completo',
        { chave: s.chave, arquivo: arq, pedidoId: s.eloId },
        { bruto: true }
      )
      await this.instOp(
        nome,
        'escrever-bruto',
        { chave: s.chave, arquivo: arq },
        { entrada: dados }
      )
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
      { entrada: Buffer.from(LANCAR_PONTE_SH, 'utf8') }
    )
    // O ponto de partida do git (I7): o que a instância tinha ao nascer veio da VPS, então não precisa voltar.
    const repos = cfgP.repositorios ?? [`projetos/${apelido}`]
    const ir = await this.instOp(nome, 'retrato', { chave: s.chave, vivaCmd: null, repos })
    for (const rel of repos) {
      const r = ir.repos[rel]
      if (!r) continue
      s.refs[rel] = {
        base: cfgP.branchBase ?? r.head,
        inicial: { ...r.heads },
        devolvido: { ...r.heads }
      }
    }
    s.backlogInicial = Object.keys(ir.pastas.backlog)
    this.log(`${s.chave}: instância ${nome} preparada`)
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
    const repos = cfgP.repositorios ?? [`projetos/${s.apelido}`]
    let ir
    try {
      ir = await this.instOp(nome, 'retrato', {
        chave: s.chave,
        vivaCmd: this.comandoDeVida(s),
        repos
      })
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
    await this.acrescentarSessao(s, ir)
    await this.sincronizarPastas(s, vr, ir, espelho.cartaoNovo)
    await this.devolverCodigo(s, ir, repos)
    await this.cuidarDaInstancia(s, vr, ir, espelho)
    this.salvar()
  }

  /** I1. Sem `ctx`, busca os dois retratos (o lançamento usa assim, antes da ponte subir). */
  async espelhar(s, { forcarVps = false, vr = null, ir = null } = {}) {
    if (!vr)
      vr = (await this.vpsOp('ciclo', { chaves: [{ chave: s.chave, slugs: [] }] })).sessoes[s.chave]
    if (!ir)
      ir = await this.instOp(s.instancia, 'retrato', { chave: s.chave, vivaCmd: null, repos: [] })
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
              ? this.vpsOp('ler', { chave: s.chave, ids: copiar })
              : this.instOp(s.instancia, 'ler', { chave: s.chave, ids: copiar }))
          : {}
        // Quem sumiu entre o retrato e a leitura fica para o próximo ciclo.
        const prontos = lote.filter((a) => a.tipo === 'apagar' || lidos[a.id]?.existe)
        const itens = prontos.map((a) => ({
          id: a.id,
          b64: a.tipo === 'copiar' ? lidos[a.id].b64 : null
        }))
        if (!itens.length) continue
        const args = { chave: s.chave, itens }
        const gravados = await (para === 'vps'
          ? this.vpsOp('aplicar', args)
          : this.instOp(s.instancia, 'aplicar', args))
        for (const a of prontos) {
          const r = gravados[a.id]
          guardado[a.id] = {
            vps: { existe: !!r?.existe, hash: r?.hash ?? '' },
            inst: { existe: !!r?.existe, hash: r?.hash ?? '' }
          }
          if (a.id === 'c:pergunta.json' && de === 'inst' && a.tipo === 'copiar') cartaoNovo = true
        }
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
          await this.instOp(
            s.instancia,
            'trecho',
            { chave: s.chave, arquivo: arq, de: plano.de, max },
            { bruto: true }
          )
        ).saida
        // Com a ponte parada o que sobrar sem quebra de linha também sobe (o .err pode acabar no meio de uma linha).
        const corte = cortarEmLinha(trecho, trecho.length >= max || !s.ponteDePe)
        if (corte === 0) break
        const chunk = trecho.subarray(0, corte)
        const res = await this.vpsOp(
          'acrescentar',
          { chave: s.chave, arquivo: arq, esperado: estadoArq.offset, pedidoId: s.eloId },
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
    const H = this.homeInstSh
    const tar = (slug, raiz, lista) =>
      lista
        ? {
            cmd: `tar -c -C "${H}/${raiz}" --null -T -`,
            entrada: Buffer.from(lista.map((r) => `${slug}/${r}`).join('\0'))
          }
        : { cmd: `tar -c -C "${H}/${raiz}" ${slug}`, entrada: null }
    const enviar = async (slug, raiz, modo, lista, remover) => {
      const t = tar(slug, raiz, lista)
      const args = { raiz, slug, modo, remover }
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
      const p = (s.pastas[slug] ??= { assinatura: null, enviado: {}, ultimaReconciliacaoMs: 0 })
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
  async devolverCodigo(s, ir) {
    for (const [rel, r] of Object.entries(s.refs)) {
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

  /** I4: parar ou destruir. Na dúvida, não destrói: deixa parada e registra o que faltou. */
  async cuidarDaInstancia(s, vr, ir, espelho) {
    const fechados = Object.keys(ir.pastas.backlog).filter(
      (slug) => !s.backlogInicial.includes(slug)
    )
    const atividadeFechada = fechados.length > 0
    const agora = this.agora()
    const paradaHaMs = s.paradaDesdeMs == null ? 0 : agora - s.paradaDesdeMs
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
      'código devolvido': !pendeCodigo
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
      await this.gancho('antes-de-destruir', { chave: s.chave, instancia: s.instancia })
      s.destruindo = true
      this.salvar()
      const r = await this.instancia.incus(['delete', '--force', s.instancia])
      if (r.codigo !== 0) throw new Error(`incus delete: código ${r.codigo}`)
      s.fase = 'encerrada'
      s.instRodando = false
      s.ponteDePe = false
      s.encerradaEm = new Date(agora).toISOString()
      this.salvar()
      await this.vpsOp('escrever', { removerVivas: [s.chave] })
      this.log(`${s.chave}: atividade fechada e confirmada; instância ${s.instancia} destruída`)
    }
  }
}
