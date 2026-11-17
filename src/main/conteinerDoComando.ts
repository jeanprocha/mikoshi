/**
 * O contêiner de um comando cortado no teto (ou cancelado) NÃO morre com o comando (17/11, medido na VPS).
 *
 * Os comandos de teste da ficha têm a forma `docker run --rm -u 1000:1000 … imagem php artisan test`, rodados por
 * `execFile('/bin/sh', ['-c', comando], { timeout, signal })`. No corte, o Node manda SIGTERM ao `sh`/cliente do docker, mas o contêiner é
 * filho do dockerd (o `php` é o PID 1 e ignora SIGTERM): com um contêiner que só dorme, o callback voltou aos 6016 ms com
 * `killed=true signal=SIGTERM` e 3 s depois o `docker ps` ainda mostrava `Up 8 seconds`; o aborto por `AbortSignal` deu o mesmo. Numa atividade
 * real de 16/11 as verificações cortadas aos 120 s e uma suíte cortada aos 20 min seguiram rodando escondidas nos 2 processadores da VPS, e
 * tudo o que veio depois ficou 4 a 5 vezes mais lento (`pint --test` de 25 s para 118 s). O cancelamento da suíte da árvore tinha o mesmo furo.
 *
 * A saída: o docker grava o id do contêiner num `--cidfile` assim que o cria; no corte lemos esse arquivo e rodamos `docker kill <id>`.
 * Só o cidfile (sem `--init` ou outra mudança no comando da ficha).
 *
 * O mesmo `docker run` leva o rótulo `mikoshi.plataforma=1`: o cidfile só cobre o corte DESTE comando; o contêiner que sobrar por qualquer outro motivo (a ponte
 * reiniciou antes do kill, o processo morreu no meio) é reconhecido depois pelo rótulo, e `varreduraDeSobras.ts` o mata ao concluir, cancelar ou abrir a atividade seguinte.
 */
import { execFile } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const UM_DOCKER_RUN = /\bdocker run /g

/** O rótulo que todo contêiner criado por comando da plataforma leva (lido por `varreduraDeSobras.ts`). */
export const ROTULO_DA_PLATAFORMA = 'mikoshi.plataforma'
export const VALOR_DO_ROTULO = '1'

/**
 * Pura: insere `--cidfile <caminho> --label mikoshi.plataforma=1` logo depois de `docker run`, SÓ quando há exatamente UMA ocorrência de `docker run ` e o comando ainda não
 * traz `--cidfile`. Com zero, com duas ou mais (não dá para saber qual contêiner é o que estourou) ou com cidfile próprio, devolve `null`.
 */
export function inserirCidfile(comando: string, caminho: string): string | null {
  if (/--cidfile\b/.test(comando)) return null
  if ((comando.match(UM_DOCKER_RUN) ?? []).length !== 1) return null
  // Sem aspas quando o caminho é "seguro" (o normal: `/tmp/mikoshi-cid-XXXX/cid`; o `execFile` do Node ainda reescapa aspas ao chamar o `cmd`).
  // Com espaço ou outro caractere especial: aspas duplas no Windows (cmd), simples no resto.
  const seguro = process.platform === 'win32' ? /^[\w@%+=:,./\\-]+$/ : /^[\w@%+=:,./-]+$/
  const arg = seguro.test(caminho) ? caminho : process.platform === 'win32' ? `"${caminho}"` : `'${caminho}'`
  return comando.replace(UM_DOCKER_RUN, () => `docker run --cidfile ${arg} --label ${ROTULO_DA_PLATAFORMA}=${VALOR_DO_ROTULO} `)
}

export type ComandoPreparado = {
  comando: string
  /** Caminho do cidfile que o docker vai criar (NÃO existe antes: o docker recusa cidfile já existente). `undefined` = comando sem docker run. */
  cidfile?: string
  /** O diretório temporário que guarda o cidfile; `liberarConteiner` o apaga. */
  dir?: string
}

/** Prepara o comando para rodar com cidfile; comando sem `docker run` (ou com mais de um) volta igual e sem nada para limpar depois. */
export function prepararComandoComCidfile(comando: string): ComandoPreparado {
  // Testa com um caminho de mentira antes de criar o diretório: comando sem docker run não deixa lixo no disco.
  if (inserirCidfile(comando, 'x') === null) return { comando }
  const dir = mkdtempSync(join(tmpdir(), 'mikoshi-cid-'))
  const cidfile = join(dir, 'cid')
  return { comando: inserirCidfile(comando, cidfile) as string, cidfile, dir }
}

export type OpcoesDaLiberacao = {
  cortado: boolean
  cancelado: boolean
  /** Quem mata o contêiner (injetável para o teste). Padrão: `docker kill <id>`, teto de 15 s, erro ignorado. */
  matar?: (id: string) => Promise<void>
  /** Espera antes da segunda leitura do cidfile quando o corte chega antes de o docker criar o contêiner. */
  esperaMs?: number
}

const ID_DE_CONTEINER = /^[0-9a-f]{12,64}$/i

function matarComDockerKill(id: string): Promise<void> {
  return new Promise((resolver) => {
    // O contêiner pode já ter saído (--rm): o erro não muda nada.
    execFile('docker', ['kill', id], { timeout: 15_000, windowsHide: true }, () => resolver())
  })
}

function lerId(cidfile: string): string | null {
  try {
    if (!existsSync(cidfile)) return null
    const id = readFileSync(cidfile, 'utf8').trim()
    return ID_DE_CONTEINER.test(id) ? id : null
  } catch {
    return null
  }
}

/**
 * Depois do comando: se foi cortado no teto OU cancelado, mata o contêiner do cidfile (uma segunda tentativa de leitura se o arquivo ainda não
 * existe) e, sempre, apaga o cidfile e o diretório. Quem chama só resolve a sua promessa DEPOIS disto, para o próximo comando rodar com a máquina
 * livre. Nunca lança. Devolve o id morto (ou `null`) só para o teste.
 */
export async function liberarConteiner(preparado: ComandoPreparado, opcoes: OpcoesDaLiberacao): Promise<string | null> {
  if (!preparado.cidfile) return null
  let morto: string | null = null
  try {
    if (opcoes.cortado || opcoes.cancelado) {
      let id = lerId(preparado.cidfile)
      if (!id) {
        await new Promise((r) => setTimeout(r, opcoes.esperaMs ?? 400))
        id = lerId(preparado.cidfile)
      }
      if (id) {
        await (opcoes.matar ?? matarComDockerKill)(id).catch(() => undefined)
        morto = id
      }
    }
  } finally {
    try {
      if (preparado.dir) rmSync(preparado.dir, { recursive: true, force: true })
    } catch {
      /* limpeza de temporário: não derruba a verificação */
    }
  }
  return morto
}
