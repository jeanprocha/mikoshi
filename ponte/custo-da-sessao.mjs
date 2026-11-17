/**
 * O custo de UMA chamada, a partir do `total_cost_usd` do SDK (rodada 9 da REIN, 16/11, item 9).
 *
 * Por que existe: desde o SDK 0.3.277 (Claude Code 2.1.277) o `total_cost_usd` de uma sessão RETOMADA (`resume`) ou bifurcada (`forkSession`) já traz o
 * gasto de antes; a documentação do SDK diz que somar os resultados conta o gasto restaurado em dobro. A ponte somava: o dev que voltava na mesma sessão
 * (dúvida respondida, volta da verificação, ajuste) e toda perna retomada do condutor (techlead depois da triagem, fechamento) entravam duas vezes. Na
 * rodada 9 a medição dava "devs US$ 1,93" contra cerca de US$ 1,05 de gasto real. O custo da chamada é o total dela MENOS o último total visto da mesma
 * sessão; antes da 0.3.277 o total já era só da chamada.
 *
 * O último total vive em disco (`<pasta de sessões>/.custo-por-sessao.json`): o dev retomado e a perna retomada nascem em processo novo.
 * Só Node: este arquivo vai solto para a ponte, junto dos outros `ponte/*.mjs`.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** A partir desta versão do SDK (do pacote `@anthropic-ai/claude-agent-sdk`) o total da sessão retomada é acumulado. */
export const PRIMEIRA_VERSAO_ACUMULADA = [0, 3, 277]

const MAXIMO_DE_SESSOES_LEMBRADAS = 300

/** `0.3.319` → `[0, 3, 319]`; texto que não é versão → `null`. */
export function versaoEmPartes(texto) {
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)/.exec(String(texto ?? ''))
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** A versão instalada do SDK é a do total acumulado? Sem versão legível, vale o modo acumulado (a ponte instala a versão atual do pacote). */
export function sdkSomaOTotalDaSessao(versao) {
  const v = versaoEmPartes(versao)
  if (!v) return true
  for (let i = 0; i < 3; i++) {
    if (v[i] !== PRIMEIRA_VERSAO_ACUMULADA[i]) return v[i] > PRIMEIRA_VERSAO_ACUMULADA[i]
  }
  return true
}

/** A versão do SDK instalada ao lado desta ponte (`node_modules`), ou `null`. `MIKOSHI_SDK_VERSAO` a força (teste, ou máquina com outra instalação). */
export function versaoDoSdkInstalado(pastaDaPonte = dirname(fileURLToPath(import.meta.url))) {
  if (process.env.MIKOSHI_SDK_VERSAO) return process.env.MIKOSHI_SDK_VERSAO
  try {
    const caminho = join(pastaDaPonte, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json')
    return existsSync(caminho) ? (JSON.parse(readFileSync(caminho, 'utf8')).version ?? null) : null
  } catch {
    return null
  }
}

const arredondar = (n) => Math.round(n * 1e6) / 1e6

/**
 * O medidor: `custoDaChamada(sessionId, total, subtype)` devolve `{ custo, bruto, aviso? }`.
 * - modo antigo (SDK < 0.3.277): o total já é o da chamada;
 * - modo acumulado: `custo = total − último total da sessão`, nunca negativo. Total MENOR que o último (resultado de falha que veio zerado, ou total não
 *   salvo por queda do processo) vale inteiro como custo da chamada, com `aviso`; um total de 0 não baixa a memória (o próximo não contaria em dobro);
 * - `error_during_execution` não atualiza o último total (o resultado de uma execução que falhou não é um total confiável), salvo quando
 *   quem chama diz `{ interrompidaDeProposito: true }`: a perna que a ponte cortou para trocar de papel terminou bem, e o total dela vale.
 * `herdar(de, para)`: a sessão bifurcada nasce com o gasto da original, que não é custo dela.
 */
export function criarMedidorDeCusto({ arquivo, acumulado = true } = {}) {
  // Sem `arquivo` (teste, ou ponte sem pasta de sessões) vale a memória do processo. COM arquivo, nada fica em cache: a ponte da Arquiteta vive a atividade
  // inteira e o dev é um processo novo a cada execução; um mapa lido uma vez e regravado inteiro apagaria o que o outro processo gravou no meio.
  let memoria = {}
  const ler = () => {
    if (!arquivo) return memoria
    try {
      if (existsSync(arquivo)) {
        const j = JSON.parse(readFileSync(arquivo, 'utf8'))
        if (j && typeof j === 'object' && !Array.isArray(j)) return j
      }
    } catch {
      // arquivo ilegível: recomeça vazio
    }
    return {}
  }
  /** Ler, mesclar, gravar: relê o arquivo na hora, muda SÓ a chave da sessão e grava por temporário + rename. */
  const registrar = (chave, valor) => {
    const m = ler()
    m[chave] = valor
    const chaves = Object.keys(m)
    if (chaves.length > MAXIMO_DE_SESSOES_LEMBRADAS) {
      for (const k of chaves.sort((a, b) => String(m[a]?.em ?? '').localeCompare(String(m[b]?.em ?? ''))).slice(0, chaves.length - MAXIMO_DE_SESSOES_LEMBRADAS)) delete m[k]
    }
    if (!arquivo) {
      memoria = m
      return
    }
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      const tmp = `${arquivo}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(m), 'utf8')
      renameSync(tmp, arquivo)
    } catch {
      // só memória da plataforma: sem gravar, a próxima chamada em outro processo conta o acumulado uma vez a mais
    }
  }
  return {
    acumulado,
    ultimoTotal(sessionId) {
      const t = ler()[sessionId]?.total
      return typeof t === 'number' ? t : 0
    },
    herdar(deSessionId, paraSessionId) {
      if (!deSessionId || !paraSessionId || deSessionId === paraSessionId) return
      const m = ler()
      if (m[deSessionId] && !m[paraSessionId]) registrar(paraSessionId, { total: m[deSessionId].total, em: new Date().toISOString() })
    },
    custoDaChamada(sessionId, total, subtype, opcoes = {}) {
      const bruto = typeof total === 'number' && Number.isFinite(total) && total > 0 ? total : 0
      if (!acumulado) return { custo: arredondar(bruto), bruto: arredondar(bruto) }
      const chave = sessionId || ''
      const ultimo = chave ? this.ultimoTotal(chave) : 0
      let custo
      let aviso
      if (bruto >= ultimo) custo = bruto - ultimo
      else {
        custo = bruto
        aviso = `o total da sessão (US$ ${arredondar(bruto)}) veio MENOR que o último visto (US$ ${arredondar(ultimo)}): vale como custo da chamada`
      }
      // Total menor que o último: a memória acompanha o novo valor (a sessão voltou a um total salvo anterior); só o 0 não a derruba.
      // 17/11 (REIN, Web por base): a perna que a PONTE interrompe de propósito (a troca de papel no ok de um cartão) também sai como
      // `error_during_execution`, e o total dela não era lembrado. A perna seguinte da MESMA sessão (o fechamento que retoma a sessão do
      // plano) pagava a anterior de novo: marcou US$ 2,52 quando custou 0,78. Com `interrompidaDeProposito` o total vale como o de um
      // sucesso; a falha de verdade continua sem atualizar a memória.
      const confiavel = subtype !== 'error_during_execution' || opcoes.interrompidaDeProposito === true
      if (chave && confiavel && bruto > 0) registrar(chave, { total: bruto, em: new Date().toISOString() })
      return { custo: arredondar(custo), bruto: arredondar(bruto), ...(aviso ? { aviso } : {}) }
    }
  }
}

/**
 * 17/11 (REIN, Api por base): a condução de cada papel é ESTIMADA mensagem a mensagem, pelo `usage` que o SDK entrega junto da mensagem,
 * e esse `usage` traz a saída do COMEÇO dela: a PO escreveu 9,5 mil caracteres e somou 64 tokens de saída; o revisor, cujo custo real
 * vem do resultado da sessão, foi estimado em US$ 0,47 e custou 0,82; o `turno-fim` da Arquiteta marcou US$ 6,25 com a atividade
 * fechando em 4,00. No fim de cada chamada o SDK devolve o custo REAL (`total_cost_usd`): a diferença para a soma das estimativas
 * daquela chamada entra na conta do papel.
 *
 * Só para CIMA: a soma por papel é o piso da condução da atividade (`conducaoDaAtividade`, atividades.ts) e nunca diminui; quando a
 * estimativa passou do real (preço de tabela acima do cobrado), fica como está. Devolve o ajuste a somar, ou 0. Pura.
 */
export function ajusteDaConducao(estimadoUsd, realUsd) {
  if (!Number.isFinite(estimadoUsd) || !Number.isFinite(realUsd) || realUsd <= 0) return 0
  const ajuste = realUsd - Math.max(0, estimadoUsd)
  return ajuste > 0.0005 ? arredondar(ajuste) : 0
}

/** O medidor desta ponte: o arquivo mora na pasta de sessões; o modo vem da versão instalada do SDK. */
export function medidorDaPonte(pastaDeSessoes, versao = versaoDoSdkInstalado()) {
  return criarMedidorDeCusto({ ...(pastaDeSessoes ? { arquivo: join(pastaDeSessoes, '.custo-por-sessao.json') } : {}), acumulado: sdkSomaOTotalDaSessao(versao) })
}
