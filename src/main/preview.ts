/**
 * O preview da atividade (docs/PLANO-PREVIEW-DA-ATIVIDADE.md): antes do pedido
 * de ok do merge, a ponte sobe o sistema buildado nas branches da atividade e
 * põe o link no cartão, para o Jean seguir o roteiro de teste. Quem sobe é a
 * ponte, nunca a sessão: o envelope não precisa liberar servidor nenhum.
 *
 * O projeto declara o comando em `<.IA>/environment/preview.json`
 * (`{ "repositorio": "Ctrle7Web", "comando": "npm run preview:atividade" }`).
 * O contrato do comando: lê `PREVIEW_BASE`, `PREVIEW_ORIGEM`, `PREVIEW_TTL_MIN`
 * e `PREVIEW_BRANCH_<REPO>`; imprime uma linha `MIKOSHI-PREVIEW {json}` quando
 * fica pronto e segue de pé até SIGTERM (ou o próprio prazo). O registro vivo é
 * o `preview.json` da pasta da atividade — a plataforma lê dele as rotas.
 */
import { spawn, execFileSync } from 'child_process'
import { closeSync, existsSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { pastaIA } from './pastaIA'

export type ConfigPreview = { repositorio?: string; comando: string; ttlMin?: number }

export type RotaDoPreview = { prefixo: string; porta?: number; pasta?: string }

export type PreviewVivo = {
  pid: number
  base: string
  url: string
  rotas: RotaDoPreview[]
  entrada?: string
  refs: Record<string, string>
  subiuEm: string
  ttlMin: number
  log: string
}

const ARQUIVO = 'preview.json'
const LOG = 'preview.log'
const MARCA = 'MIKOSHI-PREVIEW '
/** A origem que o navegador do Jean vê: a plataforma, pelo túnel. */
const ORIGEM_PADRAO = 'http://127.0.0.1:47840'
const TTL_PADRAO_MIN = 24 * 60

export function lerConfigPreview(pastaProjeto: string): ConfigPreview | null {
  const arquivo = join(pastaIA(pastaProjeto), 'environment', ARQUIVO)
  if (!existsSync(arquivo)) return null
  const bruto = JSON.parse(readFileSync(arquivo, 'utf8')) as Partial<ConfigPreview>
  if (typeof bruto.comando !== 'string' || !bruto.comando.trim()) throw new Error(`${arquivo}: falta "comando"`)
  return { comando: bruto.comando, ...(typeof bruto.repositorio === 'string' ? { repositorio: bruto.repositorio } : {}), ...(typeof bruto.ttlMin === 'number' ? { ttlMin: bruto.ttlMin } : {}) }
}

/** `PREVIEW_BRANCH_CTRLE7WEB` para o repositório `Ctrle7Web`. */
export function variavelDaBranch(repo: string): string {
  return `PREVIEW_BRANCH_${repo.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
}

export function lerPreviewVivo(pastaAtividade: string): PreviewVivo | null {
  try {
    return JSON.parse(readFileSync(join(pastaAtividade, ARQUIVO), 'utf8')) as PreviewVivo
  } catch {
    return null
  }
}

function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/**
 * Derruba o processo do preview e a árvore dele. No Linux o comando roda num
 * grupo próprio (`detached`), e o SIGTERM vai ao grupo: o script derruba o
 * contêiner e o build sozinho. Passado o prazo, SIGKILL — o que sobrar fica
 * registrado no log. No Windows (só nos testes) não há grupo: `taskkill /T`.
 */
async function matarArvore(pid: number, prazoMs: number, log?: string): Promise<void> {
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      /* já tinha saído */
    }
    return
  }
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    return
  }
  const fim = Date.now() + prazoMs
  while (Date.now() < fim) {
    try {
      process.kill(-pid, 0)
    } catch {
      return
    }
    await esperar(500)
  }
  try {
    process.kill(-pid, 'SIGKILL')
    if (log) writeFileSync(log, `\n[ponte] o preview não saiu em ${Math.round(prazoMs / 1000)} s depois do SIGTERM: SIGKILL no grupo — confira se sobrou contêiner\n`, { flag: 'a' })
  } catch {
    /* saiu no último instante */
  }
}

/** Derruba o preview desta atividade, se houver, e apaga o registro. */
export async function derrubarPreview(pastaAtividade: string, prazoMs = 90_000): Promise<boolean> {
  const p = lerPreviewVivo(pastaAtividade)
  if (!p) return false
  await matarArvore(p.pid, prazoMs, p.log)
  rmSync(join(pastaAtividade, ARQUIVO), { force: true })
  return true
}

/**
 * Derruba os previews que sobraram de outra sessão da ponte (um gate que ninguém
 * mais espera) — só os das atividades deste projeto, cuja pasta começa pelo
 * apelido. Um por projeto: subir outro também passa por aqui.
 */
export async function varrerPreviews(pastaAtividades: string, apelido: string): Promise<string[]> {
  if (!existsSync(pastaAtividades)) return []
  const derrubados: string[] = []
  for (const nome of readdirSync(pastaAtividades)) {
    if (!nome.startsWith(`${apelido}-`)) continue
    if (await derrubarPreview(join(pastaAtividades, nome))) derrubados.push(nome)
  }
  return derrubados
}

/**
 * Sobe o preview e espera a linha `MIKOSHI-PREVIEW`. Nunca lança: o merge não
 * depende do preview — se ele não sobe, o cartão diz o motivo em uma linha.
 */
export async function subirPreview(args: {
  config: ConfigPreview
  cwd: string
  pastaAtividade: string
  slug: string
  refs: Record<string, string>
  origem?: string
  prazoMs?: number
}): Promise<{ ok: true; preview: PreviewVivo } | { ok: false; motivo: string }> {
  const origem = (args.origem ?? process.env.MIKOSHI_PREVIEW_ORIGEM ?? ORIGEM_PADRAO).replace(/\/$/, '')
  const base = `/preview/${args.slug}/`
  const ttlMin = args.config.ttlMin ?? TTL_PADRAO_MIN
  const log = join(args.pastaAtividade, LOG)
  writeFileSync(log, `[ponte] ${new Date().toISOString()} — ${args.config.comando} (em ${args.cwd})\n`, 'utf8')
  const fd = openSync(log, 'a')
  const env: NodeJS.ProcessEnv = { ...process.env, PREVIEW_BASE: base, PREVIEW_ORIGEM: origem, PREVIEW_TTL_MIN: String(ttlMin) }
  for (const [repo, ref] of Object.entries(args.refs)) env[variavelDaBranch(repo)] = ref
  let saiu: number | null = null
  let filho: ReturnType<typeof spawn>
  try {
    filho = spawn(args.config.comando, { cwd: args.cwd, shell: true, detached: process.platform !== 'win32', stdio: ['ignore', fd, fd], env, windowsHide: true })
  } catch (err) {
    closeSync(fd)
    return { ok: false, motivo: `o comando não começou: ${String(err)}` }
  } finally {
    // O filho já herdou o descritor; a ponte não escreve mais nele.
    try {
      closeSync(fd)
    } catch {
      /* já fechado no catch */
    }
  }
  filho.on('exit', (codigo) => (saiu = codigo ?? -1))
  filho.on('error', () => (saiu = -1))
  filho.unref()
  const pid = filho.pid
  if (!pid) return { ok: false, motivo: 'o comando não começou (sem pid)' }

  const fim = Date.now() + (args.prazoMs ?? 10 * 60_000)
  while (Date.now() < fim) {
    const linha = readFileSync(log, 'utf8')
      .split('\n')
      .find((l) => l.startsWith(MARCA))
    if (linha) {
      try {
        const pronto = JSON.parse(linha.slice(MARCA.length)) as { rotas?: RotaDoPreview[]; entrada?: string }
        if (!Array.isArray(pronto.rotas) || !pronto.rotas.length) throw new Error('sem "rotas"')
        const preview: PreviewVivo = {
          pid,
          base,
          url: `${origem}${base}${pronto.entrada ?? ''}`,
          rotas: pronto.rotas,
          ...(pronto.entrada ? { entrada: pronto.entrada } : {}),
          refs: args.refs,
          subiuEm: new Date().toISOString(),
          ttlMin,
          log
        }
        writeFileSync(join(args.pastaAtividade, ARQUIVO), JSON.stringify(preview, null, 2), 'utf8')
        return { ok: true, preview }
      } catch (err) {
        await matarArvore(pid, 30_000, log)
        return { ok: false, motivo: `a linha MIKOSHI-PREVIEW não é um JSON válido (${String(err)})` }
      }
    }
    if (saiu !== null || !vivo(pid)) {
      const fimDoLog = readFileSync(log, 'utf8').trim().split('\n').slice(-2).join(' · ')
      return { ok: false, motivo: `o comando saiu (código ${saiu ?? '?'}) antes de ficar pronto: ${fimDoLog.slice(0, 300)}` }
    }
    await esperar(500)
  }
  await matarArvore(pid, 30_000, log)
  return { ok: false, motivo: `não ficou pronto em ${Math.round((args.prazoMs ?? 600_000) / 60_000)} min` }
}
