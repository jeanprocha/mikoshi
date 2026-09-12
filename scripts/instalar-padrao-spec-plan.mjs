#!/usr/bin/env node
/**
 * Instala o padrão de SPEC.md/PLAN.md (docs/PADRAO-SPEC-E-PLAN.md) como uma
 * SKILL DE USUÁRIO do Claude Code — `~/.claude/skills/padrao-spec-plan/SKILL.md`
 * — e um ponteiro no `~/.claude/CLAUDE.md`, para o padrão valer em QUALQUER
 * projeto que o Jean abra no Claude Code naquela máquina (pedido de
 * 2026-09-12: "todo projeto que eu trabalhe aqui no claude code, não importa
 * se é windows, linux, vps, tenha acesso a esse doc").
 *
 * A fonte da verdade continua sendo o doc no repo; este script só o embrulha
 * em frontmatter de skill e copia. Rode de novo depois de editar o doc.
 *
 *   node scripts/instalar-padrao-spec-plan.mjs            # só o PC
 *   node scripts/instalar-padrao-spec-plan.mjs --vps       # PC + VPS (host "mikoshi")
 *   node scripts/instalar-padrao-spec-plan.mjs --vps outro-host
 *
 * O bloco no CLAUDE.md fica entre marcadores (`<!-- mikoshi:padrao-spec-plan -->`)
 * e é SUBSTITUÍDO a cada instalação — nunca duplicado, e nada fora dos
 * marcadores é tocado. Um CLAUDE.md que não existe é criado só com o bloco.
 *
 * Na VPS o caminho é o mesmo (`~/.claude/...`), por `ssh`/`scp` — é a conta
 * do Jean lá, não a ponte da Mikoshi (`~/mikoshi-ponte`), e ele pediu.
 */
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const DOC = join(RAIZ, 'docs', 'PADRAO-SPEC-E-PLAN.md')
const NOME = 'padrao-spec-plan'
const MARCA_INI = '<!-- mikoshi:padrao-spec-plan -->'
const MARCA_FIM = '<!-- /mikoshi:padrao-spec-plan -->'

const argv = process.argv.slice(2)
const idxVps = argv.indexOf('--vps')
const host = idxVps >= 0 ? (argv[idxVps + 1] && !argv[idxVps + 1].startsWith('--') ? argv[idxVps + 1] : 'mikoshi') : null

/** O SKILL.md: frontmatter + o doc inteiro (LF, sem CRLF — vale para Linux também). */
export function montarSkill(doc) {
  const corpo = doc.replace(/\r\n/g, '\n').trim()
  return (
    '---\n' +
    `name: ${NOME}\n` +
    'description: O padrão de SPEC.md e PLAN.md de uma atividade da Mikoshi/Arquiteta (os comandos /exec-spec e /exec-plan). Use ao escrever, revisar ou validar uma SPEC ou um PLAN de atividade, em qualquer projeto — os campos são os que a Arquiteta recebe.\n' +
    '---\n\n' +
    corpo +
    '\n'
  )
}

/** O CLAUDE.md com o bloco entre marcadores substituído (ou acrescentado). */
export function aplicarBloco(claudeMd, bloco) {
  const atual = (claudeMd ?? '').replace(/\r\n/g, '\n')
  const trecho = `${MARCA_INI}\n${bloco.trim()}\n${MARCA_FIM}`
  const re = new RegExp(`${MARCA_INI}[\\s\\S]*?${MARCA_FIM}`)
  if (re.test(atual)) return atual.replace(re, trecho)
  const base = atual.trim()
  return (base ? `${base}\n\n` : '') + trecho + '\n'
}

const BLOCO =
  '## Atividades da Mikoshi — SPEC e PLAN\n' +
  'Ao escrever, revisar ou validar um `SPEC.md` ou um `PLAN.md` de atividade (o que a Mikoshi entrega à Arquiteta por `/exec-spec` e `/exec-plan`), siga a skill `padrao-spec-plan` (`~/.claude/skills/padrao-spec-plan/SKILL.md`): invoque `/padrao-spec-plan` para carregar o padrão. Os campos do padrão são exatamente os que as ferramentas da Arquiteta recebem — não invente seções nem deixe as obrigatórias de fora.'

function instalarLocal(skill) {
  const pasta = join(homedir(), '.claude', 'skills', NOME)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'SKILL.md'), skill)
  const caminhoClaude = join(homedir(), '.claude', 'CLAUDE.md')
  const anterior = existsSync(caminhoClaude) ? readFileSync(caminhoClaude, 'utf8') : ''
  writeFileSync(caminhoClaude, aplicarBloco(anterior, BLOCO))
  console.log(`PC: ${join(pasta, 'SKILL.md')} e ${caminhoClaude} atualizados`)
}

function ssh(args, opts = {}) {
  return execFileSync('ssh', ['-o', 'BatchMode=yes', host, ...args], { encoding: 'utf8', ...opts })
}

function instalarVps(skill) {
  const tmp = join(tmpdir(), `${NOME}-SKILL.md`)
  writeFileSync(tmp, skill)
  ssh([`mkdir -p ~/.claude/skills/${NOME}`])
  execFileSync('scp', ['-o', 'BatchMode=yes', tmp, `${host}:~/.claude/skills/${NOME}/SKILL.md`], { stdio: 'inherit' })
  let anterior = ''
  try {
    anterior = ssh(['cat ~/.claude/CLAUDE.md 2>/dev/null || true'])
  } catch {
    anterior = ''
  }
  const tmpClaude = join(tmpdir(), `${NOME}-CLAUDE.md`)
  writeFileSync(tmpClaude, aplicarBloco(anterior, BLOCO))
  execFileSync('scp', ['-o', 'BatchMode=yes', tmpClaude, `${host}:~/.claude/CLAUDE.md`], { stdio: 'inherit' })
  const prova = ssh([`md5sum ~/.claude/skills/${NOME}/SKILL.md; grep -c "${MARCA_INI}" ~/.claude/CLAUDE.md`]).trim()
  console.log(`VPS (${host}): instalado — ${prova.replace(/\n/g, ' | ')}`)
}

function main() {
  if (!existsSync(DOC)) {
    console.error(`não achei ${DOC}`)
    process.exit(1)
  }
  const skill = montarSkill(readFileSync(DOC, 'utf8'))
  instalarLocal(skill)
  if (host) instalarVps(skill)
}

const ehChamadaDireta = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (ehChamadaDireta) main()
