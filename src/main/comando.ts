/**
 * Lê uma linha de shell como ESTRUTURA — comando, argumentos, redirecionamento
 * — em vez de como uma tira de texto onde qualquer palavra vale por estar lá.
 *
 * Por que este arquivo existe: até 2026-09-05 as regras do `envelope.ts`
 * casavam a palavra em QUALQUER posição da string crua, e isso cobrou preço
 * três vezes em execução real (§6.16):
 *
 * - `2>/dev/null` estacionou com *"/dev/null está fora de /home/jean"*, em duas
 *   sessões diferentes — o alvo de um redirecionamento não é caminho de
 *   trabalho, é para onde a saída é jogada fora;
 * - `crontab -l` estacionou com *"mexe no sistema da máquina"* — era o REVISOR
 *   conferindo uma afirmação sobre o cron, ficou sem olhar, e a imprecisão
 *   sobreviveu àquela rodada;
 * - `cat /etc/passwd` estaciona (certo) pela regra de *usuários* (errado),
 *   porque `passwd` está dentro do caminho; e `grep ssh vigia.log` estacionaria
 *   como *"age em outra máquina"*, que é falso positivo puro.
 *
 * A pesquisa que sustentou o conserto (Pillar Security, "GitPwned: Allowlist to
 * RCE"; CrabTalk, "Sandboxing AI agents") diz que casar prefixo ou substring na
 * linha crua é **classe de defeito conhecida**, não descuido de implementação:
 * *"prefix-based allowlisting is string matching rather than behavioral policy"*
 * e *"the check never reads past the first token"*. Lá o desenho erra liberando
 * (o atacante esconde o comando atrás de um pipe ou de uma substituição); aqui
 * ele errava barrando. É o mesmo defeito visto pelos dois lados, e o conserto é
 * o mesmo: **parsear**.
 *
 * O que este módulo NÃO é: um shell. Ele não expande glob, não resolve
 * variável, não sabe o que `$X` vale. Ele só separa o que é comando do que é
 * argumento e do que é encanamento — o suficiente para uma regra perguntar
 * "quem está sendo executado?" em vez de "esta palavra aparece?". Em tudo que
 * ele não entende, devolve o texto como argumento, para que a análise de
 * caminho continue vendo — o lado certo de errar continua sendo barrar.
 */

/** Um redirecionamento é ENCANAMENTO, não argumento de caminho. */
export type Redirecionamento = {
  /** Como veio escrito: `>`, `>>`, `2>`, `<`, `&>`, `>&`. */
  operador: string
  /** O alvo, sem aspas. Em `2>&1` é `&1`. */
  alvo: string
  /**
   * - `escrita` — cria ou sobrescreve o alvo: continua sendo caminho de
   *   verdade (`> /etc/passwd` tem de estacionar);
   * - `leitura` — só lê o alvo, mas ainda é caminho;
   * - `descritor` — `2>&1` e parentes: não tocam arquivo nenhum.
   */
  especie: 'escrita' | 'leitura' | 'descritor'
}

export type Segmento = {
  /** O primeiro token executável — vazio quando o segmento só tem encanamento. */
  nome: string
  argumentos: string[]
  redirecionamentos: Redirecionamento[]
  /** `nome arg1 arg2`, sem o encanamento. É contra ISTO que as regras de comando casam. */
  linha: string
  /**
   * Veio de dentro de `$(...)`, de crases, ou do `-c` de um interpretador.
   *
   * Nada é afrouxado por causa disto — segmento derivado é avaliado igual aos
   * outros, e é justamente por ele existir que `bash -c "ssh outro"` e
   * `echo $(sudo x)` não escapam de uma regra ancorada no nome do comando.
   */
  derivado: boolean
  /**
   * 25/10: as atribuições de variável que valem para o que este trecho executa: as do PREFIXO (`HUSKY=0 git commit`)
   * e, quando o comando só embrulha ou grava ambiente (`env`, `time`, `exec`, `export`…), as que vêm nos argumentos
   * (`env HUSKY=0 git commit`). Separadas dos `argumentos` porque lá elas se misturam com argumento comum, e
   * `HUSKY=0 git commit` (atribuição, pula o hook) ficava igual a `echo HUSKY=0` (texto de documentação). Quem
   * pergunta "isto muda o ambiente do comando?" olha aqui; quem pergunta "que caminho isto cita?" continua nos argumentos.
   */
  atribuicoes: string[]
}

/** Comandos que executam OUTRO comando: o que interessa está nos argumentos. */
const EMBRULHOS = new Set([
  'sudo',
  'doas',
  'su',
  'env',
  'nohup',
  'timeout',
  'nice',
  'ionice',
  'stdbuf',
  'xargs',
  'time',
  'watch',
  'command',
  'builtin',
  'exec',
  'bash',
  'sh',
  'zsh',
  'dash',
  'ksh',
  'ash'
])

/** Comandos que GRAVAM variável no ambiente do shell: `export HUSKY=0` vale para todo `git commit` que vier depois. */
const ATRIBUI_AMBIENTE = new Set(['export', 'declare', 'typeset', 'readonly', 'local'])

/** Profundidade máxima de desembrulho — `bash -c "bash -c ..."` não vira laço. */
const FUNDO = 3

/**
 * Quebra a linha em segmentos.
 *
 * Todos os segmentos são devolvidos, e quem chama avalia TODOS: em
 * `ls | rm -rf /` o primeiro é inofensivo e não empresta inocência ao segundo.
 */
export function tokenizar(texto: string, profundidade = 0): Segmento[] {
  const { itens, substituicoes } = varrer(texto)
  const segmentos: Segmento[] = []

  let atual: { palavras: string[]; redirs: Redirecionamento[] } = { palavras: [], redirs: [] }
  const fechar = (): void => {
    if (atual.palavras.length || atual.redirs.length) {
      segmentos.push(...montar(atual.palavras, atual.redirs, profundidade > 0, profundidade))
    }
    atual = { palavras: [], redirs: [] }
  }

  for (let i = 0; i < itens.length; i++) {
    const item = itens[i]
    if (item.t === 'sep') {
      fechar()
      continue
    }
    if (item.t === 'palavra') {
      atual.palavras.push(item.v)
      continue
    }
    // Redirecionamento: o alvo é o próximo token, a menos que já tenha vindo
    // grudado (`2>&1`).
    if (item.alvo !== null) {
      atual.redirs.push({ operador: item.op, alvo: item.alvo, especie: 'descritor' })
      continue
    }
    const proximo = itens[i + 1]
    const alvo = proximo && proximo.t === 'palavra' ? proximo.v : ''
    if (proximo && proximo.t === 'palavra') i++
    atual.redirs.push({
      operador: item.op,
      alvo,
      especie: item.op.includes('<') ? 'leitura' : 'escrita'
    })
  }
  fechar()

  // Substituição de comando (`$(...)`, crases): o conteúdo vira segmento
  // derivado e passa pelas MESMAS regras. Ela continua sendo tratada com
  // desconfiança de propósito — o que está lá dentro executa de verdade, e um
  // `echo $(cat /etc/shadow)` não é `echo`.
  if (profundidade < FUNDO) {
    for (const dentro of substituicoes) {
      for (const seg of tokenizar(dentro, profundidade + 1)) {
        segmentos.push({ ...seg, derivado: true })
      }
    }
  }

  return segmentos
}

/**
 * Monta o segmento e, quando o comando só embrulha outro, o segmento de dentro.
 *
 * Sem isto, ancorar uma regra no nome do comando abriria o buraco que a
 * pesquisa descreve: bastaria `bash -c "ssh outro"` para a regra nunca ver o
 * `ssh`. Ancorar SEM desembrulhar seria trocar falso positivo por falso
 * negativo, que é o pior dos dois lados.
 */
function montar(
  palavras: string[],
  redirs: Redirecionamento[],
  derivado: boolean,
  profundidade: number
): Segmento[] {
  // `FOO=bar cmd` — a atribuição é prefixo, não o comando. Ela continua entre
  // os argumentos para a análise de caminho ver (`PATH=/etc/x cmd`).
  let i = 0
  while (i < palavras.length && /^[A-Za-z_]\w*=/.test(palavras[i])) i++

  const nome = palavras[i] ?? ''
  const argumentos = palavras.slice(i + 1)
  // Quem embrulha outro comando (ou grava no ambiente do shell) leva a atribuição nos ARGUMENTOS, e o desembrulho
  // abaixo a descarta do trecho de dentro — por isso ela é guardada aqui, no trecho de fora.
  const puro = nome.replace(/^.*\//, '')
  const atribuicoes = palavras
    .slice(0, i)
    .concat(EMBRULHOS.has(puro) || ATRIBUI_AMBIENTE.has(puro) ? argumentos.filter((a) => /^[A-Za-z_]\w*=/.test(a)) : [])
  const base: Segmento = {
    nome,
    argumentos: palavras.slice(0, i).concat(argumentos),
    redirecionamentos: redirs,
    linha: [nome, ...argumentos].join(' '),
    derivado,
    atribuicoes
  }
  if (profundidade >= FUNDO) return [base]

  const dentro = desembrulhar(nome, argumentos)
  if (!dentro) return [base]
  return [base, ...tokenizar(dentro, profundidade + 1).map((s) => ({ ...s, derivado: true }))]
}

/** O texto do comando que este comando vai executar, ou null. */
function desembrulhar(nome: string, argumentos: string[]): string | null {
  const puro = nome.replace(/^.*\//, '') // /usr/bin/sudo → sudo

  if (EMBRULHOS.has(puro)) {
    // `sh -c "<linha>"`: o que executa é a string inteira.
    const c = argumentos.findIndex((a) => a === '-c')
    if (c >= 0 && argumentos[c + 1]) return argumentos[c + 1]
    // `sudo -u jean systemctl x`, `timeout 10 rm y`: pula bandeira, número e
    // atribuição até achar o que parece ser o comando de verdade.
    const resto = argumentos.filter((a) => !/^-|^\d+$|^[A-Za-z_]\w*=/.test(a))
    return resto.length ? resto.join(' ') : null
  }

  // `find . -exec rm {} \;` — o `-exec` é uma linha de comando disfarçada de
  // argumento, e é a forma clássica de esconder execução de um casador de
  // prefixo.
  if (puro === 'find') {
    const e = argumentos.findIndex((a) => a === '-exec' || a === '-execdir')
    if (e >= 0) {
      const fim = argumentos.findIndex((a, k) => k > e && (a === ';' || a === '+'))
      const pedaco = argumentos.slice(e + 1, fim < 0 ? undefined : fim)
      return pedaco.length ? pedaco.join(' ') : null
    }
  }

  return null
}

type Item =
  { t: 'palavra'; v: string } | { t: 'sep' } | { t: 'redir'; op: string; alvo: string | null }

/**
 * A varredura caractere a caractere.
 *
 * Aspas simples e duplas seguram tudo que está dentro — é por elas que
 * `2>"/dev/null"` e `rm "meu arquivo.txt"` continuam sendo um token só. O que
 * o shell faria com `$VAR` não nos interessa: variável não resolvida vira
 * token opaco, e token opaco não vira permissão.
 */
function varrer(texto: string): { itens: Item[]; substituicoes: string[] } {
  const itens: Item[] = []
  const substituicoes: string[] = []
  let buf = ''
  let tinhaAspas = false
  /** Corpos de heredoc que são só dado: `[início, fim)` em `texto`, pulados quando a varredura chega neles. */
  const pulos: Array<[number, number]> = []

  const flush = (): void => {
    if (buf || tinhaAspas) itens.push({ t: 'palavra', v: buf })
    buf = ''
    tinhaAspas = false
  }

  for (let i = 0; i < texto.length; i++) {
    const pulo = pulos.find(([ini]) => ini === i)
    if (pulo) {
      i = pulo[1] - 1
      continue
    }
    const c = texto[i]

    if (c === '\\' && i + 1 < texto.length) {
      buf += texto[i + 1]
      i++
      continue
    }

    if (c === "'" || c === '"') {
      const fim = texto.indexOf(c, i + 1)
      if (fim < 0) {
        // Aspas sem par: o resto é um token só. Não sabemos o que o shell
        // faria, então preservamos o texto para a análise de caminho ver.
        buf += texto.slice(i + 1)
        tinhaAspas = true
        break
      }
      buf += texto.slice(i + 1, fim)
      tinhaAspas = true
      i = fim
      continue
    }

    if (c === '`') {
      const fim = texto.indexOf('`', i + 1)
      if (fim < 0) break
      substituicoes.push(texto.slice(i + 1, fim))
      i = fim
      continue
    }

    if (c === '$' && texto[i + 1] === '(') {
      const fim = casarParentese(texto, i + 1)
      if (fim < 0) break
      substituicoes.push(texto.slice(i + 2, fim))
      i = fim
      continue
    }

    // `&>arquivo` antes de `&` virar separador.
    if (c === '&' && texto[i + 1] === '>') {
      flush()
      const dobra = texto[i + 2] === '>' ? 1 : 0
      itens.push({ t: 'redir', op: '&>' + '>'.repeat(dobra), alvo: null })
      i += 1 + dobra
      continue
    }

    if (c === '|' || c === '&' || c === ';' || c === '\n' || c === '(' || c === ')') {
      flush()
      itens.push({ t: 'sep' })
      if ((c === '|' || c === '&') && texto[i + 1] === c) i++
      continue
    }

    if (c === '>' || c === '<') {
      // `2>` — o descritor gruda no operador e NÃO é argumento. Sem isto, o
      // `2` sobrava como palavra solta.
      if (/^\d+$/.test(buf) && !tinhaAspas) {
        buf = ''
      }
      flush()
      let op = c
      if (texto[i + 1] === c) {
        op += c
        i++
      }
      // `2>&1`, `>&2`: duplicação de descritor — não é arquivo.
      if (texto[i + 1] === '&') {
        const m = texto.slice(i + 1).match(/^&(\d+|-)/)
        if (m) {
          itens.push({ t: 'redir', op, alvo: m[0] })
          i += m[0].length
          continue
        }
      }
      if (op === '<<' && texto[i + 1] !== '<') {
        const corpo = corpoDeHeredocSoDado(texto, i + 1, itens)
        if (corpo) {
          pulos.push([corpo.inicio, corpo.fim])
          itens.push({ t: 'redir', op, alvo: null })
          itens.push({ t: 'palavra', v: corpo.delimitador })
          i = corpo.depoisDoDelimitador - 1
          continue
        }
      }
      itens.push({ t: 'redir', op, alvo: null })
      continue
    }

    if (/\s/.test(c)) {
      flush()
      continue
    }

    buf += c
  }
  flush()
  return { itens, substituicoes }
}

/** Quem recebe um heredoc e só o GRAVA como texto (no terminal ou num arquivo): o corpo é dado, não comando. */
const HEREDOC_SO_DADO = new Set(['cat', 'tee'])

/**
 * O corpo de um heredoc (`cat > a.php <<'EOF' … EOF`) que é só DADO, para a varredura pular; `null` quando ele pode
 * executar e tem de continuar sendo lido como comando.
 *
 * 11/11 (REIN, 7.6b): o dev escreveu PHP com `cat > arquivo <<'EOF'` e o envelope estacionou a fase com "~/mikoshi-web é a
 * plataforma": o corpo era varrido como shell, e o `/**` do PHPDoc virava um glob na raiz que alcança `~/mikoshi-web`.
 * O corpo só é dado quando:
 *  - quem o recebe é `cat` ou `tee` (o `bash <<EOF`, `python <<EOF`, `ssh x <<EOF` EXECUTAM o corpo: seguem varridos);
 *  - o resto da linha de abertura não tem `|` (`cat <<EOF | bash` também executa);
 *  - com delimitador sem aspas, o corpo não tem `$(` nem crase — ali o shell expande, e a substituição executa.
 * Gravar o corpo num arquivo com `cat >` é o mesmo que o `Write` já faz livremente; o alvo do `>` continua conferido.
 * `posDepoisDoOperador` é a posição logo depois do `<<`; `itens` são os já varridos, para achar o comando do trecho.
 */
function corpoDeHeredocSoDado(
  texto: string,
  posDepoisDoOperador: number,
  itens: Item[]
): { delimitador: string; depoisDoDelimitador: number; inicio: number; fim: number } | null {
  // O comando do trecho: a primeira palavra desde o último separador que não é alvo de redirecionamento nem atribuição.
  let comando = ''
  let k = itens.length - 1
  while (k >= 0 && itens[k]!.t !== 'sep') k--
  for (let j = k + 1; j < itens.length; j++) {
    const it = itens[j]!
    if (it.t === 'redir') {
      if (it.alvo === null) j++ // a palavra seguinte é o alvo
      continue
    }
    if (it.t === 'palavra' && !/^[A-Za-z_]\w*=/.test(it.v)) {
      comando = it.v.replace(/^.*\//, '')
      break
    }
  }
  if (!HEREDOC_SO_DADO.has(comando)) return null

  let p = posDepoisDoOperador
  const tira = texto[p] === '-'
  if (tira) p++
  while (texto[p] === ' ' || texto[p] === '\t') p++
  let delimitador = ''
  let citado = false
  const q = texto[p]
  if (q === "'" || q === '"') {
    const fecha = texto.indexOf(q, p + 1)
    if (fecha < 0) return null
    delimitador = texto.slice(p + 1, fecha)
    citado = true
    p = fecha + 1
  } else {
    const m = /^\\?([A-Za-z_][\w.-]*)/.exec(texto.slice(p))
    if (!m) return null
    delimitador = m[1]!
    citado = m[0].startsWith('\\')
    p += m[0].length
  }
  if (!delimitador) return null

  const fimDaAbertura = texto.indexOf('\n', p)
  if (fimDaAbertura < 0) return null // sem corpo nesta linha de comando
  if (texto.slice(p, fimDaAbertura).includes('|')) return null

  const inicio = fimDaAbertura + 1
  let fim = texto.length
  let linhaIni = inicio
  while (linhaIni <= texto.length) {
    const nl = texto.indexOf('\n', linhaIni)
    const linha = texto.slice(linhaIni, nl < 0 ? texto.length : nl)
    if ((tira ? linha.replace(/^\t+/, '') : linha) === delimitador) {
      // pula a linha do delimitador também; a quebra depois dela segue sendo separador
      fim = nl < 0 ? texto.length : nl
      break
    }
    if (nl < 0) break
    linhaIni = nl + 1
  }
  const corpo = texto.slice(inicio, fim)
  if (!citado && /\$\(|`/.test(corpo)) return null
  return { delimitador, depoisDoDelimitador: p, inicio, fim }
}

/** Acha o `)` que fecha o `(` da posição dada, respeitando aninhamento e aspas. */
function casarParentese(texto: string, abre: number): number {
  let nivel = 0
  for (let i = abre; i < texto.length; i++) {
    const c = texto[i]
    if (c === "'" || c === '"') {
      const fim = texto.indexOf(c, i + 1)
      if (fim < 0) return -1
      i = fim
      continue
    }
    if (c === '(') nivel++
    else if (c === ')') {
      nivel--
      if (nivel === 0) return i
    }
  }
  return -1
}

/**
 * Os índices de `argumentos` que são o SCRIPT de um `sed`/`awk`, não arquivo.
 *
 * G.22 (2026-09-13): o revisor do ctrle2 rodou
 * `sed -n '/"scripts"/,/^    }/p' composer.json` e estacionou com
 * `"/"scripts"/,/^    }/p" está fora de /home/jean` — o endereço `/regex/`
 * começa com barra e passava por caminho absoluto. O script é o valor de
 * `-e`/`--expression` ou, sem eles, o primeiro argumento que não é opção.
 * `-f ARQUIVO` continua caminho (é arquivo de verdade), assim como os
 * arquivos que vêm depois do script.
 */
function indicesDeScriptDeEditor(seg: Segmento): Set<number> {
  const scripts = new Set<number>()
  const base = seg.nome.split(/[/\\]/).pop() ?? ''
  if (!/^(?:sed|gsed|awk|gawk|mawk|nawk)$/.test(base)) return scripts
  const comValor = /awk$/.test(base) ? new Set(['-f', '-v', '-F']) : new Set(['-f', '-l'])
  let explicito = false
  const args = seg.argumentos
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '-e' || a === '--expression') {
      scripts.add(i + 1)
      explicito = true
      i++
    } else if (a.startsWith('--expression=')) {
      scripts.add(i)
      explicito = true
    } else if (comValor.has(a)) {
      i++
    }
  }
  if (!explicito) {
    for (let i = 0; i < args.length; i++) {
      if (comValor.has(args[i])) {
        i++
        continue
      }
      if (!args[i].startsWith('-')) {
        scripts.add(i)
        break
      }
    }
  }
  return scripts
}

/**
 * Os índices de `argumentos` que são o PADRÃO de um `grep`/`egrep`/`fgrep`/`rg`, não arquivo.
 *
 * 26/10 (REIN, três vezes na mesma noite): `grep -o '/ctrle7/[^"']*' dist/index.html` estacionou no envelope do executor
 * ("... está fora de /home/jean") e `grep -c '/ctrle7/6.6.0/' /var/www/.../index.html` foi recusado na guarda de
 * `publicar_no_ambiente` e na do `consultar_ambiente` — o padrão começa com barra e passava por caminho absoluto. É o mesmo
 * defeito do `sed`/`awk` (ver `indicesDeScriptDeEditor`): o padrão é o argumento de `-e`/`--regexp` ou, sem eles, o PRIMEIRO
 * argumento que não é opção. `-f ARQUIVO` NÃO é padrão: é arquivo de verdade, e continua caminho — e com `-e` ou `-f` todos
 * os argumentos soltos são arquivos. Os arquivos depois do padrão seguem passando pela regra de pasta. Para saltar o primeiro
 * "solto" certo, as opções que levam valor no token seguinte (`-A 3`, `-m 5`, `--include *.js`, `-g '!x'` do rg) são puladas.
 */
const GREP_CURTAS_COM_VALOR = new Set(['A', 'B', 'C', 'D', 'd', 'e', 'f', 'm'])
const GREP_LONGAS_COM_VALOR = new Set([
  '--after-context', '--before-context', '--context', '--devices', '--directories', '--exclude', '--exclude-from', '--exclude-dir',
  '--include', '--label', '--max-count', '--binary-files', '--regexp', '--file'
])
const RG_CURTAS_COM_VALOR = new Set(['A', 'B', 'C', 'e', 'f', 'g', 'j', 'M', 'm', 'r', 't', 'T', 'E', 'd'])
const RG_LONGAS_COM_VALOR = new Set([
  '--after-context', '--before-context', '--context', '--regexp', '--file', '--glob', '--iglob', '--max-count', '--max-columns',
  '--max-depth', '--maxdepth', '--replace', '--type', '--type-not', '--threads', '--encoding', '--sort', '--sortr', '--pre',
  '--pre-glob', '--colors', '--context-separator', '--dfa-size-limit', '--engine', '--ignore-file', '--path-separator',
  '--type-add', '--type-clear', '--regex-size-limit', '--field-context-separator', '--field-match-separator'
])
function indicesDePadraoDeGrep(seg: Segmento): Set<number> {
  const padroes = new Set<number>()
  const base = seg.nome.split(/[/\\]/).pop() ?? ''
  const ehRg = base === 'rg'
  if (!ehRg && !/^(?:grep|egrep|fgrep)$/.test(base)) return padroes
  const curtas = ehRg ? RG_CURTAS_COM_VALOR : GREP_CURTAS_COM_VALOR
  const longas = ehRg ? RG_LONGAS_COM_VALOR : GREP_LONGAS_COM_VALOR
  const args = seg.argumentos
  let padraoPorOpcao = false
  let fimDasOpcoes = false
  const soltos: number[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (fimDasOpcoes || !a.startsWith('-') || a === '-') {
      soltos.push(i)
      continue
    }
    if (a === '--') {
      fimDasOpcoes = true
      continue
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      const nome = eq > 0 ? a.slice(0, eq) : a
      if (nome === '--regexp') {
        padraoPorOpcao = true
        if (eq > 0) padroes.add(i)
        else padroes.add(++i)
      } else if (nome === '--file' || nome === '--files') {
        // --file é arquivo de padrões (caminho de verdade); `rg --files` nem tem padrão: tudo solto é pasta.
        padraoPorOpcao = true
        if (nome === '--file' && eq < 0) i++
      } else if (eq < 0 && longas.has(nome)) {
        i++
      }
      continue
    }
    for (let k = 1; k < a.length; k++) {
      const c = a[k]
      if (c === 'e') {
        padraoPorOpcao = true
        if (k < a.length - 1) padroes.add(i) // `-ePADRAO`: o resto do token é o padrão
        else padroes.add(++i)
        break
      }
      if (c === 'f') {
        padraoPorOpcao = true
        if (k === a.length - 1) i++
        break
      }
      if (curtas.has(c)) {
        if (k === a.length - 1) i++
        break
      }
    }
  }
  if (!padraoPorOpcao && soltos.length) padroes.add(soltos[0])
  return padroes
}

/** Opções do `docker run`/`exec`/`create` que levam valor no token seguinte (o valor nunca é a imagem). */
const DOCKER_COM_VALOR = new Set([
  '-e', '--env', '-v', '--volume', '-w', '--workdir', '-u', '--user', '-p', '--publish', '--name', '--network', '--net',
  '--mount', '--entrypoint', '-m', '--memory', '--env-file', '--cidfile', '-l', '--label', '--label-file', '-h', '--hostname',
  '--add-host', '--platform', '--pull', '--restart', '--cpus', '--shm-size', '--tmpfs', '--device', '--ulimit', '--log-driver',
  '--log-opt', '--security-opt', '--cap-add', '--cap-drop', '--group-add', '--ipc', '--pid', '--dns', '--stop-signal'
])

/**
 * Num `docker run`/`exec`/`create` (ou `podman`), o que é caminho DO HOST.
 * Devolve `null` quando o segmento não é um desses — aí vale a regra geral.
 *
 * O resto é caminho de DENTRO do contêiner e não diz nada sobre o chão desta
 * sessão: o valor de `-e VAR=/tmp`, o `-w /app`, o lado do contêiner de
 * `-v host:/app` e todo o comando depois da imagem (`php artisan test`). Antes
 * disto, `-e HOME=/tmp` e `-v $PWD:/app` estacionavam como "fora da pasta" — três
 * tentativas perdidas numa fase da Api do C7 (2026-10-18). Continua conferido o
 * que toca o host: a origem de `-v`/`--volume`, o `source=` de `--mount`, o
 * `--env-file`, o `--cidfile` e o `--label-file`; montar `/` segue estacionando.
 */
function caminhosDoHostNoDocker(seg: Segmento): string[] | null {
  if (!/(^|\/)(docker|podman)$/.test(seg.nome)) return null
  const sub = seg.argumentos[0]
  if (sub !== 'run' && sub !== 'exec' && sub !== 'create') return null
  const host: string[] = []
  const args = seg.argumentos
  for (let i = 1; i < args.length; i++) {
    let op = args[i]
    let valor: string | undefined
    const eq = op.startsWith('--') ? op.indexOf('=') : -1
    if (eq > 0) {
      valor = op.slice(eq + 1)
      op = op.slice(0, eq)
    } else if (DOCKER_COM_VALOR.has(op)) {
      valor = args[++i]
    } else if (/^-[a-zA-Z]{2,}$/.test(op) && DOCKER_COM_VALOR.has(`-${op.slice(-1)}`)) {
      // flags juntas, como `-it` ou `-ie`: a última pode pedir valor
      valor = args[++i]
      op = `-${op.slice(-1)}`
    } else if (op.startsWith('-')) {
      continue
    } else {
      // Primeiro argumento que não é opção: a imagem (no `exec`, o contêiner). Daqui em diante é do contêiner.
      break
    }
    if (valor === undefined) continue
    if (op === '-v' || op === '--volume') {
      const origem = valor.split(':')[0]
      if (origem) host.push(origem)
    } else if (op === '--mount') {
      for (const parte of valor.split(',')) {
        const m = /^(source|src)=(.*)$/.exec(parte)
        if (m && m[2]) host.push(m[2])
      }
    } else if (op === '--env-file' || op === '--cidfile' || op === '--label-file') {
      host.push(valor)
    }
  }
  for (const r of seg.redirecionamentos) {
    if (r.especie !== 'descritor' && r.alvo) host.push(r.alvo)
  }
  return host
}

/**
 * Os pedaços de um segmento que podem ser CAMINHO.
 *
 * O alvo de redirecionamento entra — `> /etc/passwd` continua tendo de
 * estacionar —, menos quando é duplicação de descritor. O nome do comando só
 * entra quando tem cara de caminho (`/etc/init.d/x start` age fora do chão;
 * `ls` não é lugar nenhum).
 *
 * Os argumentos são quebrados também em `=` e `,`: sem isso `dd of=/dev/sda` e
 * `--config=/etc/x` esconderiam o caminho dentro de um token só — que é
 * exatamente o buraco que trocar substring por token abriria se ninguém
 * olhasse.
 */
export function caminhosDoSegmento(seg: Segmento): string[] {
  const doContainer = caminhosDoHostNoDocker(seg)
  if (doContainer) return doContainer
  const achados: string[] = []
  if (/[/\\~]/.test(seg.nome)) achados.push(seg.nome)
  const scripts = indicesDeScriptDeEditor(seg)
  for (const i of indicesDePadraoDeGrep(seg)) scripts.add(i)
  for (const [i, arg] of seg.argumentos.entries()) {
    if (scripts.has(i)) continue
    // `VITE_BASE=/ctrle7/6.6.0/ npm run build`: variável `VITE_*` vira TEXTO no
    // bundle do Vite (a base da URL, o endereço da Api), não lugar no disco. Lida
    // como caminho, estacionava o build do Ctrle7Web por "fora da raiz" (REIN,
    // 0.1b de 2026-10-21). Só o prefixo VITE_: `PATH=/etc/x cmd` segue no chão.
    if (/^VITE_\w*=/.test(arg)) continue
    // BT (AVALIACAO-FECHAMENTO-REIN, 30/10): dentro de um script inteiro (`bash -lc '… VITE_BASE=/ctrle7/6.6.0/ VITE_API_URL=… npm
    // run build'`) a atribuição vem no meio do texto, e o corte por "=" fazia de "/ctrle7/6.6.0/ VITE_API_URL" um caminho fora da raiz.
    const semVite = /\s/.test(arg) ? arg.replace(/(^|[\s;&|(])VITE_\w*=\S*/g, '$1') : arg
    achados.push(semVite)
    if (/[=,]/.test(semVite)) {
      for (const pedaco of semVite.split(/[=,]+/)) if (pedaco) achados.push(pedaco)
    }
  }
  for (const r of seg.redirecionamentos) {
    if (r.especie !== 'descritor' && r.alvo) achados.push(r.alvo)
  }
  return achados.filter(Boolean)
}
