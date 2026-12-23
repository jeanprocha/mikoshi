/**
 * G.23 §2 (docs/G23-REVIEW-AVALIADO-E-TESTES.md) — "isto é RODAR OS TESTES do
 * projeto?", uma pergunta separada de "isto é leitura pura?" (`risco.ts`).
 *
 * Por que existe: o segundo teste do `/exec-plan` (G.21, 2026-09-13) mostrou a
 * Arquiteta abrindo DUAS fases inteiras só para gerar evidência, porque nem
 * `observar_projeto` nem a sessão de review conseguiam rodar `npm test` —
 * `npm test` não é leitura pura (pode escrever em `dist-teste/`, baixar
 * dependência, ter efeito colateral), então caía fora dos dois. O Jean decidiu
 * (2026-09-13): a observação da Arquiteta e a sessão de review PODEM rodar o
 * comando de teste do projeto — ver a suíte passar de verdade vale mais que
 * confiar no relato do executor.
 *
 * `risco.ts` NÃO MUDA. Este módulo é uma exceção pontual, usada só nos dois
 * lugares que o Jean autorizou (`observar_projeto` em arquiteta.ts e a trava
 * do revisor em envelope.ts) — para o resto da Mikoshi (a sessão de trabalho
 * comum, qualquer outro papel do envelope) um comando de teste continua
 * classificado como sempre foi: teste NÃO é "leitura pura".
 *
 * Puro — sem import de Electron nem do SDK — de propósito: `envelope.ts`
 * importa este módulo e é bundlado por esbuild para `ponte/envelope.bundle.mjs`
 * (`npm run build:ponte:envelope`); qualquer import fora desse mundo quebraria
 * o bundle.
 *
 * O comando de teste é o comando, sem cauda: qualquer encadeamento (`;`,
 * `&&`, `||`, `|`, redirecionamento `>`/`<`, substituição `$(...)` ou crase,
 * quebra de linha, `&` de segundo plano) reprova na hora, antes mesmo de
 * olhar os corredores — porque o comando aceito aqui roda de verdade (via
 * `/bin/sh -c`), e uma cauda escondida atrás de um "npm test" de fachada é
 * exatamente o que este módulo existe para barrar.
 */

/**
 * Qualquer caractere/sequência de encadeamento de shell — reprova o comando
 * inteiro, não importa o que vem antes. Bane `&` sozinho (não só `&&`/`& no
 * fim`) e `|` sozinho (não só `||`) de propósito: é um superconjunto mais
 * simples de testar e nenhum corredor abaixo precisa de `&` ou `|` legítimo
 * nos argumentos. `\r`/`\n` cobre quebra de linha mesmo depois do `trim()`
 * (que só tira das pontas, não do meio).
 */
const CAUDA_PROIBIDA = /[;&|<>`\r\n]|\$\(/

/**
 * Tira o CONTEÚDO LITERAL das aspas antes de procurar a cauda proibida. Dentro de aspas simples o shell não interpreta nada, então
 * `--filter='A|B'` (o `|` do regex do filtro do teste) não é pipe; lido sobre o texto cru, o comando do dev era recusado como
 * encadeamento (achado real das atividades da REIN). Só vale com as aspas BALANCEADAS: sem o fecho, o `'` pode ser apóstrofo ou erro, e o
 * que vem depois é shell de verdade — fica o texto como veio (e a recusa). Aspas duplas só quando o conteúdo não tem `$`, crase nem
 * quebra de linha (aí o shell expande). `$'…'` (ANSI-C) deixa o texto intacto: o lado certo de errar é recusar. Nada fora das aspas
 * muda — `;`, `&&`, `|`, `>` soltos continuam reprovando.
 */
function semConteudoDeAspas(texto: string): string {
  let saida = ''
  let i = 0
  while (i < texto.length) {
    const c = texto[i]!
    if (c === '\\') {
      saida += texto.slice(i, i + 2)
      i += 2
      continue
    }
    if (c === '$' && texto[i + 1] === "'") return texto
    if (c !== "'" && c !== '"') {
      saida += c
      i++
      continue
    }
    let fim = -1
    for (let j = i + 1; j < texto.length; j++) {
      if (c === '"' && texto[j] === '\\') {
        j++
        continue
      }
      if (texto[j] === c) {
        fim = j
        break
      }
    }
    if (fim < 0) return texto // aspas sem fecho: não dá para dizer onde o literal acaba
    const conteudo = texto.slice(i + 1, fim)
    if (/[\r\n]/.test(conteudo) || (c === '"' && /[$`]/.test(conteudo))) return texto
    saida += `${c}${'x'.repeat(conteudo.length)}${c}`
    i = fim + 1
  }
  return saida
}

/**
 * Os corredores comuns (G23 §2). Cada um casa o comando JÁ normalizado
 * (`normalizar`, abaixo) — âncorado nas duas pontas (`^...$`), com um bloco
 * final `(?:\s.+)?` para argumentos simples (flags, caminhos), que só chegam
 * aqui livres de `; & | < > \`` e `$(` porque `CAUDA_PROIBIDA` já rejeitou o
 * comando antes de qualquer corredor ser testado.
 */
const CORREDORES: readonly RegExp[] = [
  /^npm t(?:\s.+)?$/,
  /^npm test(?:\s.+)?$/,
  /^npm run test(?::[\w-]+)?(?:\s.+)?$/,
  /^npm run typecheck(?:\s.+)?$/,
  // `npm run lint` NÃO é corredor comum (decisão do Jean, 2026-10-25): no Ctrle7Web o `lint` é `eslint . --fix`, que
  // REESCREVE os arquivos, e um revisor somente leitura passaria a poder alterar o código. Lint (e `lint:check`, e
  // qualquer variante) só passa quando o projeto o declara em `comandosDeTeste` ou `comandosDeVerificacao`.
  /^node testar\.mjs(?:\s.+)?$/,
  /^node --test(?:\s.+)?$/,
  /^node\s+\S+\.test\.(?:mjs|js)(?:\s.+)?$/,
  /^npx vitest run(?:\s.+)?$/,
  /^npx jest(?:\s.+)?$/,
  /^npx tsc --noEmit(?:\s.+)?$/,
  /^pytest(?:\s.+)?$/,
  /^python -m pytest(?:\s.+)?$/,
  /^go test(?:\s.+)?$/,
  /^dotnet test(?:\s.+)?$/,
  /^php artisan test(?:\s.+)?$/,
  // `./` na frente é a mesma coisa; sem prefixo `VAR=valor` (nada além do corredor, e a cauda já foi barrada antes).
  /^(?:\.\/)?vendor\/bin\/phpunit(?:\s.+)?$/,
  /^cargo test(?:\s.+)?$/
]

/** `trim()` das pontas e espaços múltiplos (space/tab) → um só, sem tocar `\r`/`\n` — eles seguem vivos para `CAUDA_PROIBIDA` pegar. */
function normalizar(comando: string): string {
  return comando.trim().replace(/[ \t]+/g, ' ')
}

/**
 * Item 4 do PENDENCIAS-V2 (REIN, 27/10, fase 1 da atividade "versão no Sobre"): o `ambientes.json` declara o `docker run … -v
 * /home/jean/…/Ctrle7Api:/home/jean/…/Ctrle7Api …` com o caminho absoluto, e a fase escreveu a MESMA coisa com `"$PWD"` — não
 * casou, e a fase rodou sem teste. As grafias do diretório atual (`"$PWD"`, `'$PWD'`, `${PWD}`, `$(pwd)`, com ou sem aspas) e o
 * caminho absoluto do repositório viram um valor só (`$PWD`) ANTES de comparar. `$(pwd)` é trocado antes da guarda de cauda de
 * propósito: é a única substituição de comando que não esconde nada; `$(pwd; …)` continua barrado.
 */
const MARCA_PWD = '$PWD'
const RE_PWD = /"\$\(pwd\)"|'\$\(pwd\)'|\$\(pwd\)|"\$\{PWD\}"|'\$\{PWD\}'|\$\{PWD\}|"\$PWD"|'\$PWD'|\$PWD(?![\w])/g

function normalizarPwd(comando: string, pasta?: string): string {
  let c = comando.replace(RE_PWD, MARCA_PWD)
  const p = (pasta ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  if (p) {
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // Com ou sem aspas; `(?![\w.-])` impede `/x/api` de casar o começo de `/x/api-velha`. O `:` e o `/` que vêm depois ficam.
    c = c.replace(new RegExp(`"${esc}"|'${esc}'|${esc}(?![\\w.-])`, 'g'), MARCA_PWD)
  }
  return c
}

/** O que sobra do `$(pwd)` num comando que vai RODAR: a forma com aspas, que o `/bin/sh` expande sem abrir subshell. */
function pwdParaRodar(comando: string): string {
  return comando.replace(/"\$\(pwd\)"|'\$\(pwd\)'|\$\(pwd\)/g, '"$PWD"')
}

/**
 * `true` quando `comando` é um comando de teste aceito: um dos corredores
 * comuns acima, OU — por igualdade EXATA do texto já normalizado, ou com
 * argumentos simples quando ele termina num corredor (`argumentosParaCorredor`,
 * abaixo), ou só o SUFIXO de um embrulho declarado (`sufixoDoEmbrulho`) — um
 * item de `extras` (G23 §2: os `comandosDeTeste` que o PROJETO declara em
 * `ambientes.json`, via `src/main/ambientes.ts`). Qualquer cauda (ver
 * `CAUDA_PROIBIDA`) reprova antes de olhar corredor ou `extras` — então um
 * item de `extras` com cauda acrescentada nunca bate por igualdade exata (o
 * texto mudou) nem passa pela guarda de cauda. `pasta` é o caminho absoluto do
 * repositório, para `$PWD` e ele valerem o mesmo (item 4).
 */
export function ehComandoDeTeste(comando: string, extras: readonly string[] = [], pasta?: string, opcoes?: OpcoesDoTeste): boolean {
  if (comandoDeTesteParaRodar(comando, extras, pasta) !== null) return true
  // 14/11 (ponto 5 da avaliação da semana, E7): o núcleo, sem a cauda de status e sem o `cd` para o repositório.
  const nucleo = nucleoDoTeste(comando, opcoes)
  return nucleo !== null && comandoDeTesteParaRodar(nucleo.comando, extras, nucleo.pasta ?? pasta) !== null
}

/**
 * Onde o comando roda, para o `cd <repositório> &&` da frente (E7): a pasta da sessão (para o `cd` relativo) e as pastas que são
 * "repositório do projeto" — a da sessão e as raízes dos repositórios que o ambiente declara. Sem elas, o `cd` na frente reprova.
 */
export type OpcoesDoTeste = { cwd?: string; pastasDoProjeto?: readonly string[] }

/**
 * 14/11 (ponto 5 da avaliação da semana, E7): 7 dos 61 bloqueios "só lê" do revisor e do observador eram o TESTE do projeto escrito
 * como se escreve no terminal — com a cauda `; echo "EXIT=$?"` (para ver o código de saída) ou com `cd <repositório> &&` na frente
 * (num projeto de vários repositórios, é como se entra em cada um). O núcleo é o mesmo teste; o que se aceita em volta dele é só:
 *  - na frente, UM `cd <pasta>` + `&&`, com a pasta sem variável nem aspas abertas, resolvida contra `cwd` e DENTRO de um
 *    repositório do projeto (`pastasDoProjeto`) — o `$PWD` e o caminho do declarado passam a valer para ela;
 *  - atrás, `; echo …$?…` só com texto simples e `$?` (e o `2>&1` logo antes dela, se houver).
 * Qualquer outra cauda continua reprovando — `| tail`, `| tee`, `&& rm` (`CAUDA_PROIBIDA` vale para o núcleo). `null` quando não
 * sobra nada a tirar.
 */
function nucleoDoTeste(comando: string, opcoes?: OpcoesDoTeste): { comando: string; pasta?: string } | null {
  let c = normalizar(comando)
  let pasta: string | undefined
  let mudou = false
  const cd = /^cd\s+("[^"$`\\]+"|'[^']+'|[\w@%+.,/~-]+)\s*&&\s*/.exec(c)
  if (cd) {
    const alvo = cd[1]!.replace(/^["']|["']$/g, '')
    const resolvido = resolverPasta(alvo, opcoes?.cwd)
    const projeto = (opcoes?.pastasDoProjeto ?? []).map((p) => normalizarCaminho(p))
    if (!resolvido || !projeto.some((p) => resolvido === p || resolvido.startsWith(`${p}/`))) return null
    pasta = resolvido
    c = c.slice(cd[0].length)
    mudou = true
  }
  const eco = /\s*;\s*echo(?:\s+(?:"(?:[^"`\\$]|\$\?)*"|(?:[\w=:.,/-]|\$\?)+))+\s*$/.exec(c)
  if (eco && eco[0].includes('$?')) {
    c = c.slice(0, eco.index)
    // com a cauda de status, o `2>&1` logo antes dela (juntar o erro à saída) também sai — só duplica um descritor
    c = c.replace(/\s+2>&1\s*$/, '')
    mudou = true
  }
  return mudou && c.trim() ? { comando: c.trim(), pasta } : null
}

/** A pasta do `cd`, absoluta e normalizada: o absoluto como está, o relativo contra `cwd`. `~` e sem `cwd`: não sei. */
function resolverPasta(alvo: string, cwd?: string): string | null {
  if (alvo.startsWith('/')) return normalizarCaminho(alvo)
  if (!cwd || alvo.startsWith('~')) return null
  return normalizarCaminho(`${cwd}/${alvo}`)
}

/** Separadores e `.`/`..` resolvidos, sem tocar o disco. */
function normalizarCaminho(bruto: string): string {
  const pilha: string[] = []
  for (const parte of bruto.replace(/\\/g, '/').split('/')) {
    if (parte === '.' || (parte === '' && pilha.length)) continue
    if (parte === '..') {
      if (pilha.length > 1) pilha.pop()
      continue
    }
    pilha.push(parte)
  }
  return pilha.join('/') || '/'
}

/**
 * O comando que de fato RODA quando `comando` é aceito — `null` quando não é. É a mesma régua de `ehComandoDeTeste`, mas
 * devolvendo o texto a executar, porque desde o item 4 o que roda nem sempre é o que a fase escreveu:
 *  - casou com um declarado (igual, ou declarado + argumentos simples): roda o DECLARADO mais a cauda — o caminho absoluto e a
 *    imagem são os do `ambientes.json`, não a variante com `"$PWD"` que a fase escreveu;
 *  - citou só o sufixo de um embrulho declarado (`php artisan test --testsuite=Contrato` com `docker run … php artisan test`
 *    no ambiente): roda o embrulho mais o sufixo da fase. Na fase 4 da REIN de 27/10 o sufixo casou um corredor comum e rodou
 *    FORA do contêiner (exit 255), custando uma tentativa — por isso o embrulho vem ANTES dos corredores comuns: nunca rodar o
 *    sufixo fora dele;
 *  - corredor comum sem declarado que o embrulhe: o próprio comando, com `$(pwd)` na forma `"$PWD"`.
 */
export function comandoDeTesteParaRodar(comando: string, extras: readonly string[] = [], pasta?: string): string | null {
  const cru = normalizar(comando)
  const normalizado = normalizarPwd(cru, pasta)
  if (!normalizado || CAUDA_PROIBIDA.test(semConteudoDeAspas(normalizado))) return null
  const direto = resolverComoTeste(cru, normalizado, extras, pasta)
  if (direto !== null) return direto
  // `npm run lint --prefix <pasta>` e `npm --prefix <pasta> run lint` (2026-10-25): rodar de FORA da pasta do projeto
  // é a mesma verificação. O `--prefix` só escolhe onde o npm roda; o script continua tendo de ser um corredor ou um
  // comando que o ambiente declarou — então `npm run build --prefix x` segue recusado, e não há lista nova de scripts.
  const semPrefixo = tirarPrefixoDoNpm(normalizado)
  return semPrefixo !== null && resolverComoTeste(semPrefixo, semPrefixo, extras, pasta) !== null ? pwdParaRodar(cru) : null
}

function resolverComoTeste(cru: string, normalizado: string, extras: readonly string[], pasta?: string): string | null {
  for (const extra of extras) {
    const declarado = normalizar(extra)
    if (!declarado) continue
    const pelaDeclaracao = casaComDeclarado(declarado, normalizado, pasta)
    if (pelaDeclaracao !== null) return pelaDeclaracao
  }
  return CORREDORES.some((re) => re.test(normalizado)) ? pwdParaRodar(cru) : null
}

/**
 * O comando que roda quando `comando` (já normalizado) casa o `declarado` (já normalizado): o declarado tal como está no
 * `ambientes.json` — mais a cauda de argumentos simples, quando houver. `null` quando não casa. As três formas de casar: igual
 * (com `$PWD` e o caminho do repositório valendo o mesmo), declarado + argumentos para o corredor em que ele termina, e só o
 * sufixo-corredor do embrulho (mais argumentos). Usada por `comandoDeTesteParaRodar` e por `linhaDoComandoDaMaquina`.
 */
function casaComDeclarado(declarado: string, comando: string, pasta?: string): string | null {
  const d = normalizarPwd(declarado, pasta)
  if (d === comando) return declarado
  if (argumentosParaCorredor(d, comando)) return `${declarado}${comando.slice(d.length)}`
  const sufixo = sufixoDoEmbrulho(d)
  if (sufixo && sufixo !== d && (comando === sufixo || comando.startsWith(`${sufixo} `)) && CORREDORES.some((re) => re.test(comando))) {
    return `${declarado}${comando.slice(sufixo.length)}`
  }
  return null
}

/**
 * O corredor comum em que um comando declarado TERMINA (`docker run … php artisan test` → `php artisan test`; `ssh x npm test` →
 * `npm test`), ou `null` quando ele não termina em nenhum (um script próprio, `./scripts/suite.sh`). É o que define um
 * "embrulho" (item 4): o declarado é o embrulho, o sufixo é o corredor que roda dentro dele.
 */
function sufixoDoEmbrulho(declarado: string): string | null {
  const palavras = declarado.split(' ')
  for (let i = 0; i < palavras.length; i++) {
    const final = palavras.slice(i).join(' ')
    if (CORREDORES.some((re) => re.test(final))) return final
  }
  return null
}

/**
 * O mesmo comando do npm sem o `--prefix <pasta>` (ou `--prefix=<pasta>`), ou `null` quando não há exatamente um. A pasta é
 * um caminho simples: sem `$`, aspas nem curinga, para que o que o envelope enxerga seja o que o shell vai usar (a pasta
 * fora do chão da sessão é barrada por ele, não por aqui).
 */
function tirarPrefixoDoNpm(normalizado: string): string | null {
  if (!/^npm\s/.test(normalizado)) return null
  const achados = [...normalizado.matchAll(/\s--prefix(?:=|\s+)([\w@%+.,/~-]+)(?=\s|$)/g)]
  if (achados.length !== 1) return null
  if (/--prefix/.test(normalizado.replace(achados[0]![0], ''))) return null
  return normalizado.replace(achados[0]![0], '').replace(/\s+/g, ' ').trim()
}

/**
 * A linha do brief do executor que diz QUAL comando de teste vale nesta máquina (o do `ambientes.json`, já resolvido).
 *
 * Decisão do Jean (2026-10-24): duas vezes seguidas o executor da REIN ignorou o `docker run ...` que a fase trazia no campo
 * `teste` e seguiu a receita genérica do `CLAUDE.md` do repositório (`-e HOME=/tmp -v "$PWD":/app`), que falha na VPS — a
 * fase voltou "falhou" sem rodar teste nenhum. O comando da máquina precisa chegar como o que MANDA, não como sugestão.
 *
 * Com vários comandos no ambiente, vale o que o campo `teste` da fase cita entre crases (igual ao declarado, ou o declarado
 * mais argumentos, ou só o sufixo-corredor de um embrulho declarado — item 4, com `$PWD` e `pasta` valendo o mesmo); sem
 * citação, a lista toda. Sem comando declarado, `''` — e o brief fica como era.
 */
export function linhaDoComandoDaMaquina(comandos: readonly string[], testeDaFase = '', pasta?: string): string {
  const declarados = [...new Set(comandos.map((c) => c.trim()).filter(Boolean))]
  if (!declarados.length) return ''
  const citados = [...testeDaFase.matchAll(/`([^`]+)`/g)].map((m) => normalizarPwd(normalizar(m[1]), pasta))
  const dosCitados = declarados.filter((d) => citados.some((c) => casaComDeclarado(normalizar(d), c, pasta) !== null))
  const usar = dosCitados.length ? dosCitados : declarados
  const regra = 'ignore receitas de docker do CLAUDE.md do repositório'
  return usar.length === 1
    ? `Comando de teste desta máquina (use exatamente este; ${regra}): \`${usar[0]}\``
    : `Comandos de teste desta máquina (use exatamente um destes; ${regra}): ${usar.map((c) => `\`${c}\``).join(' ou ')}`
}

/**
 * Os comandos que o REVISOR do review final pode rodar além dos corredores comuns: os de teste do ambiente mais os de
 * VERIFICAÇÃO (`comandosDeVerificacao` do `ambientes.json`: typecheck, lint, contagem de exceções, conferência de telas).
 *
 * Decisão do Jean (2026-10-25): nos reviews de 24/10 o revisor escreveu "types:check / lint / excecoes:contar /
 * conferir:telas fora do escopo aprovado" — o `escopo_de_teste` do plano só nomeia testes, e a verificação que o projeto
 * declara ficava sem quem a rodasse. Não há regra nova no envelope: uma verificação é aceita pela MESMA `ehComandoDeTeste`
 * (igualdade do texto normalizado, ou argumentos simples no fim quando termina num corredor, e nenhuma cauda de shell), só
 * que a lista que ela recebe passa a ter os dois campos. Quem chama põe isto só no review final; o resto da Mikoshi
 * continua com a lista de teste como era.
 */
export function comandosDoRevisor(testes: readonly string[], verificacoes: readonly string[] = []): string[] {
  return [...new Set([...testes, ...verificacoes].map((c) => c.trim()).filter(Boolean))]
}

/** A instrução que acompanha a lista de verificações no brief do review final. */
export const FRASE_DAS_VERIFICACOES =
  'Rode as verificações que o diff pede (ex.: diff em `.ts` → typecheck; mudou tela → conferência de telas; mudou código com exceção contada → a contagem). Não escreva "fora do escopo" para uma verificação declarada aqui: ela é parte do review, e a que você não rodar vai em "não consegui verificar" com o motivo.'

/**
 * O parágrafo do brief do review final com as verificações declaradas, ou `''` quando o projeto não declarou nenhuma (aí o
 * brief fica exatamente como era). `porRepositorio` é o caso de um projeto com vários repositórios sem um alvo só: cada
 * repositório tem a sua lista e o revisor entra nele com `cd <pasta>` (sozinho, num comando), como nos testes. Fora disso,
 * `comandos` é a lista única, da raiz onde o revisor está.
 */
export function paragrafoDasVerificacoes(
  porRepositorio: readonly { nome: string; pasta: string; comandos: readonly string[] }[],
  comandos: readonly string[]
): string {
  const lista = (cs: readonly string[]) => cs.map((c) => `\`${c}\``).join(' · ')
  if (porRepositorio.length) {
    const reps = porRepositorio.filter((r) => r.comandos.length)
    if (reps.length) {
      return `**Verificações declaradas** (além dos testes), de DENTRO de cada repositório — \`cd <pasta>\` sozinho, num comando, e depois a verificação: ${reps.map((r) => `${r.nome} (\`cd ${r.pasta}\`): ${lista(r.comandos)}`).join('; ')}. ${FRASE_DAS_VERIFICACOES}`
    }
  }
  if (!comandos.length) return ''
  return `**Verificações declaradas** (além dos testes), só com ${comandos.length > 1 ? 'estes comandos' : 'este comando'}, da raiz onde você está, sem \`cd\`: ${lista(comandos)}. ${FRASE_DAS_VERIFICACOES}`
}

/**
 * O comando declarado, mais argumentos simples no fim, quando o declarado TERMINA num corredor comum — o
 * `docker run … ctrle7-php85-test:latest php artisan test` da Ctrle7Api aceita `--filter=X`, `--compact` ou um
 * arquivo de teste, porque o que vem depois vai para o `php artisan test`, não para o `docker`. Sem isto o
 * revisor de fase só podia rodar a suíte inteira (4 a 5 min por vez na 1.3 da REIN, 2026-10-22). Um script
 * próprio do projeto (`./scripts/suite.sh`) continua só por igualdade: os argumentos dele fazem o que ele quiser.
 */
function argumentosParaCorredor(extra: string, comando: string): boolean {
  if (!extra || !comando.startsWith(`${extra} `)) return false
  const cauda = comando.slice(extra.length)
  const palavras = extra.split(' ')
  for (let i = 0; i < palavras.length; i++) {
    const final = palavras.slice(i).join(' ')
    if (CORREDORES.some((re) => re.test(final)) && CORREDORES.some((re) => re.test(final + cauda))) return true
  }
  return false
}

/**
 * PENDENCIAS-V3 1.16 (AQ, P2b da REIN, 29/10): os comandos declarados (`comandosDeTeste` ou `comandosDeVerificacao`) que valem para
 * uma atividade, dado o `ambientes.json` já lido e o `ambiente` dela. Num projeto com vários repositórios o ambiente da atividade
 * (`homologacao`) é da ficha do PROJETO, e o arquivo de cada repositório declara os comandos sob `desenvolvimento` — a busca pelo
 * nome do ambiente voltava VAZIA a atividade inteira (21 recusas de `decidir_teste`, 7 fases com o teste fora do docker, nenhuma
 * verificação). A regra: o ambiente só manda quando ELE declara o campo; sem isso vale a união dos declarados no arquivo (comando
 * de teste é do repositório, não do ambiente — G.22). Pura: sem I/O.
 */
export function comandosDeclarados(
  ambientes: Record<string, { comandosDeTeste?: readonly string[]; comandosDeVerificacao?: readonly string[] } | undefined>,
  ambiente: string | undefined,
  campo: 'comandosDeTeste' | 'comandosDeVerificacao' = 'comandosDeTeste'
): readonly string[] {
  const doAmbiente = ambiente ? ambientes[ambiente]?.[campo] : undefined
  if (doAmbiente) return doAmbiente
  return [...new Set(Object.values(ambientes).flatMap((amb) => amb?.[campo] ?? []))]
}
