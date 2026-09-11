/**
 * A lista de pacotes que TODO script `scripts/testar-*.mjs` que bundla algo
 * de `src/main/**` com `esbuild` precisa passar em `external` — achado em
 * 2026-09-11 quando `npm run test:documentos` (que bundla
 * `src/main/arquivosVps.ts`, e este importa `sshVps.ts`) crashava com
 * `Dynamic require of "net" is not supported`: `ssh2` é CommonJS com
 * `require` dinâmico (`net`, `crypto`, …), e o `esbuild` não sabe transformar
 * isso para ESM — precisa ficar de fora do bundle e ser resolvido pelo
 * `node_modules` real em tempo de execução, do jeito que
 * `scripts/testar-memoria-trabalho.mjs` já fazia com
 * `@anthropic-ai/claude-agent-sdk` antes desta lista existir.
 *
 * Os seis, e por que cada um está aqui (confira com
 * `grep -rl "from '<pacote>'" src/main/*.ts`, refeito em 2026-09-11):
 *  - `ssh2`: `sshVps.ts` (a conexão persistente da VPS, G.15).
 *  - `@anthropic-ai/claude-agent-sdk`: `agent.ts`, `arquiteta.ts`,
 *    `ferramentas.ts` e toda a família `ferramentas*.ts`, `conversa.ts`,
 *    `subagenteProjeto.ts`, `index.ts`, `briefingManha.ts`,
 *    `reflexaoDiaria.ts`, `conversas.ts`.
 *  - `zod`: junto do SDK em `arquiteta.ts`/`ferramentas*.ts` — puro (não
 *    precisaria ser externo por `require` dinâmico), mas fica na lista porque
 *    QUALQUER schema declarado com `tool()` precisa ser a MESMA instância de
 *    zod que o SDK usa por dentro (`instanceof`), e bundlar uma cópia própria
 *    quebraria isso em silêncio.
 *  - `ws`: `mesa.ts` (o servidor da mesa local).
 *  - `@lydell/node-pty`: `index.ts`/`terminais.ts` (o terminal embutido —
 *    binário nativo, nunca bundlável).
 *  - `electron`: `autenticacao.ts`, `buscaGoogle.ts`, `contexto.ts`,
 *    `hud.ts`, `index.ts`, `mesa.ts`, `overlaySpike.ts`, `percepcao.ts` — só
 *    existe dentro do processo do app; um teste seco de Node puro não tem
 *    o módulo `electron` nenhum para resolver.
 *
 * Uso: `external: [...(externosDoScript ?? []), ...EXTERNOS_DE_TESTE]` na
 * chamada de `buildSync`/`build`. Declarar um externo que o arquivo bundlado
 * não importa não quebra nada — o `esbuild` só ignora o que não usa.
 */
export const EXTERNOS_DE_TESTE = [
  'ssh2',
  '@anthropic-ai/claude-agent-sdk',
  'zod',
  'ws',
  '@lydell/node-pty',
  'electron'
]
