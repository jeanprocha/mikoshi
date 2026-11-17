/**
 * Duas coisas que a PONTE faz por conta própria em volta dos comandos de teste de uma sessão de executor ou revisor —
 * nunca o agente (decisão do Jean, 2026-10-25, docs/REAVALIACAO-CAPACIDADES.md item 6):
 *
 * 1. **Guardar a saída do teste.** Um review final rodou a suíte da Api 3 vezes porque a saída se perdia (cortada na
 *    conversa, e o contêiner que a gerou já tinha ido embora). Agora toda vez que o executor ou o revisor roda um comando
 *    de teste/verificação DECLARADO no `ambientes.json`, o resultado inteiro que o SDK entregou vai também para
 *    `<pasta da atividade>/provas/teste-<papel>-<fase>-<hora>.log`, e o brief do review manda ler antes de rodar de novo.
 *
 * 2. **Não deixar contêiner de teste órfão.** Contêineres de teste ficaram vivos e travaram os testes seguintes (o revisor,
 *    que só lê, não podia remover; o Jean removeu depois de 1 hora). Ao FIM da sessão a ponte remove os contêineres que
 *    o teste dela criou. O comando de teste é declarado e comparado por igualdade, então não dá para acrescentar uma
 *    etiqueta (`--label`) a ele: a identificação é pela imagem do comando declarado e pela HORA — só entra quem foi criado
 *    durante uma chamada de Bash da sessão que mexe com docker (a janela vai do início da chamada ao fim, com folga de
 *    1 s do relógio do docker, que só tem segundos). Isso protege três coisas:
 *      - o que já existia antes da sessão (um `antes` guardado no início);
 *      - o que a Mikoshi deixa parado de propósito (`mikoshi-manter-*`, ex.: `mikoshi-manter-ctrle7-php85`);
 *      - o contêiner de OUTRA sessão que roda ao mesmo tempo (o revisor de fundo anda junto de um executor): fora da
 *        janela de uma chamada desta sessão, nunca é candidato.
 *
 * Arquivo à parte (e JS puro, sem bundle) para o teste exercitar com um `docker` falso injetável; viaja com a ponte.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { execFileSync } from 'child_process'
import { join } from 'path'

/**
 * Contêineres que a Mikoshi mantém de propósito — nunca removidos, qualquer que seja a hora.
 * 15/11 (rodada 6 da REIN): `mikoshi-preview-*` e `ctrle7-copia-*` (inclui a cópia guardada, de nome fixo) são o AMBIENTE DA ATIVIDADE: nascem da
 * plataforma (`preview.ts`), usam a mesma imagem php85 do teste e podem subir ou reiniciar dentro da janela de uma chamada do dev. Só a derrubada
 * da plataforma (`derrubarPreview`) os remove; o guarda de sessão jamais.
 */
const PADRAO_DO_QUE_FICA = /^(?:mikoshi-manter-|mikoshi-preview-|ctrle7-copia-)/

/** O docker só informa a criação em segundos: a folga cobre o arredondamento para baixo e o relógio do daemon. */
const FOLGA_ANTES_MS = 1500
const FOLGA_DEPOIS_MS = 2500

/** Teto do log de prova: o fim da saída é o que traz o resumo da suíte, então é o que fica. */
const TETO_DO_LOG_BYTES = 2 * 1024 * 1024

function normalizar(comando) {
  return String(comando ?? '').trim().replace(/\s+/g, ' ')
}

/**
 * O `comando` que o agente rodou é um dos declarados? Igual, ou contendo o declarado (o declarado + argumentos no fim,
 * `cd x && <declarado>`…). É só para GUARDAR a saída — a autorização de rodar é do envelope, não daqui —, então errar
 * para mais custa um arquivo de log a mais, e errar para menos custa a prova que a gente quer ter.
 */
export function comandoCasaComDeclarado(comando, declarados) {
  const c = normalizar(comando)
  if (!c) return false
  return (declarados ?? []).some((d) => {
    const n = normalizar(d)
    return n && c.includes(n)
  })
}

const doisDigitos = (n) => String(n).padStart(2, '0')

/** `20261025-140311`, na hora local da máquina: ordena como texto e o Jean lê sem converter. */
export function horaParaNome(data) {
  return `${data.getFullYear()}${doisDigitos(data.getMonth() + 1)}${doisDigitos(data.getDate())}-${doisDigitos(data.getHours())}${doisDigitos(data.getMinutes())}${doisDigitos(data.getSeconds())}`
}

/**
 * Grava a saída de um comando de teste em `<pasta>/teste-<papel>-<rotulo>-<hora>.log` e devolve o caminho (ou `null` se não deu:
 * guardar a prova nunca derruba a sessão). `rotulo` é a fase (`fase3`, `final`); `papel`, `executor` ou `revisor`. Duas
 * rodadas no mesmo segundo ganham `-2`, `-3`… em vez de se pisarem.
 */
export function gravarProvaDeTeste({ pasta, papel, rotulo, comando, saida, erro = false, agora = new Date() }) {
  try {
    mkdirSync(pasta, { recursive: true })
    const base = `teste-${papel}-${rotulo}-${horaParaNome(agora)}`
    let corpo = String(saida ?? '')
    let cortado = false
    if (Buffer.byteLength(corpo, 'utf8') > TETO_DO_LOG_BYTES) {
      corpo = corpo.slice(-Math.floor(TETO_DO_LOG_BYTES / 2))
      cortado = true
    }
    const texto =
      `# comando: ${normalizar(comando)}\n# gravado em: ${agora.toISOString()}\n# papel: ${papel} · ${rotulo}` +
      `${erro ? '\n# a ferramenta devolveu erro (comando com saída diferente de 0, recusa ou tempo esgotado)' : ''}` +
      `${cortado ? '\n# (saída grande: guardado só o final)' : ''}\n\n${corpo}\n`
    for (let n = 1; n < 100; n++) {
      const caminho = join(pasta, `${base}${n === 1 ? '' : `-${n}`}.log`)
      if (existsSync(caminho)) continue
      writeFileSync(caminho, texto, { encoding: 'utf8', flag: 'wx' })
      return caminho
    }
  } catch {
    // sem a prova em disco o teste vale do mesmo jeito; o evento só deixa de existir
  }
  return null
}

/** O `docker` de verdade: devolve o stdout, ou lança (sem docker, sem permissão, daemon parado). */
function dockerDeVerdade(args) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'ignore'] })
}

/** "2026-10-25 14:03:11.123 -0300 -03" (ou "... +0000 UTC") do `docker ps` → milissegundos; `null` se o formato não for o esperado. */
export function criadoEmMs(texto) {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)? ([+-]\d\d)(\d\d)/.exec(String(texto).trim())
  if (!m) return null
  const t = Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`)
  return Number.isNaN(t) ? null : t
}

/** Cada linha do `docker ps -a --format '{{.ID}}\t{{.Names}}\t{{.CreatedAt}}'`. */
function listarContainers(docker, imagem) {
  let saida
  try {
    saida = docker(['ps', '-a', '--filter', `ancestor=${imagem}`, '--format', '{{.ID}}\t{{.Names}}\t{{.CreatedAt}}'])
  } catch {
    return null
  }
  return String(saida)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [id, nome, criado] = l.split('\t')
      return { id, nome: nome ?? '', criadoMs: criadoEmMs(criado ?? '') }
    })
    .filter((c) => c.id)
}

/**
 * O guarda de uma sessão. `imagens` são as imagens docker dos comandos de teste declarados (quem monta a lista é a Arquiteta,
 * `imagensDockerDoTexto`); sem imagem, ou sem docker, o guarda não faz nada. Uso: `iniciar()` quando a sessão abre,
 * `abrirChamada(id)`/`fecharChamada(id)` em volta de cada Bash que mexe com docker, `encerrar()` no fim.
 */
export function criarGuardaDeConteineres({ imagens = [], docker = dockerDeVerdade, agora = () => Date.now() } = {}) {
  const lista = [...new Set((imagens ?? []).filter((i) => typeof i === 'string' && i.trim()))]
  const antes = new Set()
  /** id da chamada → { de, ate } (ate = null enquanto a chamada não terminou) */
  const chamadas = new Map()
  let encerrado = false

  return {
    /** Anota o que já existia: nada disto é desta sessão. */
    iniciar() {
      for (const imagem of lista) for (const c of listarContainers(docker, imagem) ?? []) antes.add(c.id)
    },
    abrirChamada(id) {
      if (lista.length) chamadas.set(id, { de: agora(), ate: null })
    },
    fecharChamada(id) {
      const c = chamadas.get(id)
      if (c && c.ate === null) c.ate = agora()
    },
    /** Remove os contêineres criados dentro das chamadas desta sessão. Devolve o que removeu (uma vez só: o segundo `encerrar` não faz nada). */
    encerrar() {
      if (encerrado || !lista.length || !chamadas.size) return { removidos: [], motivo: 'nada a fazer' }
      encerrado = true
      const agoraMs = agora()
      const janelas = [...chamadas.values()].map((c) => ({ de: c.de - FOLGA_ANTES_MS, ate: (c.ate ?? agoraMs) + FOLGA_DEPOIS_MS }))
      const removidos = []
      for (const imagem of lista) {
        const existentes = listarContainers(docker, imagem)
        if (!existentes) continue
        for (const c of existentes) {
          if (antes.has(c.id) || PADRAO_DO_QUE_FICA.test(c.nome)) continue
          // Sem hora legível, não é candidato: remover contêiner na dúvida é pior que deixar um órfão para o Jean ver.
          if (c.criadoMs === null || !janelas.some((j) => c.criadoMs >= j.de && c.criadoMs <= j.ate)) continue
          try {
            docker(['rm', '-f', c.id])
            removidos.push({ id: c.id, nome: c.nome, imagem })
          } catch {
            // não removeu: o próximo review ou o Jean vê (docker ps -a)
          }
        }
      }
      return { removidos }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// 15/11 (avaliação de 14/11, item A2): o veredito do revisor que o texto final da sessão engoliu.
// O hook de parada do repositório bloqueou o fim da sessão (contêiner de OUTRA sessão vivo) e o último texto do assistente virou
// "Não consegui cumprir o hook de parada": o `result` do SDK é o ÚLTIMO texto, e o veredito estava num texto anterior.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O texto tem a forma de um veredito de revisor ou de uma resposta de observador? Largo de propósito (o contrato do revisor
 * pede achados com marcador de nível e a linha "Suíte:", não a palavra "Veredito"): "Veredito" no início de linha ou em negrito,
 * um marcador `[bloqueia|corrige|endurece|nit]`, a linha "Suíte:", "sem achados", ou "Resposta:" (observador).
 */
export function temFormaDeVeredito(texto) {
  if (typeof texto !== 'string' || !texto.trim()) return false
  return (
    /^[\s#>*_-]*veredito\b/im.test(texto) ||
    /\*\*[^*\n]*veredito[^*\n]*\*\*/i.test(texto) ||
    /^[\s#>*_-]*resposta\s*:/im.test(texto) ||
    /\*\*\s*resposta\s*:?\s*\*\*/i.test(texto) ||
    /\[(?:bloqueia|corrige|endurece|nit)\]/i.test(texto) ||
    /^[\s#>*_-]*su[ií]te\s*:/im.test(texto) ||
    /\b(?:sem|nenhum)\s+achados?\b/i.test(texto)
  )
}

/**
 * Que texto vai no `resultado` do `turno-fim`. Só a sessão de leitura (revisor, observador) e só no fim normal (`success`) troca:
 * se o texto final não tem forma de veredito e um anterior tem, o anterior vale e o começo do descartado vai junto, para a
 * Mikoshi ver o que a sessão disse no fim. Sessão de escrita, ou fim com problema, devolve o texto final como veio.
 */
export function escolherTextoFinalDoTurno({ textoFinal, ultimoComForma, somenteLeitura, subtype }) {
  if (!somenteLeitura || subtype !== 'success' || !ultimoComForma || temFormaDeVeredito(textoFinal)) return { resultado: textoFinal }
  return { resultado: ultimoComForma, resultadoFinalDescartado: String(textoFinal ?? '').slice(0, 300) }
}

// ---------------------------------------------------------------------------------------------------------------------
// 15/11 (rodada 6 da REIN, achado 3): a DÚVIDA do dev que a resposta ao gancho de parada engoliu.
// O dev escreveu a DÚVIDA de verdade (qual corpo o segundo PUT leva, opções A, B e C); o hook de parada do repositório o segurou, e o turno FINAL
// foi a resposta ao gancho ("Não encerrei o contêiner…"). O `result` do SDK é o ÚLTIMO texto: o `fase-fim` levou essa frase como se fosse a dúvida
// e o techlead recebeu a pergunta errada. Mesmo mecanismo do veredito do revisor (`escolherTextoFinalDoTurno`), para a sessão de escrita.
// ---------------------------------------------------------------------------------------------------------------------

/** O texto começa por "DÚVIDA" ou "IMPASSE" (o dev parou de propósito, sem entregar). Mesma regra do gancho de rastro da ponte. */
export const RE_PARADA_DE_PROPOSITO = /^\s*[*_`]*\s*(?:D[ÚU]VIDA|IMPASSE)\b/

/**
 * Que texto vai no `resultado` do `turno-fim` da sessão de ESCRITA (dev): se o texto final não tem a forma de DÚVIDA/IMPASSE e uma mensagem
 * anterior da sessão tem, vale a anterior, com uma linha do texto final. Só no fim normal (`success`); sessão de leitura não passa por aqui.
 */
export function escolherTextoDaParadaDoDev({ textoFinal, ultimaParada, somenteLeitura, subtype }) {
  if (somenteLeitura || subtype !== 'success' || !ultimaParada || RE_PARADA_DE_PROPOSITO.test(String(textoFinal ?? ''))) return { resultado: textoFinal }
  const resumo = String(textoFinal ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
  return { resultado: `${ultimaParada}\n\n(Texto final do turno, resposta ao gancho de parada: ${resumo})`, resultadoFinalDescartado: String(textoFinal ?? '').slice(0, 300) }
}

// ---------------------------------------------------------------------------------------------------------------------
// 15/11 (rodada 6 da REIN, achado 5): o evento `prova-de-teste` gravou como prova um `grep -rln` e dois `python3 - <<EOF` de edição.
// Casar "contém o comando declarado" deixa passar o comando que só CITA o teste (texto de busca, corpo de heredoc de edição). A prova é a saída de
// quem RODA o teste: o primeiro comando da linha (depois de `cd x &&`, variável de ambiente, `time`) não pode ser de leitura/edição, e heredoc não é prova.
// ---------------------------------------------------------------------------------------------------------------------

const NAO_RODA_TESTE = new Set(['grep', 'egrep', 'fgrep', 'rg', 'python', 'python3', 'cat', 'sed', 'awk', 'echo', 'printf', 'ls', 'find', 'head', 'tail', 'wc', 'git', 'cp', 'mv', 'rm', 'mkdir', 'touch', 'tee', 'diff', 'sort', 'jq', 'node -e'])

/** O comando RODA um teste declarado (e não só o cita)? `comandoCasaComDeclarado` + o primeiro comando não é de leitura/edição + sem heredoc. */
export function comandoRodaTesteDeclarado(comando, declarados) {
  if (!comandoCasaComDeclarado(comando, declarados)) return false
  const c = normalizar(comando)
  if (/<<-?\s*['"]?\w+/.test(c)) return false
  const semPrefixos = c.replace(/^(?:cd\s+\S+\s*(?:&&|;)\s*)+/, '').replace(/^(?:[A-Za-z_]\w*=\S*\s+)+/, '').replace(/^time\s+/, '')
  const primeiro = semPrefixos.split(/\s+/)[0] ?? ''
  const base = primeiro.split('/').pop() ?? ''
  if (semPrefixos.startsWith('node -e')) return false
  return !NAO_RODA_TESTE.has(base)
}

// ---------------------------------------------------------------------------------------------------------------------
// 17/11 (atividade real da REIN, fase 3): a sessão do dev que ENTREGOU e não fecha.
// Às 05:47 o dev esperou a suíte (rodando em segundo plano) com `until ! pgrep -f "php artisan test --parallel"; do sleep 10; done`: o `pgrep -f`
// casa com a linha de comando do PRÓPRIO laço, que nunca termina. Aos 10 min o teto do Bash tirou o comando da frente (virou tarefa de segundo
// plano da sessão), o dev leu o resultado, commitou e escreveu o relato final. Mas o `result` do SDK não saiu: o laço seguia vivo como filho da
// sessão do Claude Code, e a ponte esperou 6,5 min até alguém matar o laço À MÃO na VPS (em 4 s a sessão fechou). Sem isso a atividade ficava presa.
// A régua: o último texto do assistente não tem ferramenta pendente nem pedida e o `result` não vem em `esperaMs` → os processos FILHOS da sessão
// do Claude Code (os shells em segundo plano e os filhos deles; a sessão em si fica) são encerrados; se ainda assim não fechar em `depoisDeDestravarMs`,
// a ponte corta a sessão e devolve o relato que já tem. Qualquer mensagem nova do SDK que mostre trabalho (ferramenta, resultado de ferramenta,
// outro texto) zera a conta: só o SILÊNCIO depois do texto final conta.
// Só o Linux tem a árvore por `/proc`: fora dele a lista vem vazia e só o teto de espera vale (a sessão é cortada do mesmo jeito).
// ---------------------------------------------------------------------------------------------------------------------

/** 75 s depois do texto final sem o `result`: o fim normal leva segundos (o gancho de parada roda um `git diff`), e a perda real foi de minutos. */
export const ESPERA_DO_FIM_DA_SESSAO_MS = 75_000
/** 45 s depois de matar os filhos: o caso real fechou em 4 s; o resto é folga para um gancho de parada lento. */
export const ESPERA_DEPOIS_DE_DESTRAVAR_MS = 45_000

/** Os processos da máquina como `{ pid, ppid, cmd }`; `[]` onde não há `/proc` (Windows, macOS). */
export function arvoreDeProcessosDoSistema() {
  if (process.platform !== 'linux') return []
  try {
    const saida = []
    for (const nome of readdirSync('/proc')) {
      if (!/^\d+$/.test(nome)) continue
      try {
        const stat = readFileSync(`/proc/${nome}/stat`, 'utf8')
        // `pid (comm) estado ppid ...`: o `comm` pode ter espaço e parêntese, então o corte é no ÚLTIMO `)`.
        const depois = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
        const ppid = Number(depois[1])
        let cmd = ''
        try {
          cmd = readFileSync(`/proc/${nome}/cmdline`, 'utf8').split('\u0000').join(' ').trim()
        } catch {
          // morreu no meio da leitura
        }
        saida.push({ pid: Number(nome), ppid, cmd: cmd || stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')')) })
      } catch {
        // o processo sumiu entre a listagem e a leitura
      }
    }
    return saida
  } catch {
    return []
  }
}

/** Todos os descendentes de `raiz` (filhos, netos...), cada um com a `profundidade` (1 = filho direto). Puro: serve ao teste com uma árvore falsa. */
export function descendentesDe(arvore, raiz) {
  const filhosDe = new Map()
  for (const p of arvore) {
    if (!filhosDe.has(p.ppid)) filhosDe.set(p.ppid, [])
    filhosDe.get(p.ppid).push(p)
  }
  const saida = []
  const visto = new Set([raiz])
  let fila = [{ pid: raiz, profundidade: 0 }]
  while (fila.length) {
    const proximos = []
    for (const { pid, profundidade } of fila) {
      for (const f of filhosDe.get(pid) ?? []) {
        if (visto.has(f.pid)) continue
        visto.add(f.pid)
        saida.push({ ...f, profundidade: profundidade + 1 })
        proximos.push({ pid: f.pid, profundidade: profundidade + 1 })
      }
    }
    fila = proximos
  }
  return saida
}

function matarDeVerdade(pids, sinal) {
  for (const pid of pids) {
    try {
      process.kill(pid, sinal)
    } catch {
      // já morreu
    }
  }
}

/**
 * O vigia da sessão que já entregou. A ponte chama `viu(msg, ferramentasPendentes)` a cada mensagem do SDK e `parar()` ao fim do laço.
 * O que toca o sistema (árvore de processos, matar, relógio) entra por parâmetro, para o teste exercitar sem processo de verdade.
 *  - `aoDestravar({ comandos, pids })`: os filhos foram encerrados (a lista pode vir vazia: nada para matar ou sem `/proc`).
 *  - `aoCortar({ comandos })`: nem assim o `result` veio; a ponte devolve o relato que já tem.
 */
export function criarVigiaDeSessaoParada({
  esperaMs = ESPERA_DO_FIM_DA_SESSAO_MS,
  depoisDeDestravarMs = ESPERA_DEPOIS_DE_DESTRAVAR_MS,
  raiz = process.pid,
  arvore = arvoreDeProcessosDoSistema,
  matar = matarDeVerdade,
  aoDestravar = () => {},
  aoCortar = () => {},
  agendar = setTimeout,
  cancelar = clearTimeout
} = {}) {
  let armado = false
  let temporizador = null
  let comandosMortos = []

  const limpar = () => {
    if (temporizador !== null) cancelar(temporizador)
    temporizador = null
  }
  const desarmar = () => {
    armado = false
    comandosMortos = []
    limpar()
  }
  /** Os filhos da sessão do Claude Code: a profundidade 1 é a própria sessão (fica), do 2 em diante são os shells e os filhos deles. */
  const filhosDaSessao = () => {
    try {
      return descendentesDe(arvore(), raiz).filter((p) => p.profundidade >= 2)
    } catch {
      return []
    }
  }
  const armar = () => {
    limpar()
    armado = true
    temporizador = agendar(() => {
      temporizador = null
      const alvos = filhosDaSessao()
      const pids = alvos.map((p) => p.pid)
      comandosMortos = alvos.map((p) => p.cmd.slice(0, 200))
      if (pids.length) {
        matar(pids, 'SIGTERM')
        // O laço que ignora o TERM (trap, subshell) não pode manter a sessão presa de novo.
        agendar(() => matar(pids, 'SIGKILL'), 3000)?.unref?.()
      }
      aoDestravar({ comandos: comandosMortos, pids })
      temporizador = agendar(() => {
        temporizador = null
        armado = false
        aoCortar({ comandos: comandosMortos })
      }, depoisDeDestravarMs)
    }, esperaMs)
  }

  return {
    viu(msg, ferramentasPendentes = 0) {
      if (msg?.type === 'result') return desarmar()
      if (msg?.type === 'assistant') {
        const blocos = Array.isArray(msg.message?.content) ? msg.message.content : []
        const temTexto = blocos.some((b) => b?.type === 'text' && typeof b.text === 'string' && b.text.trim())
        const temFerramenta = blocos.some((b) => b?.type === 'tool_use')
        if (temTexto && !temFerramenta && ferramentasPendentes === 0) return armar()
        return desarmar()
      }
      // O retorno de uma ferramenta é trabalho em curso; já outra mensagem de sistema (aviso de tarefa, de gancho) não diz que a sessão voltou ao
      // trabalho: se o texto final já estava esperando, a conta recomeça em vez de se perder.
      if (msg?.type === 'user') return desarmar()
      if (armado) armar()
    },
    /** Último recurso do corte: mata TUDO que a sessão abriu, inclusive o próprio Claude Code. */
    matarTudo() {
      try {
        matar(descendentesDe(arvore(), raiz).map((p) => p.pid), 'SIGKILL')
      } catch {
        // sem árvore: nada a fazer
      }
    },
    parar: desarmar
  }
}
