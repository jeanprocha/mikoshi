#!/usr/bin/env node
/**
 * Avisa, ao fim do implantador, quais chats de projeto (`mikoshi-conversa@<apelido>.service`) rodam código mais velho que o
 * da ponte. Só avisa: reiniciar chat com turno em andamento ou cartão pendente perde trabalho, e isso é decisão do Jean.
 *
 * Por que existe (medição de 21/11/2026): os quatro chats rodaram de 15/11 a 21/11 com o `conversa-projeto.mjs` de 15/11,
 * sem duas correções já implantadas (17/11 e 20/11), e o dono levou um cartão de permissão que já estava corrigido. Node não
 * recarrega módulo; o implantador troca o arquivo e o serviço longo segue com o antigo na memória.
 *
 * Uso: `node scripts/chats-com-codigo-antigo.mjs <pasta da ponte>`. Sai SEMPRE com 0: aviso nunca derruba implantação.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// `from './x'`, `export … from './x'` e `import('./x')` com literal; pacote (`node:fs`, `@anthropic-ai/…`) não casa.
const RE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\1/g

/** O arquivo e tudo que ele alcança por import relativo, sem sair da pasta dele (a "raiz" do fecho). */
export function fechoDeImports(raiz, { ler = (c) => readFileSync(c, 'utf8'), existe = existsSync } = {}) {
  const base = dirname(resolve(raiz))
  const vistos = new Set()
  const fila = [resolve(raiz)]
  while (fila.length) {
    const atual = fila.pop()
    if (vistos.has(atual) || !existe(atual)) continue
    vistos.add(atual)
    let texto = ''
    try {
      texto = ler(atual)
    } catch {
      continue
    }
    for (const m of texto.matchAll(RE_IMPORT)) {
      const alvo = resolve(dirname(atual), m[2])
      if (alvo !== base && !alvo.startsWith(base + sep)) continue
      // import sem extensão: o Node ESM exige, mas o texto pode citar assim; tenta as formas comuns
      for (const c of [alvo, alvo + '.mjs', alvo + '.js']) {
        if (c !== base && existe(c)) {
          fila.push(c)
          break
        }
      }
    }
  }
  return [...vistos]
}

/** Para cada serviço que subiu ANTES do arquivo mais novo: o serviço e esse arquivo. */
export function chatsAtrasados({ arquivos, servicos }) {
  const validos = (arquivos ?? []).filter((a) => Number.isFinite(a.mtimeMs))
  if (!validos.length) return []
  const novo = validos.reduce((a, b) => (b.mtimeMs > a.mtimeMs ? b : a))
  return (servicos ?? [])
    .filter((s) => Number.isFinite(s.desdeMs) && s.desdeMs < novo.mtimeMs)
    .map((s) => ({ unidade: s.unidade, desdeMs: s.desdeMs, arquivo: novo.caminho, mtimeMs: novo.mtimeMs }))
}

// systemd imprime `Sun 2026-11-15 23:21:05 UTC` (a sigla do fuso é a da máquina: `-03` aqui, por exemplo). Pedimos TZ=UTC
// ao systemctl, mas lemos o fuso do texto mesmo assim, para não errar horas se o ambiente ignorar a variável.
export function milissegundosDoSystemd(texto) {
  const m = String(texto ?? '').trim().match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})(?:\s+(\S+))?$/)
  if (!m) return NaN
  const [, a, mes, d, h, mi, s, fuso] = m
  let desvioMin = 0
  const f = fuso && fuso.match(/^([+-])(\d{2}):?(\d{2})?$/)
  if (f) desvioMin = (f[1] === '-' ? -1 : 1) * (Number(f[2]) * 60 + Number(f[3] ?? 0))
  return Date.UTC(Number(a), Number(mes) - 1, Number(d), Number(h), Number(mi), Number(s)) - desvioMin * 60000
}

const executarPadrao = (cmd, args) =>
  execFileSync(cmd, args, { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, TZ: 'UTC' } })

/** As unidades `mikoshi-conversa@*.service` em execução e a hora em que cada uma ficou ativa. Erro qualquer → []. */
export function servicosDoChat({ executar = executarPadrao } = {}) {
  try {
    const lista = executar('systemctl', ['--user', 'list-units', '--type=service', '--state=running', '--no-legend', '--plain', 'mikoshi-conversa@*'])
    const unidades = String(lista)
      .split('\n')
      .map((l) => l.trim().split(/\s+/)[0])
      .filter((u) => /^mikoshi-conversa@.+\.service$/.test(u ?? ''))
    return unidades.map((unidade) => {
      let desdeMs = NaN
      try {
        desdeMs = milissegundosDoSystemd(executar('systemctl', ['--user', 'show', unidade, '-p', 'ActiveEnterTimestamp', '--value']))
      } catch {
        /* sem data: chatsAtrasados ignora */
      }
      return { unidade, desdeMs }
    })
  } catch {
    return []
  }
}

const utc = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + 'Z'

export function textoDoAviso(atrasados) {
  if (!atrasados?.length) return ''
  const linhas = [`== ATENÇÃO: ${atrasados.length} chat(s) rodam código anterior ao da ponte (o implantador não reinicia chat)`]
  for (const a of atrasados) {
    const nome = String(a.arquivo).split(/[\\/]/).pop()
    linhas.push(`  ${a.unidade}: no ar desde ${utc(a.desdeMs)}; ${nome} é de ${utc(a.mtimeMs)}`)
  }
  linhas.push(
    '  Para valer, com o ok do Jean e o chat PARADO (último evento "turno-fim" em sessoes/cp-<apelido>.jsonl, sem .pergunta nem .pedido pendente): systemctl --user restart <unidade>'
  )
  return linhas.join('\n')
}

function principal() {
  try {
    const pasta = resolve(process.argv[2] ?? '.')
    const entrada = join(pasta, 'conversa-projeto.mjs')
    if (!existsSync(entrada)) return
    const caminhos = fechoDeImports(entrada)
    const lancador = join(pasta, 'rodar-conversa.sh')
    if (existsSync(lancador) && !caminhos.includes(lancador)) caminhos.push(lancador)
    const arquivos = caminhos.map((caminho) => ({ caminho, mtimeMs: statSync(caminho).mtimeMs }))
    const texto = textoDoAviso(chatsAtrasados({ arquivos, servicos: servicosDoChat() }))
    if (texto) console.log(texto)
  } catch {
    /* aviso nunca derruba implantação */
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal()
