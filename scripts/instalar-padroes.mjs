#!/usr/bin/env node
/**
 * Instala os PADRÕES da Mikoshi como SKILLS DE USUÁRIO do Claude Code
 * (`~/.claude/skills/<nome>/SKILL.md`), cada um com um ponteiro no
 * `~/.claude/CLAUDE.md`, para valerem em QUALQUER projeto que o Jean abra no
 * Claude Code naquela máquina (pedido de 2026-09-12: "todo projeto que eu
 * trabalhe aqui no claude code, não importa se é windows, linux, vps, tenha
 * acesso a esse doc").
 *
 *   - `padrao-spec-plan`: SPEC.md e PLAN.md de atividade (docs/PADRAO-SPEC-E-PLAN.md);
 *   - `padrao-ia`: a .IA enxuta e o CLAUDE.md de repositório e projeto
 *     (docs/PADRAO-IA.md, 2026-10-19 — docs/PLANO-IA-ENXUTA.md).
 *
 * A fonte da verdade é o doc no repo; este script só o embrulha em frontmatter
 * de skill e copia. Rode de novo depois de editar um doc.
 *
 *   node scripts/instalar-padroes.mjs                       # todos, só no PC
 *   node scripts/instalar-padroes.mjs --vps                 # PC + VPS (host "mikoshi")
 *   node scripts/instalar-padroes.mjs --vps linux           # PC + outro host
 *   node scripts/instalar-padroes.mjs --so padrao-ia        # só um padrão
 *
 * Cada bloco no CLAUDE.md fica entre marcadores próprios
 * (`<!-- mikoshi:<nome> -->`) e é SUBSTITUÍDO a cada instalação — nunca
 * duplicado, e nada fora dos marcadores é tocado. Um CLAUDE.md que não existe
 * é criado só com os blocos.
 *
 * No host remoto o caminho é o mesmo (`~/.claude/...`), por `ssh`/`scp` — é a
 * conta do Jean lá, não a ponte da Mikoshi (`~/mikoshi-ponte`).
 */
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

export const PADROES = [
  {
    nome: 'padrao-spec-plan',
    doc: join(RAIZ, 'docs', 'PADRAO-SPEC-E-PLAN.md'),
    descricao:
      'O padrão de SPEC.md e PLAN.md de uma atividade da Mikoshi/Arquiteta (os comandos /exec-spec e /exec-plan). Use ao escrever, revisar ou validar uma SPEC ou um PLAN de atividade, em qualquer projeto — os campos são os que a Arquiteta recebe.',
    bloco:
      '## Atividades da Mikoshi — SPEC e PLAN\n' +
      'Ao escrever, revisar ou validar um `SPEC.md` ou um `PLAN.md` de atividade (o que a Mikoshi entrega à Arquiteta por `/exec-spec` e `/exec-plan`), siga a skill `padrao-spec-plan` (`~/.claude/skills/padrao-spec-plan/SKILL.md`): invoque `/padrao-spec-plan` para carregar o padrão. Os campos do padrão são exatamente os que as ferramentas da Arquiteta recebem — não invente seções nem deixe as obrigatórias de fora.'
  },
  {
    nome: 'padrao-ia',
    doc: join(RAIZ, 'docs', 'PADRAO-IA.md'),
    descricao:
      'O padrão das duas bases de um projeto — a base da verdade (docs/: produto, arquitetura, integrações, infra e decisões; entra só com o ok de uma pessoa) e a base de conhecimento dos agentes (docs/.IA enxuta) — e do CLAUDE.md de repositório e de projeto, com moldes e a regra de quem altera cada uma (o agente de documentação da Mikoshi decide e grava, no fim de toda atividade). Use ao criar, destilar, revisar ou atualizar uma docs/, uma .IA ou um CLAUDE.md, e ao decidir se algo de uma atividade vira documentação e em qual base.'
,
    bloco:
      '## Documentação dos projetos — as duas bases\n' +
      'Ao criar, mudar ou revisar a `docs/`, a `docs/.IA` ou o `CLAUDE.md` de um repositório ou projeto — ou ao decidir se algo feito vira documentação —, siga a skill `padrao-ia` (`~/.claude/skills/padrao-ia/SKILL.md`): invoque `/padrao-ia`. A base da verdade (`docs/`), a de conhecimento (`docs/.IA`) e o `CLAUDE.md`/`AGENTS.md` de um repositório só mudam pelo agente de documentação da Mikoshi, no fim de uma atividade (a da verdade com o ok do merge); numa sessão interativa, relate ou peça pela plataforma (pedido de documentação). Exceção: os repositórios da própria Mikoshi (`mikoshi`, `mikoshi-web`), que mudam em sessão interativa com o ok do Jean. Nunca diário, inventário do código nem relatório de review no repositório. Comente o porquê no código.'
  }
]

const argv = process.argv.slice(2)
const idxVps = argv.indexOf('--vps')
const host = idxVps >= 0 ? (argv[idxVps + 1] && !argv[idxVps + 1].startsWith('--') ? argv[idxVps + 1] : 'mikoshi') : null
const idxSo = argv.indexOf('--so')
const so = idxSo >= 0 ? argv[idxSo + 1] : null

const marcas = (nome) => [`<!-- mikoshi:${nome} -->`, `<!-- /mikoshi:${nome} -->`]

/** O SKILL.md: frontmatter + o doc inteiro (LF, sem CRLF — vale para Linux também). */
export function montarSkill(padrao, doc) {
  const corpo = doc.replace(/\r\n/g, '\n').trim()
  return `---\nname: ${padrao.nome}\ndescription: ${padrao.descricao}\n---\n\n${corpo}\n`
}

/** O CLAUDE.md com o bloco do padrão entre marcadores substituído (ou acrescentado). */
export function aplicarBloco(claudeMd, padrao) {
  const [ini, fim] = marcas(padrao.nome)
  const atual = (claudeMd ?? '').replace(/\r\n/g, '\n')
  const trecho = `${ini}\n${padrao.bloco.trim()}\n${fim}`
  const re = new RegExp(`${ini}[\\s\\S]*?${fim}`)
  if (re.test(atual)) return atual.replace(re, trecho)
  const base = atual.trim()
  return (base ? `${base}\n\n` : '') + trecho + '\n'
}

function instalarLocal(itens) {
  for (const { padrao, skill } of itens) {
    const pasta = join(homedir(), '.claude', 'skills', padrao.nome)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'SKILL.md'), skill)
  }
  const caminhoClaude = join(homedir(), '.claude', 'CLAUDE.md')
  let claude = existsSync(caminhoClaude) ? readFileSync(caminhoClaude, 'utf8') : ''
  for (const { padrao } of itens) claude = aplicarBloco(claude, padrao)
  writeFileSync(caminhoClaude, claude)
  console.log(`PC: ${itens.map((i) => i.padrao.nome).join(', ')} instalados; ${caminhoClaude} atualizado`)
}

function ssh(args, opts = {}) {
  return execFileSync('ssh', ['-o', 'BatchMode=yes', host, ...args], { encoding: 'utf8', ...opts })
}

function instalarRemoto(itens) {
  for (const { padrao, skill } of itens) {
    const tmp = join(tmpdir(), `${padrao.nome}-SKILL.md`)
    writeFileSync(tmp, skill)
    ssh([`mkdir -p ~/.claude/skills/${padrao.nome}`])
    execFileSync('scp', ['-o', 'BatchMode=yes', tmp, `${host}:~/.claude/skills/${padrao.nome}/SKILL.md`], { stdio: 'inherit' })
  }
  let claude = ''
  try {
    claude = ssh(['cat ~/.claude/CLAUDE.md 2>/dev/null || true'])
  } catch {
    claude = ''
  }
  for (const { padrao } of itens) claude = aplicarBloco(claude, padrao)
  const tmpClaude = join(tmpdir(), 'mikoshi-padroes-CLAUDE.md')
  writeFileSync(tmpClaude, claude)
  execFileSync('scp', ['-o', 'BatchMode=yes', tmpClaude, `${host}:~/.claude/CLAUDE.md`], { stdio: 'inherit' })
  const nomes = itens.map((i) => i.padrao.nome)
  const prova = ssh([`md5sum ${nomes.map((n) => `~/.claude/skills/${n}/SKILL.md`).join(' ')}; grep -c "<!-- mikoshi:" ~/.claude/CLAUDE.md`]).trim()
  console.log(`${host}: instalado — ${prova.replace(/\n/g, ' | ')}`)
}

function main() {
  const escolhidos = PADROES.filter((p) => !so || p.nome === so)
  if (!escolhidos.length) {
    console.error(`padrão desconhecido: ${so} (os que existem: ${PADROES.map((p) => p.nome).join(', ')})`)
    process.exit(1)
  }
  const itens = escolhidos.map((padrao) => {
    if (!existsSync(padrao.doc)) {
      console.error(`não achei ${padrao.doc}`)
      process.exit(1)
    }
    return { padrao, skill: montarSkill(padrao, readFileSync(padrao.doc, 'utf8')) }
  })
  instalarLocal(itens)
  if (host) instalarRemoto(itens)
}

const ehChamadaDireta = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (ehChamadaDireta) main()
