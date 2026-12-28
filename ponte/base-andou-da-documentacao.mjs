#!/usr/bin/env node
/**
 * O OLHAR DE HORA EM HORA da documentação (22/12/2026): percorre os projetos da Mikoshi e, em cada um que ligou a chave `documentacaoPorPassada`,
 * pergunta à passada (`baseAndou`, em `ponte/passada-de-documentacao.mjs`) se a base de algum repositório andou desde a marca. Andou e sem fila:
 * enfileira um item `base-andou` e roda o corredor.
 *
 * Por que existe: commit de outra equipe (ou merge fora da Mikoshi) só era visto na passada da próxima atividade, que pode demorar dias; até lá a
 * base de conhecimento descrevia código que já mudou. Quem dispara é `mikoshi-base-andou-da-documentacao.timer` (de hora em hora, minuto 17).
 *
 * O corredor roda NA PRÓPRIA execução (`await`), não por processo solto: o systemd mata os filhos de um serviço `oneshot` quando ele termina, e a
 * passada morreria no meio. Um projeto por vez; a falha de um nunca derruba os outros (vai para a linha dele, e a saída sai 1 no fim).
 * Sem `--aplicar` é ENSAIO: diz o que faria; o `git fetch` só atualiza o próprio clone, e nada é enfileirado nem rodado.
 *
 *   node base-andou-da-documentacao.mjs [--aplicar] [--home <pasta>]
 * Uma linha JSON por projeto com a chave ligada. Saída 0 se deu certo (ou ensaio), 1 se algum projeto falhou, 2 se faltou ou sobrou argumento.
 *
 * Importar este arquivo não faz nada (o implantador faz `import()` de verdade); o principal só roda quando ele é executado direto, e tudo o
 * que toca a máquina entra por `deps` para a suíte provar a regra sem modelo.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { caminhoDosProjetos } from './chave-da-sessao.mjs'

/** `--aplicar` e `--home <pasta>`. Argumento torto devolve `erro` e nada roda. */
export function lerArgumentos(argv, env = process.env) {
  const r = { aplicar: false, home: env.MIKOSHI_HOME || homedir() }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--aplicar') r.aplicar = true
    else if (a === '--home') {
      const v = argv[++i]
      if (v === undefined) return { erro: '--home: falta o valor' }
      r.home = v
    } else return { erro: `argumento desconhecido: ${String(a).slice(0, 40)}` }
  }
  return r
}

/** Os projetos de `projetos.json` (a mesma leitura do conector e das tasks): `[{ apelido, pasta }]`. Arquivo ausente ou ruim = nenhum. */
export function projetosDaPlataforma(home) {
  try {
    const lista = JSON.parse(readFileSync(caminhoDosProjetos(home), 'utf8'))
    return (Array.isArray(lista) ? lista : [])
      .filter((p) => p && typeof p.apelido === 'string' && p.apelido)
      .map((p) => ({ apelido: p.apelido, pasta: typeof p.pasta === 'string' ? p.pasta : null }))
  } catch {
    return []
  }
}

/** Quantas vezes, no máximo, o corredor roda por projeto numa execução: cobre o que chega durante a passada sem virar laço. */
export const VOLTAS_DO_CONDUTOR = 3

const pontas = (c) => (c?.andou ?? []).map((x) => `${x.repositorio}@${x.ponta}`)

/**
 * Roda o corredor e, antes de sair, olha de novo: merge (ou registro que pediu o disparo) que chega durante uma passada não dispara outra, porque a
 * unidade já está rodando. Só há outra volta com novidade (ponta que nenhuma volta viu, ou item na fila): passada que falha também deixa a marca
 * para trás, e repetir a mesma ponta gastaria o freio de 3 tentativas numa execução só. Devolve `{ corredor, checagens }`.
 */
async function rodarAteAlcancar({ home, apelido, primeira }, deps) {
  const soma = { ok: true, voltas: 0, passadas: 0, custoUsd: 0 }
  const vistas = new Set()
  const checagens = [primeira]
  let atual = primeira
  for (;;) {
    for (const p of pontas(atual)) vistas.add(p)
    const r = await deps.rodar({ home, apelido })
    soma.voltas++
    soma.ok = r?.ok !== false
    soma.passadas += r?.passadas ?? 0
    soma.custoUsd = Math.round((soma.custoUsd + (r?.custoUsd ?? 0)) * 1e6) / 1e6
    if (r?.ocupada) soma.ocupada = true
    if (r?.erro) soma.erro = String(r.erro).slice(0, 300)
    if (!soma.ok || soma.ocupada || soma.voltas >= VOLTAS_DO_CONDUTOR) break
    // Em ensaio primeiro: não enfileira nem conta tentativa no freio.
    const previa = deps.conferir({ home, apelido, aplicar: false })
    if (!previa?.filaParada && !pontas(previa).some((p) => !vistas.has(p))) break
    atual = deps.conferir({ home, apelido, aplicar: true })
    checagens.push(atual)
    if (!(atual?.enfileirado || atual?.filaParada)) break
  }
  return { corredor: soma, checagens }
}

/**
 * O ciclo. `deps`: `projetos(home)`, `ligada(home, apelido, pasta)`, `conferir({ home, apelido, aplicar })` (a `baseAndou`), `rodar({ home, apelido })`
 * (async, o corredor) e `escrever(linha)`. Devolve `{ ok, aplicado, projetos: [linha] }`; cada linha também vai a `escrever`, assim que o projeto
 * termina (o journal mostra o andamento de um corredor longo). Sem `aplicar`, `rodar` nunca é chamada.
 */
export async function rodarBaseAndou({ home, aplicar = false }, deps) {
  const saida = { ok: true, aplicado: aplicar, projetos: [] }
  const registrar = (linha) => {
    saida.projetos.push(linha)
    deps.escrever?.(linha)
  }
  for (const p of deps.projetos(home)) {
    let ligada = false
    try {
      ligada = deps.ligada(home, p.apelido, p.pasta) === true
    } catch {
      ligada = false
    }
    if (!ligada) continue
    try {
      const c = deps.conferir({ home, apelido: p.apelido, aplicar })
      const linha = {
        apelido: p.apelido,
        ok: c?.ok !== false,
        andou: (c?.andou ?? []).map((x) => x.repositorio),
        semMarca: c?.semMarca ?? [],
        falhas: c?.falhas ?? [],
        enfileirado: c?.enfileirado === true,
        ...(c?.parados?.length ? { parados: c.parados } : {}),
        ...(c?.filaParada ? { filaParada: true } : {}),
        ...(c?.motivo ? { motivo: c.motivo } : {}),
        ...(c?.erro ? { erro: String(c.erro).slice(0, 300) } : {})
      }
      // A revisão de hora em hora (28/12) é pedida só daqui, depois da conferência; quem diz se esta execução é a da hora é `deps.revisar`.
      let revisao = null
      if (aplicar && deps.revisar) {
        try {
          revisao = deps.revisar({ home, apelido: p.apelido })
        } catch (e) {
          revisao = { ok: false, enfileirado: false, erro: String(e?.message ?? e).slice(0, 300) }
        }
        linha.revisao = revisao?.enfileirado
          ? 'enfileirada'
          : (revisao?.motivo ?? revisao?.erro ?? null)
        if (revisao?.ok === false) linha.ok = false
      }
      // Também roda quando há item na fila sem passada rodando: é o que destrava a fila de um corredor que caiu.
      if (aplicar && (c?.enfileirado || c?.filaParada || revisao?.enfileirado)) {
        const { corredor, checagens } = await rodarAteAlcancar(
          { home, apelido: p.apelido, primeira: c },
          deps
        )
        linha.corredor = corredor
        linha.andou = [
          ...new Set(checagens.flatMap((x) => (x?.andou ?? []).map((y) => y.repositorio)))
        ]
        linha.enfileirado = checagens.some((x) => x?.enfileirado === true)
        if (!corredor.ok || checagens.some((x) => x?.ok === false)) linha.ok = false
      }
      if (!linha.ok) saida.ok = false
      registrar(linha)
    } catch (e) {
      saida.ok = false
      registrar({ apelido: p.apelido, ok: false, erro: String(e?.message ?? e).slice(0, 300) })
    }
  }
  return saida
}

export const TIMER_DA_HORA = 'mikoshi-base-andou-da-documentacao.timer'

/**
 * Esta execução é a de HORA EM HORA? O registro de um trabalho dispara a mesma unidade (`disparo-da-passada.mjs`), e a revisão é só da hora. Vale o
 * último disparo do temporizador: a partir de 2 min antes de este processo começar (ou durante ele). `TZ=UTC` porque o `systemctl` escreve a data
 * no fuso de quem pergunta. Sem resposta = não é (a revisão à mão é o comando `revisar`).
 */
export function disparadoPeloTemporizador({
  inicio = Date.now() - process.uptime() * 1000,
  execFn = execFileSync
} = {}) {
  try {
    const saida = execFn(
      'systemctl',
      ['--user', 'show', TIMER_DA_HORA, '--property=LastTriggerUSec', '--value'],
      {
        encoding: 'utf8',
        timeout: 5_000,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' }
      }
    )
    const m = /(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)? UTC/.exec(String(saida))
    return Boolean(m) && Date.parse(`${m[1]}T${m[2]}Z`) >= inicio - 120_000
  } catch {
    return false
  }
}

/** As dependências de verdade. A passada (e o SDK dela) é carregada na hora: o `baseAndou` mora nela. */
async function depsReais() {
  const passada = await import('./passada-de-documentacao.mjs')
  return {
    projetos: projetosDaPlataforma,
    ligada: (home, apelido, pasta) => passada.documentacaoPorPassada(home, apelido, pasta),
    conferir: ({ home, apelido, aplicar }) =>
      passada.baseAndou({ home, apelido, enfileirarSe: aplicar }),
    rodar: ({ home, apelido }) => passada.rodarCorredor({ home, apelido }),
    revisar: ({ home, apelido }) =>
      disparadoPeloTemporizador()
        ? passada.enfileirarRevisao({ home, apelido })
        : { ok: true, enfileirado: false, motivo: 'não foi o temporizador de hora em hora' },
    escrever: (linha) => console.log(JSON.stringify(linha))
  }
}

async function principal() {
  const o = lerArgumentos(process.argv.slice(2))
  if (o.erro) {
    console.log(JSON.stringify({ ok: false, erro: o.erro }))
    process.exit(2)
  }
  const r = await rodarBaseAndou(o, await depsReais())
  // Sem nenhum projeto com a chave, uma linha só para o journal não ficar mudo.
  if (!r.projetos.length)
    console.log(JSON.stringify({ ok: true, aplicado: o.aplicar, projetos: 0 }))
  process.exit(r.ok ? 0 : 1)
}

let rodandoDireto = false
try {
  rodandoDireto =
    Boolean(process.argv[1]) &&
    import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
} catch {
  /* sem argv[1]: é importação */
}
if (rodandoDireto)
  principal().catch((e) => {
    console.log(JSON.stringify({ ok: false, erro: String(e?.message ?? e).slice(0, 300) }))
    process.exit(1)
  })
