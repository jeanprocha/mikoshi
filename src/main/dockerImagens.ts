/**
 * Quais imagens docker um comando (ou a configuração de hooks de um repositório)
 * precisa — para a plataforma conferir ANTES do merge se elas existem nesta máquina.
 *
 * O caso real (2026-10-24): o merge da Ctrle7Api falhou no hook de pre-push
 * (CaptainHook), que roda dentro de `ctrle7-php85-test-git:latest`; a limpeza diária do
 * docker tinha apagado a tag. A Arquiteta só descobriu na saída do `git push`, depois
 * do ok do Jean. Aqui mora a parte PURA da prevenção: ler `docker run ... <imagem>` num
 * texto e dizer qual é a imagem. Quem pergunta ao docker se ela existe é injetado
 * (`imagensFaltando`), para o teste não depender de docker instalado.
 *
 * Sem import de Electron nem de `fs`: é puro de propósito, testável por esbuild.
 */

/** Flags longas do `docker run` que levam um valor (`--user 1000` ou `--user=1000`). */
const LONGAS_COM_VALOR = new Set([
  'add-host', 'annotation', 'attach', 'blkio-weight', 'cap-add', 'cap-drop', 'cgroup-parent', 'cgroupns', 'cidfile', 'cpu-shares',
  'cpus', 'cpuset-cpus', 'cpuset-mems', 'detach-keys', 'device', 'dns', 'dns-option', 'dns-search', 'domainname', 'entrypoint',
  'env', 'env-file', 'expose', 'gpus', 'group-add', 'health-cmd', 'health-interval', 'health-retries', 'health-start-period',
  'health-timeout', 'hostname', 'ip', 'ip6', 'ipc', 'isolation', 'label', 'label-file', 'link', 'log-driver', 'log-opt',
  'mac-address', 'memory', 'memory-swap', 'mount', 'name', 'network', 'net', 'network-alias', 'pid', 'platform', 'publish',
  'pull', 'restart', 'runtime', 'security-opt', 'shm-size', 'stop-signal', 'stop-timeout', 'storage-opt', 'sysctl', 'tmpfs',
  'ulimit', 'user', 'userns', 'uts', 'volume', 'volumes-from', 'workdir'
])

/** Flags curtas que levam um valor (`-u 1000`, `-u1000`). As outras letras são booleanas e podem vir juntas (`-it`). */
const CURTAS_COM_VALOR = new Set(['a', 'c', 'e', 'h', 'l', 'm', 'p', 'u', 'v', 'w'])

/** Nome de imagem com cara de imagem: sem `$`, chaves ou curingas (variável de shell não dá para conferir). */
const PARECE_IMAGEM = /^(?:[a-z0-9][a-z0-9.-]*(?::\d+)?\/)?[a-z0-9][a-z0-9._/-]*(?::[A-Za-z0-9_][A-Za-z0-9_.-]*)?(?:@sha256:[a-f0-9]{16,})?$/i

/** Divide em palavras como o shell, tolerando aspas que nunca fecham (o fim de uma string JSON deixa uma sobrando). */
function palavras(trecho: string): string[] {
  const saida: string[] = []
  let atual = ''
  let aspas: '"' | "'" | null = null
  let temPalavra = false
  for (const c of trecho) {
    if (aspas) {
      if (c === aspas) aspas = null
      else atual += c
    } else if (c === '"' || c === "'") {
      aspas = c
      temPalavra = true
    } else if (/\s/.test(c)) {
      if (temPalavra || atual) saida.push(atual)
      atual = ''
      temPalavra = false
    } else {
      atual += c
    }
  }
  if (temPalavra || atual) saida.push(atual)
  return saida
}

/** A primeira palavra que não é flag (nem valor de flag) é a imagem; `null` quando não dá para saber qual é. */
function imagemDoRun(tokens: string[]): string | null {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === '--') return tokens[i + 1] && PARECE_IMAGEM.test(tokens[i + 1]) ? tokens[i + 1] : null
    if (t.startsWith('--')) {
      const nome = t.slice(2).split('=')[0]
      if (!t.includes('=') && LONGAS_COM_VALOR.has(nome)) i++
      continue
    }
    if (t.startsWith('-') && t.length > 1) {
      // `-it`, `-itd`: letras booleanas juntas; a primeira que leva valor decide — o resto do token é o valor, ou é o próximo.
      for (let k = 1; k < t.length; k++) {
        if (CURTAS_COM_VALOR.has(t[k])) {
          if (k === t.length - 1) i++
          break
        }
      }
      continue
    }
    return PARECE_IMAGEM.test(t) ? t : null
  }
  return null
}

/**
 * As imagens citadas em `docker run ...` no texto, na ordem em que aparecem e sem repetir. Aceita o texto de um comando de
 * teste do `ambientes.json`, de um `captainhook.json` (a string JSON, com `\"` escapado), de um script de `.husky/` ou de
 * `.git/hooks/` (com `\` de continuação de linha). Cada `docker run` vai até o fim da linha ou do primeiro `&&`, `||`, `;`
 * ou `|`. Imagem em variável (`$IMAGEM`) não dá para conferir: fica de fora, sem chute.
 */
export function imagensDockerDoTexto(texto: string): string[] {
  const t = texto.replace(/\\\r?\n/g, ' ').replace(/\\"/g, '"')
  const achadas: string[] = []
  for (const m of t.matchAll(/(?<![\w.-])docker(?:\s+container)?\s+run(?=\s)/g)) {
    const resto = t.slice((m.index ?? 0) + m[0].length)
    const fim = resto.search(/\r?\n|&&|\|\||;|\|/)
    const imagem = imagemDoRun(palavras(fim === -1 ? resto : resto.slice(0, fim)))
    if (imagem && !achadas.includes(imagem)) achadas.push(imagem)
  }
  return achadas
}

/** As imagens que `existe` não confirma. `existe` é injetado: na plataforma é `docker image inspect`; no teste, uma lista. */
export function imagensFaltando(imagens: readonly string[], existe: (imagem: string) => boolean): string[] {
  return imagens.filter((i) => !existe(i))
}

/**
 * O Dockerfile que reconstrói a imagem, entre os nomes de arquivo achados na pasta da ponte (`Dockerfile.*`). Casa pelo
 * sufixo no nome da imagem (`Dockerfile.php85-test-git` para `ctrle7-php85-test-git:latest`), preferindo o mais longo —
 * `php85-test` também aparece dentro de `php85-test-git`. Sem casamento, devolve todos (a Arquiteta escolhe); sem nenhum, `[]`.
 */
export function dockerfilesParaImagem(imagem: string, arquivos: readonly string[]): string[] {
  const dockerfiles = arquivos.filter((a) => /^Dockerfile\.[\w.-]+$/.test(a))
  const nome = imagem.split('/').pop()!.split(':')[0].toLowerCase()
  const casam = dockerfiles
    .filter((a) => nome.endsWith(a.slice('Dockerfile.'.length).toLowerCase()))
    .sort((x, y) => y.length - x.length)
  return casam.length ? [casam[0]] : dockerfiles
}
