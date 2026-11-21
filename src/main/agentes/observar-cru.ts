/**
 * O modo `cru` do `observar_projeto` (15/11, avaliação de 14/11, item 5.2/I1): a leitura de trecho que quem chama já sabe onde está
 * roda DIRETO, sem o observador (modelo), e volta a saída crua. Medido em 14/11: cada observação com modelo leva de 23 a 44 s; na
 * atividade 1, 4 observações somaram 2m01 dos 4 min de máquina da perna do plano, e o techlead escreveu "Sem o conteúdo útil. Leio o cru.".
 *
 * Segurança (o principal): sem modelo no meio, ninguém "decide" por quem lê — então o filtro é MAIS estreito que o do modo normal.
 * Só passa o que (1) o tokenizador da casa (`comando.ts`) lê inteiro, sem substituição, `bash -c`, atribuição de ambiente nem escrita;
 * (2) começa por um programa da lista curta abaixo, com as opções que executam ou gravam fora; (3) o classificador de risco da casa
 * (`risco.ts`) diz que é leitura; (4) só cita caminho dentro dos repositórios do projeto. O envelope (`envelope.ts`, o mesmo do
 * observador) ainda decide por cima, no handler — segredo (`.env`, `~/acessos`, arquivos protegidos) continua barrado por ele.
 * Nada aqui afrouxa `risco.ts`, `comando.ts` ou `envelope.ts`.
 */
import { isAbsolute, relative, resolve } from 'path'
import { caminhosDoSegmento, tokenizar } from '../comando'
import { classificar } from '../risco'

/** Teto da saída crua devolvida (todos os comandos juntos), em caracteres. */
export const TETO_DA_SAIDA_CRUA = 12_000

/** Programas de leitura aceitos no cru. 16/11 (rodada 7 da REIN, achado 2): `cut`, `sort` e `uniq` entram — a contagem de ocorrências (`grep … | cut -d: -f1 | sort | uniq -c`) os usa; escrita por `-o`/`>`/`tee`/arquivo de saída do `uniq` segue barrada abaixo. 21/11: `awk` entra SÓ como leitura (ver `recusaDoAwkNoCru`). O resto (find, xargs, interpretadores, teste) vai pelo modo normal. */
const PROGRAMAS_DO_CRU = new Set(['grep', 'egrep', 'fgrep', 'rg', 'sed', 'cat', 'head', 'tail', 'ls', 'wc', 'cut', 'sort', 'uniq', 'awk', 'git', 'md5sum', 'sha1sum', 'sha256sum', 'sha512sum'])

/**
 * Subcomandos do git que só leem. `-C <pasta>`, `--no-pager` e `-P` valem antes do subcomando.
 * 17/11 (REIN, Api por base): `merge-base`, `rev-list`, `ls-tree`, `describe`, `count-objects` e `check-ignore` entram. O classificador de
 * risco (`GIT_LEITURA`, risco.ts) já os dava como leitura; só esta lista, mais estreita, os barrava: `git merge-base HEAD origin/homolog`
 * foi recusado duas vezes (plano e techlead) e a Arquiteta pagou um observador de 35 s para rodar cinco comandos de git.
 * `merge-tree` fica de fora: grava objetos.
 * 20/11: `cat-file` entra (`-t`, `-s`, `-e`, `-p`, `<tipo> <objeto>`, `--batch`, `--batch-check` só imprimem; `git cat-file blob <sha> | md5sum` é como se prova que o
 * arquivo do commit é o do disco, e foi recusado). O classificador (`GIT_LEITURA`) passou a dar como leitura; `--batch-command`, `--textconv` e `--filters` seguem
 * barrados nos dois lugares (ver `GIT_LEITURA_COM_EFEITO`). `md5sum`/`sha*sum` entram como filtro de pipe e de arquivo: só leem e imprimem o resumo.
 */
const GIT_DE_LEITURA = new Set(['log', 'show', 'diff', 'status', 'ls-files', 'blame', 'rev-parse', 'grep', 'shortlog', 'diff-tree', 'show-ref', 'merge-base', 'rev-list', 'ls-tree', 'describe', 'count-objects', 'check-ignore', 'cat-file'])

/**
 * `git branch` no modo cru: só as formas que listam. Sem argumento, ou só com opções de listagem (`--show-current`, `-a`, `-r`, `-v`, `-vv`,
 * `--format=`, `--sort=`, `--no-color`); argumento que não é opção (um padrão, um commit) só junto de `--list`/`-l`, `--contains`,
 * `--no-contains`, `--merged`, `--no-merged` ou `--points-at` — sem um deles, `git branch nome` CRIA a branch. `null` = pode.
 */
const OPCAO_DE_LISTAGEM_DO_BRANCH = /^(?:--show-current|-a|--all|-r|--remotes|-v|-vv|--verbose|--list|-l|--no-color|--color(?:=\w+)?|--no-column|--column(?:=[\w,]+)?|--format=.*|--sort=.*|--abbrev(?:=\d+)?|--no-abbrev|--ignore-case|-i|--contains|--no-contains|--merged|--no-merged|--points-at)$/
const BRANCH_QUE_ACEITA_ARGUMENTO = new Set(['--list', '-l', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at'])
export function recusaDoGitBranchNoCru(resto: readonly string[]): string | null {
  const opcoes = resto.filter((a) => a.startsWith('-'))
  const outros = resto.filter((a) => !a.startsWith('-'))
  const fora = opcoes.find((a) => !OPCAO_DE_LISTAGEM_DO_BRANCH.test(a))
  if (fora) return `git branch ${fora} não é leitura: no cru o git branch só lista (--show-current, -a, -r, -v, --list <padrão>, --contains, --merged)`
  if (outros.length && !opcoes.some((a) => BRANCH_QUE_ACEITA_ARGUMENTO.has(a))) return `git branch ${outros[0]} criaria a branch: no cru o git branch só lista (para filtrar por nome, git branch --list '${outros[0]}')`
  return null
}

/**
 * 21/11: o teste de uma fase de documentação era `awk '/^## /{getline b; if (b !~ /…/) print NR": "$0}' docs/.IA/ARMADILHAS.md` e o techlead
 * levou duas recusas do cru ("awk" fora da lista) — o auditor de formato por awk é a leitura que ele mais precisa. O `risco.ts` aqui vê o
 * comando com as aspas neutralizadas, então NÃO enxerga o programa do awk: a recusa do que escreve ou executa tem de ser feita aqui, nos
 * argumentos já sem aspas. Barra: programa em arquivo (`-f`), `-i inplace`, extensões e opções que gravam (`-l`, `-E`, `-o`, `-p`, `-d`, `-e`),
 * `-v` com cara de comando, e no programa `system(`, `| "cmd"`, `|&`, `| getline`, `getline <` e `print`/`printf` redirecionado (`>`, `>>`, `|`).
 * `getline var` simples (a próxima linha da entrada) e comparação com `>` dentro de condição ou de parênteses seguem leitura.
 */
export function recusaDoAwkNoCru(args: readonly string[]): string | null {
  let programa: string | null = null
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (programa !== null) break
    if (a === '--') {
      programa = args[i + 1] ?? null
      break
    }
    if (a === '-F') {
      i++
      continue
    }
    if (/^-F./.test(a)) continue
    if (a === '-v' || a === '--assign' || /^-v./.test(a) || /^--assign=/.test(a)) {
      const valor = a === '-v' || a === '--assign' ? (args[++i] ?? '') : a.replace(/^-v|^--assign=/, '')
      if (/[|><;`]|\bsystem\b/.test(valor)) return 'awk -v com cara de comando (| > < ; crase, system): o valor monta comando'
      continue
    }
    if (a === '-f' || /^--file\b/.test(a) || /^-f./.test(a)) return 'awk sem -f (programa em arquivo: não dá para ler o que ele faz)'
    if (/^-i/.test(a) || /^--(?:in-place|include)\b/.test(a)) return 'awk sem -i/--in-place (grava no arquivo)'
    if (a.startsWith('-') && a !== '-') return `awk sem a opção ${a} (só -F e -v no cru)`
    programa = a
  }
  if (programa === null) return 'awk sem programa'
  if (/\bsystem\s*\(/.test(programa) || /\|\s*&|\|\s*getline\b|\|\s*"/.test(programa) || /\bgetline\b[^;{}\n]*</.test(programa) || /@(?:load|include)\b/.test(programa)) return 'o programa do awk executa comando ou lê arquivo (system, | "cmd", |&, getline <): no cru o awk só lê a entrada'
  for (const m of programa.matchAll(/\bprintf?\b/g)) {
    let nivel = 0
    let texto = false
    for (let i = m.index! + m[0].length; i < programa.length; i++) {
      const c = programa[i]!
      if (texto) {
        if (c === '\\') i++
        else if (c === '"') texto = false
        continue
      }
      if (c === '"') texto = true
      else if (c === '(') nivel++
      else if (c === ')') {
        if (nivel === 0) break
        nivel--
      } else if (c === ';' || c === '}' || c === '\n') break
      else if (nivel === 0 && (c === '>' || c === '|')) return 'o print do awk redireciona a saída (> >> |): no cru o awk só imprime na saída'
    }
  }
  return null
}

/** Uma parte do script do `sed -n`: endereço (número, `$` ou /regex/), opcionalmente `,endereço`, e só o comando `p`. */
const PARTE_DE_SED = /^\s*(?:\d+|\$|\/[^/]+\/)(?:\s*,\s*(?:\d+|\$|\/[^/]+\/))?\s*p\s*$/

/** O comando tem um `&` sozinho (segundo plano)? `&&` e os descritores `2>&1`/`>&2` não contam. */
function temSegundoPlano(neutralizado: string): boolean {
  const semDescritor = neutralizado.replace(/\d*>&\d*-?|&>>?/g, '').replace(/&&/g, '')
  return /&/.test(semDescritor)
}

/** O caminho tem cara de caminho que sai de onde a sessão roda (absoluto, `~`, `..` como pasta, unidade do Windows)? */
function pareceCaminhoQueSai(p: string): boolean {
  if (p.startsWith('/') || p.startsWith('\\') || p.startsWith('~')) return true
  if (/^[A-Za-z]:[\\/]/.test(p)) return true
  return p.split(/[\\/]/).includes('..')
}

function dentroDe(raiz: string, alvo: string): boolean {
  const r = relative(raiz, alvo)
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

/** Os argumentos de um segmento do git depois das opções globais: o subcomando e o resto. */
function subcomandoDoGit(argumentos: string[]): { sub: string | null; resto: string[]; globais: string[]; erro?: string } {
  const globais: string[] = []
  let i = 0
  while (i < argumentos.length) {
    const a = argumentos[i]
    if (a === '--no-pager' || a === '-P') {
      i++
      continue
    }
    if (a === '-C' && i + 1 < argumentos.length) {
      globais.push(argumentos[i + 1])
      i += 2
      continue
    }
    if (a.startsWith('-')) return { sub: null, resto: [], globais, erro: `a opção global "${a}" do git não vale no modo cru` }
    break
  }
  return { sub: argumentos[i] ?? null, resto: argumentos.slice(i + 1), globais }
}

/**
 * Por que este comando NÃO pode rodar no modo cru — ou `null` se pode. `raizes` são as pastas onde o comando pode citar caminho
 * (os repositórios do projeto, mais as pastas da atividade e do backlog que o observador também lê); `cwd` é onde roda.
 */
export function motivoDeRecusaDoCru(comando: string, cwd: string, raizes: readonly string[]): string | null {
  const texto = comando.trim()
  if (!texto) return 'comando vazio'
  if (/[\r\n]/.test(texto)) return 'uma linha só por comando (sem quebra de linha)'
  // O classificador da casa lê o comando com o conteúdo entre aspas neutralizado (`sed -n '1,15p;55,66p'` não é encadeamento).
  const neutralizado = texto.replace(/'([^']*)'|"((?:\\.|[^"\\])*)"/g, (b: string, s?: string, d?: string) => `${b[0]}${'x'.repeat((s ?? d ?? '').length)}${b[0]}`)
  // O tokenizador lê como o `sh` (barra invertida escapa): `C:\x` viraria `C:x` e o caminho sumiria da conferência. O cru roda no Linux da VPS.
  if (/(?:^|[\s"'=])[A-Za-z]:\\/.test(texto)) return 'caminho do Windows (C:\\…) fora dos repositórios do projeto'
  if (temSegundoPlano(neutralizado)) return 'sem `&` (segundo plano)'
  const risco = classificar('Bash', { command: neutralizado })
  if (risco.classe !== 'livre') return `não é leitura pura (${risco.motivo})`

  const segmentos = tokenizar(texto)
  if (!segmentos.length) return 'não consegui ler o comando'
  // 20/11: `cd <pasta> && grep …` é como o agente escreve quando o repositório não é o da sessão; foi recusado ("cd" não está na lista). Entra `cd`
  // SÓ como PRIMEIRO trecho, com UM alvo, que resolve para dentro das raízes permitidas; ele vira a base dos trechos seguintes. Sem alvo,
  // `cd -`, `cd ~`, variável e opção continuam recusados. Se o `cd` falhar (alvo inexistente) e o separador for `;`, os trechos seguintes rodam
  // na pasta da sessão — por isso o caminho de cada um é conferido contra as DUAS bases, e só passa se estiver dentro das raízes nas duas.
  let base = cwd
  for (const [indice, seg] of segmentos.entries()) {
    if (!seg.nome) continue
    if (seg.derivado || seg.deSubstituicao || seg.comSubstituicao) return 'sem `$(…)`, crase nem `bash -c`: cada comando é escrito por inteiro'
    if (seg.atribuicoes.length) return 'sem variável de ambiente no começo do comando'
    for (const r of seg.redirecionamentos) {
      if (r.especie === 'descritor') continue
      if (r.especie === 'escrita' && r.alvo === '/dev/null') continue
      return `sem redirecionamento ("${r.operador} ${r.alvo}")`
    }
    if (seg.nome === 'cd') {
      if (indice !== 0) return '"cd" só vale como primeiro comando (cd <pasta do projeto> && …)'
      if (seg.saidaEmPipe) return '"cd" não vai para um pipe'
      const alvo = seg.argumentos[0]
      if (seg.argumentos.length !== 1 || !alvo) return '"cd" precisa de UMA pasta do projeto (sem "cd" sozinho, "cd -" nem opções)'
      if (alvo.startsWith('-') || alvo.startsWith('~') || /[$*?[\]{}]/.test(alvo)) return `"cd ${alvo}" não vale no cru: só uma pasta dentro dos repositórios do projeto, sem ~, variável nem glob`
      const destino = resolve(cwd, alvo)
      if (!raizes.some((r) => dentroDe(r, destino))) return `o caminho "${alvo}" sai dos repositórios do projeto`
      base = destino
      continue
    }
    if (!PROGRAMAS_DO_CRU.has(seg.nome)) return `"${seg.nome}" não está na lista do cru (${[...PROGRAMAS_DO_CRU].join(', ')}); use o modo normal`
    const args = seg.argumentos

    if (seg.nome === 'sed') {
      if (!args.includes('-n')) return 'sed só com -n e o comando p (sed -n \'10,40p\' arquivo)'
      // Só `-n` sozinho: qualquer outra opção curta junta (`-ni`, `-ne`) ou longa (`--in-place`, `--file`) pode gravar ou ler script de fora.
      if (args.some((a) => (/^-[a-zA-Z]+$/.test(a) && a !== '-n') || /^--(?:in-place|file|expression|separate|null-data)/.test(a))) return 'sed só com -n, sozinho (sem -i, -f, -e, -s)'
      const naoOpcoes = args.filter((a) => !a.startsWith('-'))
      const script = naoOpcoes[0] ?? ''
      if (!script.split(';').every((p) => PARTE_DE_SED.test(p))) return 'o script do sed só pode ser endereço + p (ex.: \'10,40p\' ou \'/padrão/p\')'
    }
    if (seg.nome === 'awk') {
      const recusa = recusaDoAwkNoCru(args)
      if (recusa) return recusa
    }
    // `sort -o arq` / `--output` grava; `--compress-program`/`-T` executam ou escrevem fora; `uniq entrada saida` grava no 2º argumento.
    if (seg.nome === 'sort' && args.some((a) => /^--(?:output|compress-program|temporary-directory)/.test(a) || /^-[a-zA-Z]*[oT]/.test(a) && !a.startsWith('--'))) return 'sort sem -o/--output, -T nem --compress-program (gravam ou executam)'
    if (seg.nome === 'uniq' && args.filter((a) => !a.startsWith('-')).length > 1) return 'uniq com um arquivo só (o segundo argumento seria o arquivo de saída, que ele grava)'
    if (seg.nome === 'rg' && args.some((a) => /^--(?:pre|pre-glob|hostname-bin)\b/.test(a))) return 'rg sem --pre (executa programa)'
    if (seg.nome === 'git') {
      const g = subcomandoDoGit(args)
      if (g.erro) return g.erro
      // 17/11 (REIN, Web e nginx por base): `git branch --show-current` foi recusado ("git branch não está na lista") e a Arquiteta ficou sem saber
      // em que branch o clone estava. `branch` entra só nas formas que LISTAM; criar, apagar, renomear e mudar o upstream seguem fora.
      if (g.sub === 'branch') {
        const recusa = recusaDoGitBranchNoCru(g.resto)
        if (recusa) return recusa
      } else if (!g.sub || !GIT_DE_LEITURA.has(g.sub)) return `git ${g.sub ?? ''} não está na lista do cru (${[...GIT_DE_LEITURA].join(', ')}, branch só para listar)`
      if (g.resto.some((a) => /^--output\b|^--ext-diff\b|^--open-files-in-pager\b|^-O/.test(a))) return 'git sem --output, --ext-diff nem -O (gravam ou executam)'
    }
  }

  // Caminho só dentro dos repositórios do projeto (relativo sem `..` já está em `cwd`, que é um deles).
  // Depois de um `cd`, o relativo vale contra a pasta dele E contra a da sessão (ver acima); o `cd` em si já foi conferido.
  const bases = base === cwd ? [cwd] : [base, cwd]
  for (const seg of segmentos) {
    if (seg.nome === 'cd') continue
    const extras = seg.nome === 'git' ? subcomandoDoGit(seg.argumentos).globais : []
    for (const p of [...caminhosDoSegmento(seg), ...extras]) {
      if (p === '/dev/null' || !pareceCaminhoQueSai(p)) continue
      if (p.startsWith('~')) return `o caminho "${p}" sai dos repositórios do projeto`
      for (const b of bases) {
        const alvo = resolve(b, p)
        if (!raizes.some((r) => dentroDe(r, alvo))) return `o caminho "${p}" sai dos repositórios do projeto`
      }
    }
  }
  return null
}

/**
 * Junta a saída crua de cada comando e corta no teto, com o aviso. Com mais de um comando cada trecho vem sob `$ <comando>`.
 * O corte é do conjunto, na ordem: o que sobra de teto vai ao próximo comando; quem não coube é dito pelo nome.
 */
export function juntarSaidaCrua(itens: readonly { comando: string; saida: string; codigo: number }[], teto = TETO_DA_SAIDA_CRUA): { texto: string; cortou: boolean } {
  const varios = itens.length > 1
  const partes: string[] = []
  let usado = 0
  let cortou = false
  const naoCaberam: string[] = []
  for (const it of itens) {
    const cabeca = varios ? `$ ${it.comando}${it.codigo !== 0 ? ` (saiu ${it.codigo})` : ''}\n` : it.codigo !== 0 ? `(saiu ${it.codigo})\n` : ''
    const sobra = teto - usado - cabeca.length
    if (sobra <= 0) {
      cortou = true
      naoCaberam.push(it.comando)
      continue
    }
    if (it.saida.length > sobra) {
      cortou = true
      partes.push(`${cabeca}${it.saida.slice(0, sobra)}\n[… saída cortada: ${sobra} de ${it.saida.length} caracteres; peça um trecho menor (sed -n 'a,bp', grep -n com caminho, git diff -- arquivo)]`)
      usado = teto
    } else {
      partes.push(`${cabeca}${it.saida}`)
      usado += cabeca.length + it.saida.length + 2
    }
  }
  if (naoCaberam.length) partes.push(`[… sem espaço no teto de ${teto} caracteres para: ${naoCaberam.map((c) => `\`${c}\``).join(', ')}; rode-os em outra chamada]`)
  return { texto: partes.join('\n\n'), cortou }
}
