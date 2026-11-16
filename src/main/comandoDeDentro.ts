/**
 * O comando de DENTRO do embrulho de contêiner (rodada 9 da REIN, 16/11, itens 2 e 4).
 *
 * Todo comando de verificação da REIN roda embrulhado em `docker run … ctrle7-node24-test:latest <comando>`. Classificar o comando pelo texto
 * inteiro casa palavras do embrulho (a imagem `-test:` virava "teste"), e as checagens de tipos, lint e format nunca chegavam ao dev. Tudo o que
 * classifica um comando de verificação por palavra, e tudo o que o agente lê, usa esta função: o embrulho (`docker run`/`exec`, `docker compose
 * run`/`exec`, `podman`) é tirado e sobra o comando que roda lá dentro. Comando sem embrulho volta igual.
 */

/** Opções que levam valor no token seguinte (o valor nunca é a imagem nem o serviço). */
const COM_VALOR = new Set([
  '-e', '--env', '-v', '--volume', '-w', '--workdir', '-u', '--user', '-p', '--publish', '--name', '--network', '--net', '--mount', '--entrypoint',
  '-m', '--memory', '--env-file', '--cidfile', '-l', '--label', '--label-file', '-h', '--hostname', '--add-host', '--platform', '--pull', '--restart',
  '--cpus', '--shm-size', '--tmpfs', '--device', '--ulimit', '--log-driver', '--log-opt', '--security-opt', '--cap-add', '--cap-drop', '--group-add',
  '--ipc', '--pid', '--dns', '--stop-signal', '--index', '-f', '--file', '--project-name', '--project-directory', '--profile', '--ansi', '--env-from-file'
])

type Pedaco = { texto: string; inicio: number }

/** Quebra por espaço respeitando aspas simples e duplas; guarda onde cada pedaço começa para devolver o resto do comando original. */
function pedacos(comando: string): Pedaco[] {
  const saida: Pedaco[] = []
  let i = 0
  while (i < comando.length) {
    while (i < comando.length && /\s/.test(comando[i]!)) i++
    if (i >= comando.length) break
    const inicio = i
    let aspa = ''
    while (i < comando.length && (aspa || !/\s/.test(comando[i]!))) {
      const c = comando[i]!
      if (aspa) {
        if (c === aspa) aspa = ''
      } else if (c === '"' || c === "'") aspa = c
      i++
    }
    saida.push({ texto: comando.slice(inicio, i), inicio })
  }
  return saida
}

/** A partir de `de`, pula as opções (com valor ou sem) e devolve o índice do primeiro pedaço que não é opção: a imagem, o contêiner ou o serviço. */
function primeiroQueNaoEOpcao(p: Pedaco[], de: number): number {
  let i = de
  while (i < p.length) {
    const t = p[i]!.texto
    if (!t.startsWith('-')) return i
    i += !t.includes('=') && COM_VALOR.has(t) ? 2 : 1
  }
  return -1
}

export function comandoDeDentroDoEmbrulho(comando: string): string {
  const bruto = String(comando ?? '').trim()
  const p = pedacos(bruto)
  if (!p.length) return bruto
  const nome = (p[0]!.texto.split('/').pop() ?? '').replace(/\.exe$/i, '')
  let indiceDoAlvo = -1
  if ((nome === 'docker' || nome === 'podman') && p[1]) {
    const sub = p[1].texto
    if (sub === 'run' || sub === 'exec' || sub === 'create') indiceDoAlvo = primeiroQueNaoEOpcao(p, 2)
    else if (sub === 'compose' || sub === 'container') {
      // `docker compose [globais] run|exec [opções] <serviço> <comando>`; `docker container run|exec …`
      const verbo = primeiroQueNaoEOpcao(p, 2)
      if (verbo >= 0 && ['run', 'exec', 'create'].includes(p[verbo]!.texto)) indiceDoAlvo = primeiroQueNaoEOpcao(p, verbo + 1)
    }
  } else if (nome === 'docker-compose' && p[1]) {
    const verbo = primeiroQueNaoEOpcao(p, 1)
    if (verbo >= 0 && ['run', 'exec'].includes(p[verbo]!.texto)) indiceDoAlvo = primeiroQueNaoEOpcao(p, verbo + 1)
  }
  if (indiceDoAlvo < 0 || !p[indiceDoAlvo + 1]) return bruto
  return bruto.slice(p[indiceDoAlvo + 1]!.inicio).trim()
}
