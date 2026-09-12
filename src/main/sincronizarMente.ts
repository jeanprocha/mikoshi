/**
 * UMA MENTE (docs/G9-CABINE.md §3 e Fase 7a — "a conversa na VPS", item 4).
 *
 * A memória (`~/Mikoshi/memoria/`) e a persona (`~/Mikoshi/persona.md`) do
 * PC do Jean espelham para `~/mikoshi-conversa/memoria/` e
 * `~/mikoshi-conversa/persona.md` na VPS, e vice-versa — quem fala com ele
 * naquele momento (a Mikoshi local ou a conversa da VPS) escreve; o outro
 * lado lê na PRÓXIMA sessão dele. Sem isto, a conversa da VPS teria uma
 * memória própria e divergente, e deixaria de ser "uma mente" para virar
 * duas Mikoshis que não se conhecem.
 *
 * Sem `electron` de propósito (mesmo motivo de `mesa.ts`/`ambientes.ts`): dá
 * para bundlar e testar em Node puro (`scripts/testar-mente.mjs`), e o app
 * chama isto do main process como qualquer outro serviço.
 *
 * ## A regra de conflito: mtime mais recente vence, e NUNCA se apaga
 *
 * Cada lado enumera seus arquivos com o mtime. Um arquivo que existe só de
 * um lado é COPIADO para o outro (criar não é conflito). Um arquivo que
 * existe dos dois lados: o mtime maior vence, e o conteúdo dele é copiado
 * por cima do mais velho. Nunca se DELETA nada — um arquivo apagado de um
 * lado não desaparece do outro (docs/G9-CABINE.md §3: "conflito de escrita
 * simultânea é aceito como raro"). Isso é deliberado: apagar por sincronia
 * é o tipo de bug que perde memória de verdade, e a Mikoshi não tem como
 * distinguir "o Jean apagou de propósito" de "o disco daquele lado ainda
 * não tinha esse arquivo na primeira sincronização".
 *
 * ## O CONFLITO ACEITO, por escrito
 *
 * Se os dois lados escreverem o MESMO arquivo dentro da mesma janela de
 * granularidade do relógio (mtimes iguais, ou a diferença cair dentro de
 * `EPSILON_MS`), esta sincronização NÃO decide — não copia em nenhum
 * sentido, e registra `mente-conflito-empate` no log. É o único caso em que
 * o "mais recente vence" não tem como se aplicar (não dá para saber qual foi
 * escrito por último com a resolução de mtime disponível), e a decisão de
 * projeto é não arriscar apagar o lado errado: a próxima escrita de
 * qualquer um dos dois lados desempata sozinha, na sincronização seguinte.
 * O Jean pode notar isso lendo o log; não há UI para ele resolver na hora,
 * porque o caso é raro o bastante (dois processos autônomos escrevendo o
 * mesmo arquivo no mesmo segundo) para não valer a complexidade.
 */
import { readFileSync, statSync, writeFileSync, utimesSync, mkdirSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { servicoSshPadrao } from './sshVps'

/**
 * G.15 (a) — docs/G15-VELOCIDADE-DA-COMUNICACAO.md §6: escrita por SSH, hoje
 * sobre a conexão persistente (`ServicoSsh.executar`, `sshVps.ts`) em vez de
 * um `ssh.exe` novo por sincronização. `servicoSshPadrao()` (não injeção por
 * parâmetro) porque `sincronizarMente()` é chamada de dentro de
 * `dispararSincronizacaoMente` em `index.ts` — fora do território desta
 * etapa (só a INSTANCIAÇÃO do serviço é). Continua mandando o conteúdo pelo
 * "stdin" do comando (agora o `entrada` de `executar`) e nunca pela linha de
 * comando — a mesma razão de sempre: um `session.md` grande estoura o limite
 * do Windows.
 */
function sshComEntrada(host: string, comando: string, entrada: string, timeoutMs: number): Promise<void> {
  return servicoSshPadrao()
    .executar(host, comando, { entrada, timeoutMs })
    .then(({ codigo, stderr }) => {
      if (codigo !== 0) {
        throw new Error(`ssh saiu com código ${codigo}: ${stderr.trim().slice(0, 300)}`)
      }
    })
}

/** Diferença de mtime dentro desta janela conta como empate (ver o comentário do topo). */
const EPSILON_MS = 1000

const SSH_TIMEOUT_MS = 15_000
const SCP_TIMEOUT_MS = 30_000

export type ArquivoInfo = { caminhoRelativo: string; mtimeMs: number }

/**
 * Um LADO da sincronização — local (fs) ou remoto (SSH). A regra de
 * conflito (`sincronizar`, abaixo) só enxerga esta interface: não sabe nem
 * precisa saber se está falando com disco local ou com a VPS.
 */
export interface LadoSincronizacao {
  /** Nome do lado, só para log ("~/Mikoshi/memoria", "mikoshi:~/mikoshi-conversa/memoria"). */
  readonly nome: string
  listar(): Promise<ArquivoInfo[]>
  ler(caminhoRelativo: string): Promise<Buffer>
  /** Escreve preservando `mtimeMs` — é o que faz a PRÓXIMA sincronização não achar o arquivo "mudado" de novo. */
  escrever(caminhoRelativo: string, dados: Buffer, mtimeMs: number): Promise<void>
}

export type ResultadoSincronizacao = {
  copiadosParaA: number
  copiadosParaB: number
  empates: string[]
}

export type LogSincronizacao = { write: (evento: string, dados?: Record<string, unknown>) => void }

/**
 * O algoritmo em si — simétrico, testado com dois `ladoDiretorio` locais em
 * `scripts/testar-mente.mjs` (nenhum SSH entra no teste seco; a mecânica de
 * transporte é provada ao vivo no relatório da etapa, mesmo padrão de
 * `cabine.ts`/`testar-cabine.mjs`).
 */
export async function sincronizar(
  a: LadoSincronizacao,
  b: LadoSincronizacao,
  log?: LogSincronizacao
): Promise<ResultadoSincronizacao> {
  const [listaA, listaB] = await Promise.all([a.listar(), b.listar()])
  const mapaA = new Map(listaA.map((f) => [f.caminhoRelativo, f]))
  const mapaB = new Map(listaB.map((f) => [f.caminhoRelativo, f]))
  const todosOsCaminhos = new Set([...mapaA.keys(), ...mapaB.keys()])

  let copiadosParaA = 0
  let copiadosParaB = 0
  const empates: string[] = []

  for (const caminho of todosOsCaminhos) {
    const infoA = mapaA.get(caminho)
    const infoB = mapaB.get(caminho)

    if (infoA && !infoB) {
      await copiar(a, b, caminho, infoA.mtimeMs)
      copiadosParaB++
      continue
    }
    if (infoB && !infoA) {
      await copiar(b, a, caminho, infoB.mtimeMs)
      copiadosParaA++
      continue
    }
    if (!infoA || !infoB) continue // impossível (um dos dois tem o caminho), só para o TS estreitar o tipo

    const diferenca = infoA.mtimeMs - infoB.mtimeMs
    if (Math.abs(diferenca) <= EPSILON_MS) {
      empates.push(caminho)
      continue
    }
    if (diferenca > 0) {
      await copiar(a, b, caminho, infoA.mtimeMs)
      copiadosParaB++
    } else {
      await copiar(b, a, caminho, infoB.mtimeMs)
      copiadosParaA++
    }
  }

  if (empates.length > 0) {
    log?.write('mente-conflito-empate', { arquivos: empates, ladoA: a.nome, ladoB: b.nome })
  }
  log?.write('mente-sincronizada', {
    ladoA: a.nome,
    ladoB: b.nome,
    copiadosParaA,
    copiadosParaB,
    empates: empates.length
  })
  return { copiadosParaA, copiadosParaB, empates }
}

async function copiar(origem: LadoSincronizacao, destino: LadoSincronizacao, caminho: string, mtimeMs: number): Promise<void> {
  const dados = await origem.ler(caminho)
  await destino.escrever(caminho, dados, mtimeMs)
}

/**
 * Um diretório local (Windows ou, no teste seco, qualquer pasta temporária)
 * como lado da sincronização. Lista recursivamente; `somenteArquivos`
 * restringe a listagem a nomes exatos (usado para sincronizar só
 * `persona.md`, que não é uma pasta — ver `sincronizarMente` abaixo).
 */
export function ladoDiretorio(nome: string, raiz: string, somenteArquivos?: string[]): LadoSincronizacao {
  function listarRecursivo(dir: string, base: string): ArquivoInfo[] {
    let entradas: string[]
    try {
      entradas = readdirSync(dir)
    } catch {
      return [] // pasta ainda não existe (primeira sincronização) — lado vazio, não erro.
    }
    const achados: ArquivoInfo[] = []
    for (const entrada of entradas) {
      const caminhoAbsoluto = join(dir, entrada)
      const info = statSync(caminhoAbsoluto)
      if (info.isDirectory()) {
        achados.push(...listarRecursivo(caminhoAbsoluto, base))
        continue
      }
      const caminhoRelativo = relative(base, caminhoAbsoluto).replace(/\\/g, '/')
      if (somenteArquivos && !somenteArquivos.includes(caminhoRelativo)) continue
      achados.push({ caminhoRelativo, mtimeMs: info.mtimeMs })
    }
    return achados
  }

  return {
    nome,
    async listar() {
      return listarRecursivo(raiz, raiz)
    },
    async ler(caminhoRelativo) {
      return readFileSync(join(raiz, caminhoRelativo))
    },
    async escrever(caminhoRelativo, dados, mtimeMs) {
      const destino = join(raiz, caminhoRelativo)
      mkdirSync(join(destino, '..'), { recursive: true })
      writeFileSync(destino, dados)
      const segundos = mtimeMs / 1000
      utimesSync(destino, segundos, segundos)
    }
  }
}

/**
 * O lado REMOTO, por SSH — a VPS (`~/mikoshi-conversa/memoria`,
 * `~/mikoshi-conversa/persona.md`). Mesma escolha de `cabine.ts`: uma conexão
 * SSH por operação, não um túnel persistente — o volume aqui (memória e uma
 * persona, sincronizados a cada 5 s de debounce, não a cada tecla) não
 * justifica a complexidade de multiplexar conexão.
 *
 * `find ... -printf '%P\t%T@\n'` lista caminho relativo e mtime em segundos
 * com casas decimais — convertido para ms para bater com `statSync().mtimeMs`
 * do lado local. `cat`/`base64` evitam o problema de aspas/acentos que já
 * motivou o mesmo desenho em `cabine.ts` (JSON pelo stdin em vez de linha de
 * comando) — aqui o conteúdo pode ser markdown com aspas, emoji, o que o
 * Jean tiver escrito no perfil.
 */
export function ladoRemoto(nome: string, host: string, raizRemota: string, somenteArquivos?: string[]): LadoSincronizacao {
  async function ssh(comando: string): Promise<string> {
    const { stdout } = await servicoSshPadrao().executar(host, comando, {
      timeoutMs: SSH_TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024
    })
    return stdout
  }

  return {
    nome,
    async listar() {
      // `2>/dev/null || true`: pasta remota ainda não existe na primeira
      // sincronização — lado vazio, não erro (mesmo espírito do `catch` em
      // `ladoDiretorio`).
      const saida = await ssh(
        `mkdir -p '${raizRemota}' && find '${raizRemota}' -type f -printf '%P\\t%T@\\n' 2>/dev/null || true`
      )
      return saida
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((linha) => {
          const [caminhoRelativo, mtimeS] = linha.split('\t')
          return { caminhoRelativo, mtimeMs: Number(mtimeS) * 1000 }
        })
        .filter((f) => !somenteArquivos || somenteArquivos.includes(f.caminhoRelativo))
    },
    async ler(caminhoRelativo) {
      const b64 = await ssh(`base64 -w0 '${join(raizRemota, caminhoRelativo).replace(/\\/g, '/')}'`)
      return Buffer.from(b64.trim(), 'base64')
    },
    async escrever(caminhoRelativo, dados, mtimeMs) {
      const destino = join(raizRemota, caminhoRelativo).replace(/\\/g, '/')
      const segundos = (mtimeMs / 1000).toFixed(3)
      // `mkdir -p $(dirname ...)`, grava por base64 no stdin (evita
      // atravessar aspas do Windows → shell do SSH → shell remoto, a mesma
      // lição de `cabine.ts` §6.2), e `touch -d @<epoch>` fixa o mtime para
      // a sincronização seguinte não achar "mudado" de novo.
      await sshComEntrada(
        host,
        `mkdir -p "$(dirname '${destino}')" && base64 -d > '${destino}' && touch -d @${segundos} '${destino}'`,
        dados.toString('base64'),
        SCP_TIMEOUT_MS
      )
    }
  }
}

/**
 * A sincronização completa de uma mente: memória (pasta inteira) + persona
 * (um arquivo só) — dois pares independentes, cada um com sua própria
 * contagem, porque um empate na persona não deveria impedir a memória de
 * sincronizar (e vice-versa).
 */
export async function sincronizarMente(opts: {
  memoriaLocal: string
  personaLocalDir: string
  host: string
  memoriaRemota: string
  personaRemotaDir: string
  /**
   * G.19 (docs/G19-ASSUNTOS.md §1.3) — o par `~/Mikoshi/assuntos` ↔
   * `~/mikoshi-conversa/assuntos`, mesmo mecanismo de memória/persona.
   * Opcional: ausente (ou só um dos dois) não sincroniza assuntos — é o que
   * deixa a assinatura de quem já chama esta função sem os dois campos novos
   * intacta, e cobre o caso de hoje (só o PC escreve; a VPS ainda não lê).
   */
  assuntosLocal?: string
  assuntosRemota?: string
  log?: LogSincronizacao
}): Promise<{
  memoria: ResultadoSincronizacao
  persona: ResultadoSincronizacao
  assuntos?: ResultadoSincronizacao
}> {
  const memoria = await sincronizar(
    ladoDiretorio('local:memoria', opts.memoriaLocal),
    ladoRemoto('vps:memoria', opts.host, opts.memoriaRemota),
    opts.log
  )
  const persona = await sincronizar(
    ladoDiretorio('local:persona', opts.personaLocalDir, ['persona.md']),
    ladoRemoto('vps:persona', opts.host, opts.personaRemotaDir, ['persona.md']),
    opts.log
  )
  if (!opts.assuntosLocal || !opts.assuntosRemota) return { memoria, persona }
  const assuntos = await sincronizar(
    ladoDiretorio('local:assuntos', opts.assuntosLocal),
    ladoRemoto('vps:assuntos', opts.host, opts.assuntosRemota),
    opts.log
  )
  return { memoria, persona, assuntos }
}

/**
 * Debounce simples para o gancho "depois de cada escrita de memória"
 * (docs/G9-CABINE.md, Fase 7a, item 4): várias chamadas de `lembrar`/
 * `esquecer`/`anotar_procedimento` em sequência rápida (comum quando ela
 * anota várias coisas do mesmo turno) disparam UMA sincronização, não uma
 * por escrita — cada `scp`/`ssh` custa uma rodada de rede.
 *
 * Quem monta o boot do app (`index.ts`, fora do escopo desta etapa) é quem
 * conecta isto: `new MemoriaService(memoriaDir, criarDisparoComDebounce(() =>
 * sincronizarMente(...), 5000))` e uma chamada direta no boot (sem debounce)
 * para a primeira sincronização do dia.
 */
export function criarDisparoComDebounce(fn: () => void, esperaMs: number): () => void {
  let temporizador: ReturnType<typeof setTimeout> | null = null
  return () => {
    if (temporizador) clearTimeout(temporizador)
    temporizador = setTimeout(fn, esperaMs)
  }
}
