#!/usr/bin/env node
/** `npm run test:chats-codigo-antigo` — o aviso do implantador sobre chats de projeto com código anterior ao da ponte (21/11). Seco. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chatsAtrasados, fechoDeImports, servicosDoChat, textoDoAviso } from './chats-com-codigo-antigo.mjs'

let falhas = 0
function ok(nome, cond, det = '') {
  if (cond) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${det ? `\n      ${String(det).slice(0, 800)}` : ''}`)
  }
}

// chatsAtrasados
const arq = [{ caminho: '/p/a.mjs', mtimeMs: 2000 }, { caminho: '/p/b.mjs', mtimeMs: 5000 }]
let r = chatsAtrasados({ arquivos: arq, servicos: [{ unidade: 'velho', desdeMs: 1000 }, { unidade: 'novo', desdeMs: 6000 }, { unidade: 'semdata', desdeMs: NaN }] })
ok('serviço mais velho que o arquivo entra', r.some((x) => x.unidade === 'velho'))
ok('serviço mais novo não entra', !r.some((x) => x.unidade === 'novo'))
ok('serviço sem data é ignorado', !r.some((x) => x.unidade === 'semdata'))
r = chatsAtrasados({ arquivos: arq, servicos: [{ unidade: 'meio', desdeMs: 3000 }] })
ok('vale o arquivo MAIS NOVO (3000 < 5000 entra)', r.length === 1 && r[0].arquivo === '/p/b.mjs' && r[0].mtimeMs === 5000)

// fechoDeImports e o comando
const dir = mkdtempSync(join(tmpdir(), 'fecho-'))
try {
  writeFileSync(join(dir, 'entrada.mjs'), `import a from './a.mjs'\nimport fs from 'node:fs'\nimport { q } from '@anthropic-ai/claude-agent-sdk'\nimport x from './nao-existe.mjs'\nconst m = await import('./dinamico.mjs')\nexport * from './reexp'\n`)
  writeFileSync(join(dir, 'a.mjs'), `import { e } from './entrada.mjs'\nimport b from './b.mjs'\n`)
  writeFileSync(join(dir, 'b.mjs'), `export const b = 1\n`)
  writeFileSync(join(dir, 'dinamico.mjs'), `export const d = 1\n`)
  writeFileSync(join(dir, 'reexp.mjs'), `export const r = 1\n`)
  writeFileSync(join(dir, 'fora.mjs'), `export const f = 1\n`)
  mkdirSync(join(dir, 'sub'))
  const nomes = fechoDeImports(join(dir, 'entrada.mjs')).map((c) => c.slice(dir.length + 1)).sort()
  ok('segue import estático, export from e import() literal, recursivo', ['a.mjs', 'b.mjs', 'dinamico.mjs', 'entrada.mjs', 'reexp.mjs'].every((n) => nomes.includes(n)), nomes.join(','))
  ok('ignora pacote, arquivo inexistente e o que ninguém importa', nomes.length === 5, nomes.join(','))
  ok('import circular não repete', new Set(nomes).size === nomes.length)

  const comando = join(import.meta.dirname, 'chats-com-codigo-antigo.mjs')
  ok('comando sem conversa-projeto.mjs sai 0 e não imprime nada', execFileSync('node', [comando, dir], { encoding: 'utf8' }) === '')
  ok('comando com pasta inexistente sai 0 e não imprime nada', execFileSync('node', [comando, join(dir, 'nao/existe')], { encoding: 'utf8' }) === '')
} finally {
  rmSync(dir, { recursive: true, force: true })
}

// servicosDoChat
const falso = (cmd, args) => {
  if (args.includes('list-units'))
    return 'mikoshi-conversa@rein.service loaded active running Chat rein\nmikoshi-conversa.service loaded active running Persona\nmikoshi-conversa@mikoshi.service loaded active running Chat mikoshi\n'
  return args[2] === 'mikoshi-conversa@rein.service' ? 'Sun 2026-11-15 23:21:05 UTC\n' : 'Sun 2026-11-15 20:21:05 -03\n'
}
const s = servicosDoChat({ executar: falso })
ok('lê as duas unidades com @', s.length === 2 && s[0].unidade === 'mikoshi-conversa@rein.service' && s[1].unidade === 'mikoshi-conversa@mikoshi.service', JSON.stringify(s))
ok('não inclui a persona sem @', !s.some((x) => x.unidade === 'mikoshi-conversa.service'))
ok('data em UTC convertida', s[0].desdeMs === Date.UTC(2026, 10, 15, 23, 21, 5), s[0].desdeMs)
ok('data com fuso -03 convertida para o mesmo instante', s[1].desdeMs === Date.UTC(2026, 10, 15, 23, 21, 5), s[1].desdeMs)
ok('executar que lança devolve []', servicosDoChat({ executar: () => { throw new Error('sem systemd') } }).length === 0)

// textoDoAviso
ok('aviso vazio para lista vazia', textoDoAviso([]) === '')
const t = textoDoAviso([
  { unidade: 'mikoshi-conversa@rein.service', desdeMs: Date.UTC(2026, 10, 15, 23, 21), arquivo: '/p/conversa-projeto.mjs', mtimeMs: Date.UTC(2026, 10, 20, 12, 23) },
  { unidade: 'mikoshi-conversa@mikoshi.service', desdeMs: Date.UTC(2026, 10, 15, 23, 21), arquivo: '/p/conversa-projeto.mjs', mtimeMs: Date.UTC(2026, 10, 20, 12, 23) },
])
ok('cabeçalho com a contagem', t.startsWith('== ATENÇÃO: 2 chat(s) rodam código anterior ao da ponte'))
ok('uma linha por unidade, em UTC', t.includes('mikoshi-conversa@rein.service: no ar desde 2026-11-15 23:21Z; conversa-projeto.mjs é de 2026-11-20 12:23Z') && t.includes('mikoshi-conversa@mikoshi.service: no ar desde'))
ok('linha do "Para valer"', /Para valer, com o ok do Jean.*systemctl --user restart <unidade>/.test(t))

// fiação no implantador
const sh = readFileSync(join(import.meta.dirname, 'implantar-ponte.sh'), 'utf8')
const linhas = sh.split('\n')
const iNada = linhas.findIndex((l) => l.includes('== nada difere'))
const iConf = linhas.findIndex((l) => l.includes('if [ "$ACAO" = "conferir" ]; then'))
const iPronto = linhas.findIndex((l) => l.includes('== pronto'))
const chama = (i) => i >= 0 && linhas.slice(i, i + 4).some((l) => l.trim() === 'avisar_chats_atrasados')
ok('o .sh chama o aviso no "nada difere"', chama(iNada))
ok('o .sh chama o aviso no conferir', chama(iConf))
ok('o .sh chama o aviso depois do "pronto"', chama(iPronto))
ok('o .sh define a função com o comando', /avisar_chats_atrasados\(\) \{[\s\S]*chats-com-codigo-antigo\.mjs "\$PONTE" \|\| true/.test(sh))
ok('o .sh segue em LF', !sh.includes('\r'))

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
process.exit(falhas ? 1 : 0)
