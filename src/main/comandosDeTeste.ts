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
  /^npm run lint(?:\s.+)?$/,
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
  /^cargo test(?:\s.+)?$/
]

/** `trim()` das pontas e espaços múltiplos (space/tab) → um só, sem tocar `\r`/`\n` — eles seguem vivos para `CAUDA_PROIBIDA` pegar. */
function normalizar(comando: string): string {
  return comando.trim().replace(/[ \t]+/g, ' ')
}

/**
 * `true` quando `comando` é um comando de teste aceito: um dos corredores
 * comuns acima, OU — por igualdade EXATA do texto já normalizado, ou com
 * argumentos simples quando ele termina num corredor (`argumentosParaCorredor`,
 * abaixo) — um item de `extras` (G23 §2: os `comandosDeTeste` que o PROJETO
 * declara em `ambientes.json`, via `src/main/ambientes.ts`). Qualquer cauda
 * (ver `CAUDA_PROIBIDA`) reprova antes de olhar corredor ou `extras` — então
 * um item de `extras` com cauda acrescentada nunca bate por igualdade exata
 * (o texto mudou) nem passa pela guarda de cauda.
 */
export function ehComandoDeTeste(comando: string, extras: readonly string[] = []): boolean {
  const normalizado = normalizar(comando)
  if (!normalizado || CAUDA_PROIBIDA.test(normalizado)) return false
  if (extras.some((extra) => normalizar(extra) === normalizado || argumentosParaCorredor(normalizar(extra), normalizado))) return true
  return CORREDORES.some((re) => re.test(normalizado))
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
