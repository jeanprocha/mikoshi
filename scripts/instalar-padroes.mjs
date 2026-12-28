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
 *     (docs/PADRAO-IA.md, 2026-10-19 — docs/PLANO-IA-ENXUTA.md);
 *   - `padrao-documentos`: os textos de uma task (docs/PADRAO-DOCUMENTOS.md, 2026-12-23), com o conferidor
 *     como ANEXO (scripts/conferir-documento.mjs -> conferir.mjs na pasta da skill);
 *   - `padrao-dev`: o padrão técnico de uma entrega de código (docs/PADRAO-DEV.md, 2026-12-28).
 *
 * A fonte da verdade é o doc no repo; este script só o embrulha em frontmatter
 * de skill e copia. Rode de novo depois de editar um doc.
 *
 *   node scripts/instalar-padroes.mjs                       # todos, só no PC
 *   node scripts/instalar-padroes.mjs --vps                 # PC + VPS (host "mikoshi")
 *   node scripts/instalar-padroes.mjs --vps linux           # PC + outro host
 *   node scripts/instalar-padroes.mjs --so padrao-ia        # só um padrão
 *   node scripts/instalar-padroes.mjs --conferir [--vps]     # NÃO grava: diz se o instalado é igual ao que seria instalado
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
import { createHash } from 'crypto'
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
  },
  {
    nome: 'padrao-documentos',
    doc: join(RAIZ, 'docs', 'PADRAO-DOCUMENTOS.md'),
    descricao:
      'O padrão dos textos de uma task — avaliação, dúvidas, plano para o card, conclusão, roteiro de teste, conclusão e roteiro juntos, ajuste resolvido, pedido de atividade e comentário — com um molde por tipo e o conferidor. Use ao escrever, revisar ou conferir qualquer um desses textos, em qualquer projeto.',
    // Arquivos do repositório copiados para a pasta da skill com outro nome. O conferidor roda em máquinas sem o repositório.
    anexos: [{ de: join(RAIZ, 'scripts', 'conferir-documento.mjs'), como: 'conferir.mjs' }],
    bloco:
      '## Textos da task — avaliação, dúvidas, plano, conclusão, roteiro\n' +
      'Ao gerar um texto de task (avaliação, dúvidas, plano para o card, conclusão, roteiro de teste, ajuste resolvido, pedido de atividade ou comentário para o time), siga a skill `padrao-documentos` (`~/.claude/skills/padrao-documentos/SKILL.md`): invoque `/padrao-documentos`. Grave o arquivo na pasta de textos do projeto, com o nome do padrão, e rode o conferidor (`node ~/.claude/skills/padrao-documentos/conferir.mjs <arquivo>`) antes de entregar. O bloco "Textos da task" do `CLAUDE.md` do projeto diz as menções, o ambiente de teste e a pasta.'
  },
  {
    nome: 'padrao-dev',
    doc: join(RAIZ, 'docs', 'PADRAO-DEV.md'),
    descricao:
      'O padrão técnico de uma entrega de código: o que ler antes, o escopo, as regras de código e de comentário, como provar, como revisar, o commit e o que registrar (pendência, decisão, fato para a documentação). Use ao escrever, revisar ou entregar código num projeto, com ou sem atividade da plataforma.',
    bloco:
      '## Entrega de código — o padrão técnico\n' +
      'Ao escrever, revisar ou entregar código num projeto (numa atividade ou por conta), siga a skill `padrao-dev` (`~/.claude/skills/padrao-dev/SKILL.md`): invoque `/padrao-dev`. Ela diz o que ler antes, o escopo, as regras de código, a prova, o review, o commit e o que registrar.'
  }
]

/** Os argumentos da linha de comando. `--vps` sem nome de host usa "mikoshi". */
export function lerArgumentos(argv) {
  const idxVps = argv.indexOf('--vps')
  const host = idxVps >= 0 ? (argv[idxVps + 1] && !argv[idxVps + 1].startsWith('--') ? argv[idxVps + 1] : 'mikoshi') : null
  const idxSo = argv.indexOf('--so')
  const so = idxSo >= 0 ? argv[idxSo + 1] : null
  return { host, so, conferir: argv.includes('--conferir') }
}

const marcas = (nome) => [`<!-- mikoshi:${nome} -->`, `<!-- /mikoshi:${nome} -->`]

/** O SKILL.md: frontmatter + o doc inteiro (LF, sem CRLF — vale para Linux também). */
export function montarSkill(padrao, doc) {
  const corpo = doc.replace(/\r\n/g, '\n').trim()
  return `---\nname: ${padrao.nome}\ndescription: ${padrao.descricao}\n---\n\n${corpo}\n`
}

/** O trecho do bloco como fica no CLAUDE.md, marcadores incluídos. */
function trechoDoBloco(padrao) {
  const [ini, fim] = marcas(padrao.nome)
  return `${ini}\n${padrao.bloco.trim()}\n${fim}`
}

/** O CLAUDE.md com o bloco do padrão entre marcadores substituído (ou acrescentado). */
export function aplicarBloco(claudeMd, padrao) {
  const [ini, fim] = marcas(padrao.nome)
  const atual = (claudeMd ?? '').replace(/\r\n/g, '\n')
  const trecho = trechoDoBloco(padrao)
  const re = new RegExp(`${ini}[\\s\\S]*?${fim}`)
  if (re.test(atual)) return atual.replace(re, trecho)
  const base = atual.trim()
  return (base ? `${base}\n\n` : '') + trecho + '\n'
}

/** O bloco do padrão como está num CLAUDE.md (marcadores incluídos), ou null se não está lá. */
export function blocoInstalado(claudeMd, padrao) {
  const [ini, fim] = marcas(padrao.nome)
  const m = new RegExp(`${ini}[\\s\\S]*?${fim}`).exec((claudeMd ?? '').replace(/\r\n/g, '\n'))
  return m ? m[0] : null
}

const md5 = (conteudo) => createHash('md5').update(conteudo).digest('hex')

/** Lê os documentos e anexos do repositório e monta o que seria instalado. `ler` existe para a suíte. */
export function montarItens(padroes, ler = readFileSync) {
  return padroes.map((padrao) => ({
    padrao,
    skill: montarSkill(padrao, ler(padrao.doc, 'utf8')),
    // Buffer, não texto: o anexo tem de chegar byte a byte igual, e o md5 do remoto é sobre os bytes.
    anexos: (padrao.anexos ?? []).map((a) => ({ como: a.como, conteudo: ler(a.de) }))
  }))
}

/** Grava as skills, os anexos e os blocos do CLAUDE.md global sob `home`. Nada fora dos marcadores é tocado. */
export function instalarLocal(itens, home = homedir()) {
  for (const { padrao, skill, anexos } of itens) {
    const pasta = join(home, '.claude', 'skills', padrao.nome)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'SKILL.md'), skill)
    for (const a of anexos) writeFileSync(join(pasta, a.como), a.conteudo)
  }
  const caminhoClaude = join(home, '.claude', 'CLAUDE.md')
  let claude = existsSync(caminhoClaude) ? readFileSync(caminhoClaude, 'utf8') : ''
  for (const { padrao } of itens) claude = aplicarBloco(claude, padrao)
  mkdirSync(dirname(caminhoClaude), { recursive: true })
  writeFileSync(caminhoClaude, claude)
  return caminhoClaude
}

/**
 * Compara, de forma pura, o que está instalado com o que seria instalado.
 * `estado`: { skills: { <nome>: { skillMd: texto|null, anexos: { <como>: md5|null } } }, claudeMd: texto|null }.
 * Devolve, por padrão, a lista do que difere (vazia = igual).
 */
export function compararComEstado(itens, estado) {
  return itens.map(({ padrao, skill, anexos }) => {
    const dif = []
    const instalada = estado.skills?.[padrao.nome] ?? { skillMd: null, anexos: {} }
    if (instalada.skillMd === null) dif.push('SKILL.md não está instalado')
    else if (instalada.skillMd.replace(/\r\n/g, '\n') !== skill) dif.push('SKILL.md difere')
    for (const a of anexos) {
      const atual = instalada.anexos?.[a.como] ?? null
      if (atual === null) dif.push(`anexo ${a.como} não está instalado`)
      else if (atual !== md5(a.conteudo)) dif.push(`anexo ${a.como} difere`)
    }
    const bloco = blocoInstalado(estado.claudeMd, padrao)
    if (bloco === null) dif.push('bloco do CLAUDE.md não está instalado')
    else if (bloco !== trechoDoBloco(padrao)) dif.push('bloco do CLAUDE.md difere')
    return { padrao: padrao.nome, diferencas: dif }
  })
}

/** Uma linha por padrão: "<máquina>  <padrão>: igual" ou "difere (o quê)". */
export function relatarConferencia(maquina, resultados) {
  return resultados.map((r) => `${maquina}  ${r.padrao}: ${r.diferencas.length ? `difere (${r.diferencas.join('; ')})` : 'igual'}`)
}

/** Lê o que está instalado nesta máquina, sob `home`, sem gravar nada. */
export function lerEstadoLocal(itens, home = homedir()) {
  const lerOuNull = (c) => (existsSync(c) ? readFileSync(c) : null)
  const skills = {}
  for (const { padrao, anexos } of itens) {
    const pasta = join(home, '.claude', 'skills', padrao.nome)
    const skillMd = lerOuNull(join(pasta, 'SKILL.md'))
    skills[padrao.nome] = {
      skillMd: skillMd === null ? null : skillMd.toString('utf8'),
      anexos: Object.fromEntries(anexos.map((a) => [a.como, (() => { const b = lerOuNull(join(pasta, a.como)); return b === null ? null : md5(b) })()]))
    }
  }
  const claude = lerOuNull(join(home, '.claude', 'CLAUDE.md'))
  return { skills, claudeMd: claude === null ? null : claude.toString('utf8') }
}

/**
 * Lê o que está instalado no host remoto, só leitura (`cat`, `md5sum`). `executar(comando)` roda um comando
 * no host e devolve a saída (lança se o comando falhar): a suíte injeta um executor local, sem ssh.
 */
export function lerEstadoRemoto(itens, executar) {
  const tentar = (cmd) => {
    try {
      return executar(cmd)
    } catch {
      return null
    }
  }
  const skills = {}
  for (const { padrao, anexos } of itens) {
    const pasta = `~/.claude/skills/${padrao.nome}`
    const anexosMd5 = {}
    for (const a of anexos) {
      const saida = tentar(`md5sum ${pasta}/${a.como}`)
      anexosMd5[a.como] = saida ? saida.trim().split(/\s+/)[0] : null
    }
    skills[padrao.nome] = { skillMd: tentar(`cat ${pasta}/SKILL.md`), anexos: anexosMd5 }
  }
  return { skills, claudeMd: tentar('cat ~/.claude/CLAUDE.md') }
}

function executarNoHost(host) {
  return (comando) => execFileSync('ssh', ['-o', 'BatchMode=yes', host, comando], { encoding: 'utf8' })
}

function instalarRemoto(itens, host) {
  const ssh = executarNoHost(host)
  const scp = (de, para) => execFileSync('scp', ['-o', 'BatchMode=yes', de, `${host}:${para}`], { stdio: 'inherit' })
  for (const { padrao, skill, anexos } of itens) {
    const tmp = join(tmpdir(), `${padrao.nome}-SKILL.md`)
    writeFileSync(tmp, skill)
    ssh(`mkdir -p ~/.claude/skills/${padrao.nome}`)
    scp(tmp, `~/.claude/skills/${padrao.nome}/SKILL.md`)
    for (const a of anexos) {
      const tmpAnexo = join(tmpdir(), `${padrao.nome}-${a.como}`)
      writeFileSync(tmpAnexo, a.conteudo)
      scp(tmpAnexo, `~/.claude/skills/${padrao.nome}/${a.como}`)
    }
  }
  let claude = ''
  try {
    claude = ssh('cat ~/.claude/CLAUDE.md 2>/dev/null || true')
  } catch {
    claude = ''
  }
  for (const { padrao } of itens) claude = aplicarBloco(claude, padrao)
  const tmpClaude = join(tmpdir(), 'mikoshi-padroes-CLAUDE.md')
  writeFileSync(tmpClaude, claude)
  scp(tmpClaude, '~/.claude/CLAUDE.md')
  const arquivos = itens.flatMap(({ padrao, anexos }) => [`~/.claude/skills/${padrao.nome}/SKILL.md`, ...anexos.map((a) => `~/.claude/skills/${padrao.nome}/${a.como}`)])
  const prova = ssh(`md5sum ${arquivos.join(' ')}; grep -c "<!-- mikoshi:" ~/.claude/CLAUDE.md`).trim()
  console.log(`${host}: instalado — ${prova.replace(/\n/g, ' | ')}`)
}

function main() {
  const { host, so, conferir } = lerArgumentos(process.argv.slice(2))
  const escolhidos = PADROES.filter((p) => !so || p.nome === so)
  if (!escolhidos.length) {
    console.error(`padrão desconhecido: ${so} (os que existem: ${PADROES.map((p) => p.nome).join(', ')})`)
    process.exit(1)
  }
  for (const padrao of escolhidos) {
    for (const caminho of [padrao.doc, ...(padrao.anexos ?? []).map((a) => a.de)]) {
      if (!existsSync(caminho)) {
        console.error(`não achei ${caminho}`)
        process.exit(1)
      }
    }
  }
  const itens = montarItens(escolhidos)
  if (conferir) {
    // Só leitura, aqui e no host: nada é gravado.
    const linhas = relatarConferencia('PC ', compararComEstado(itens, lerEstadoLocal(itens)))
    if (host) linhas.push(...relatarConferencia(host, compararComEstado(itens, lerEstadoRemoto(itens, executarNoHost(host)))))
    console.log(linhas.join('\n'))
    process.exit(linhas.some((l) => l.includes(': difere')) ? 1 : 0)
  }
  const caminhoClaude = instalarLocal(itens)
  console.log(`PC: ${itens.map((i) => i.padrao.nome).join(', ')} instalados; ${caminhoClaude} atualizado`)
  if (host) instalarRemoto(itens, host)
}

const ehChamadaDireta = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (ehChamadaDireta) main()
