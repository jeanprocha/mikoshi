#!/usr/bin/env node
/**
 * O DOCUMENTADOR DE FUNDO (FLUXO-V3 F4/F5, docs/FLUXO-V3.md §4, 30/10/2026) — a trilha de fundo que escreve a base de
 * CONHECIMENTO (`docs/.IA`, `CLAUDE.md`, `AGENTS.md`) de cada repositório tocado por uma atividade, DEPOIS do merge, sem
 * segurar ninguém.
 *
 * O problema que resolve: na quinta atividade da REIN os dois fechamentos gastaram 38 min de Opus escrevendo `.IA` enquanto o
 * merge esperava — a atividade fechava quando a prosa terminava, não quando o merge era aprovado. Agora a Arquiteta deixa na
 * pasta da atividade o que a documentação precisa saber (`observacoes/para-documentar.md`, gravado por `concluir_atividade`)
 * e este arquivo faz o resto, no mesmo molde do historiador (`ponte/historiador.mjs`): fila de um por vez, erro nunca derruba
 * a ponte, `fechar()` com teto antes do `processo-fim`.
 *
 * `iniciarDocumentador({ home, emitir, modelo, rodarSessao, deploy })` devolve `{ aoConcluir({ slug, pasta? }), fechar() }`.
 * `ponte-arquiteta.mjs` chama `aoConcluir` SEM `await` (fire-and-forget) quando `concluir_atividade` TERMINA sem erro
 * (`criarOuvinteDoDocumentador`: o `ferramenta-resultado` com `ok`). A pasta é resolvida NA HORA (`resolverPasta` do
 * historiador: `backlog/<slug>` se já arquivou, `atividades/<slug>` senão).
 *
 * O que faz, por atividade e por repositório tocado que NÃO é `somenteLeitura`:
 *  (a) confere que o clone está limpo e na base (`git status --porcelain` vazio, `HEAD` = a base do cabeçalho); se não,
 *      `documentador-pulou` com o motivo e segue para o próximo repositório — nunca mexe num clone que não está como o merge
 *      deixou;
 *  (b) roda UMA sessão de documentação (Sonnet) com `query()` do SDK direto — a ponte não tem o `rodarExecutor` de
 *      `arquiteta.ts` — só com Read/Grep/Glob/Edit/Write, Bash negado, e um `canUseTool` que recusa qualquer Edit/Write fora
 *      de `docs/.IA/**` (ou `.IA/**` no projeto antigo, ver `pastaIA` em `src/main/pastaIA.ts`), do `CLAUDE.md` e do
 *      `AGENTS.md` da raiz — e também fora das partes LOCAIS da .IA (`environment/`, `state/`, `rascunho/`, que não são
 *      versionadas: `.git/info/exclude`);
 *  (c) depois da sessão mede `git status --porcelain -uall`: qualquer caminho fora do permitido ABORTA sem commit
 *      (`documentador-erro` com a lista). Desde 02/11 o que a sessão abortada escreveu vai como patch para
 *      `observacoes/documentacao-pendente.md` e é desfeito SÓ nesses caminhos (`guardarEDesfazer`): o clone estava limpo em (a),
 *      e um clone sujo trava a próxima atividade. Senão `git add` só desses caminhos e `git commit -m "docs(.IA): armadilhas e
 *      decisões — <título>"` (sem slug nem trailer: o repositório do projeto não fala da plataforma);
 *  (d) o push segue a ficha de acessos (G.22, `deploy`): `autonomo` (REIN, protótipo) → `git push origin <base>`;
 *      `jean` (DKT, o merge é dele) → NÃO commita na base: a sessão roda numa worktree temporária da base, o diff vai para
 *      `observacoes/documentacao-pendente.md` da atividade e sai `documentador-pendente` — o clone não fica sujo nem com
 *      commit local que `devolverClonesABase` não saberia levar;
 *  (e) emite `{ event: 'documentacao', slug, repositorio, arquivos, commit, push, custoUsd }` (a web mostra numa linha da
 *      Frequência da atividade concluída) e escreve no `historico.md` da atividade a seção
 *      `#### Documentação de fundo — <repo> (HH:MM)` com marcador `<!-- documentador: <repo> -->` para não duplicar.
 *
 * Regras para não sair do trilho (FLUXO-V3 §4): a `.IA` enxuta de `docs/PLANO-IA-ENXUTA.md` continua valendo (teto por
 * arquivo; atualiza, não acumula); o que precisa de ok humano (ADR, base da verdade) nunca vai por aqui — o documentador
 * lista como pendência no relato; o commit fica restrito à base de conhecimento por guarda dupla (o `canUseTool` na hora
 * de escrever e o `git status` antes de commitar).
 *
 * `rodarSessao`/`agora` são injetáveis só para `scripts/testar-documentador.mjs`; em produção é o `query()` de verdade.
 */
import { execFileSync } from 'child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, isAbsolute, join, relative, resolve } from 'path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { resolverPasta } from './historiador.mjs'

/** A mesma frase de `REGRA_DE_IDIOMA` em `src/main/metodologia.ts` — repetida pelo mesmo motivo do historiador (este `.mjs` roda solto na VPS). */
const REGRA_DE_IDIOMA =
  'Escreva tudo em português do Brasil, inclusive a `description` dos comandos. Não traduza nomes de código, comandos nem a saída de programas.'

/** O arquivo que `concluir_atividade` grava (`ARQUIVO_PARA_DOCUMENTAR` em `ferramentas-fechamento.ts`) e o que este fundo deixa quando não pode commitar. */
const ARQUIVO_PARA_DOCUMENTAR = 'para-documentar.md'
const ARQUIVO_PENDENTE = 'documentacao-pendente.md'
/**
 * Avaliação de 30/10 (documentador): o teto é POR REPOSITÓRIO, não para a fila inteira — a Api levou 4m15s com dois repositórios em
 * série e, no teto único de 5 min, `sair(0)` matava a sessão no meio da escrita e o clone ficava sujo e sem aviso. Ao estourar, a
 * sessão é abortada, sai `documentador-erro` com os arquivos que ficaram modificados (nada é limpo nem commitado) e a fila segue
 * para o próximo repositório. (Proposto para `TETOS_DOS_AGENTES` como `documentadorPorRepositorioMs`; este `.mjs` roda solto na VPS.)
 */
export const TIMEOUT_POR_REPOSITORIO_MS = 4 * 60_000
export const TIMEOUT_MAXIMO_POR_REPOSITORIO_MS = 10 * 60_000
/**
 * 04/11: as notas de 11,6 KB do Serviço estouraram os 4 min na Api, e a documentação se perdeu. O teto cresce com o que há para documentar: 30 s por KB. Pura.
 */
export function tetoPelasNotas(notas) {
  return Math.min(TIMEOUT_MAXIMO_POR_REPOSITORIO_MS, TIMEOUT_POR_REPOSITORIO_MS + Math.ceil(String(notas ?? '').length / 1024) * 30_000)
}
/** Nunca trava o `processo-fim` por mais que isto esperando a fila: dois repositórios no teto de cada um, mais o git. */
const TIMEOUT_FECHAR_MS = 2 * TIMEOUT_MAXIMO_POR_REPOSITORIO_MS + 60_000
/** Quanto do índice da .IA (README.md) e do para-documentar.md entra no pedido — o resto o documentador lê com Read. */
const JANELA_DO_INDICE = 6000
const JANELA_DAS_NOTAS = 12_000
/** Teto de turnos da sessão: documentação de uma atividade cabe em poucas dezenas de leituras e escritas. */
const MAX_TURNOS = 60
/** As partes da .IA que não são documento nem versionadas (`PARTES_LOCAIS_DA_IA`, `src/main/pastaIA.ts`). */
const PARTES_LOCAIS_DA_IA = new Set(['environment', 'state', 'rascunho'])
const MODELO_PADRAO = 'claude-sonnet-5'
/**
 * 02/11 (decisão do Jean): o repositório do projeto não fala da plataforma — nem na mensagem de commit. Saíram o trailer
 * `Documentador-da-Mikoshi: <slug>` e o slug da atividade; a mensagem diz o assunto (o título da atividade).
 */
export function mensagemDoCommit(titulo) {
  const t = String(titulo ?? '').replace(/\s+/g, ' ').trim().slice(0, 90)
  return t ? `docs(.IA): armadilhas e decisões — ${t}` : 'docs(.IA): armadilhas e decisões de desenvolvimento'
}
/** O sentinela da corrida entre a sessão e o teto por repositório. */
const ESTOUROU_O_TETO = Symbol('estourou o teto por repositório')

function horaAgora() {
  const d = new Date()
  const dois = (n) => String(n).padStart(2, '0')
  return `${dois(d.getHours())}:${dois(d.getMinutes())}`
}

/** `git -C <pasta> ...` sem prompt de senha e com teto de tempo; `{ ok, saida }` como o `git()` de `arquiteta.ts`. */
function git(pasta, args, { timeoutMs = 60_000 } = {}) {
  try {
    const saida = execFileSync('git', ['-C', pasta, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    })
    // Só o fim é aparado: a primeira linha de `status --porcelain` COMEÇA com espaço (` M CLAUDE.md`) e um `trim()` a comia
    // (achado do teste seco: o caminho saía "LAUDE.md" e a guarda recusava um arquivo permitido).
    return { ok: true, saida: String(saida).replace(/\s+$/, '') }
  } catch (err) {
    const texto = String(err?.stderr || err?.stdout || err?.message || err).trim()
    return { ok: false, saida: texto }
  }
}

/**
 * O cabeçalho mecânico de `para-documentar.md`: o bloco ```json que `textoParaDocumentar` (`ferramentas-fechamento.ts`) grava —
 * `{ slug, titulo, data, repositorios: [{ nome, pasta, base?, somenteLeitura? }], fases: [{ numero, nome, repositorio?, arquivosTocados }] }`.
 * Tolera CRLF. `null` quando não há bloco ou ele não é JSON. Pura (exportada para o teste).
 */
export function lerParaDocumentar(texto) {
  const normalizado = String(texto ?? '').replace(/\r\n/g, '\n')
  const m = normalizado.match(/```json\s*\n([\s\S]*?)```/)
  if (!m) return null
  try {
    const obj = JSON.parse(m[1])
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.repositorios)) return null
    return obj
  } catch {
    return null
  }
}

/** As notas da Arquiteta (a seção "## Notas da Arquiteta" até o bloco json), para o pedido. */
function notasDoParaDocumentar(texto) {
  const normalizado = String(texto ?? '').replace(/\r\n/g, '\n')
  const inicio = normalizado.indexOf('## Notas da Arquiteta')
  if (inicio === -1) return ''
  const fim = normalizado.indexOf('```json', inicio)
  return normalizado.slice(inicio, fim === -1 ? undefined : fim).trim()
}

/**
 * Avaliação de 30/10 (documentador): os repositórios que as notas da Arquiteta citam pelo nome. Quando as notas citam ao menos um,
 * o que elas NÃO citam é pulado sem abrir sessão (o Web gastou US$ 0,24 para concluir que as notas eram todas da Api). Sem nenhum
 * nome nas notas, todos entram (as notas falam do trabalho, não dos repositórios). Pura, exportada para o teste.
 */
export function repositoriosCitadosNasNotas(notas, nomes) {
  const texto = String(notas ?? '')
  if (!texto.trim()) return []
  // Palavra inteira (caso-insensível): "Api" dentro de "Ctrle7Api" ou "a" dentro de "nada" não é citação.
  const cita = (nome) => new RegExp(`(^|[^\\p{L}\\p{N}_])${String(nome).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'iu').test(texto)
  return (Array.isArray(nomes) ? nomes : []).filter((n) => n && cita(n))
}

/** A linha "Não documentei: …" com que o relato termina (o que o modelo decidiu deixar de fora e por quê), até `max` caracteres; '' sem ela. Pura. */
export function naoDocumenteiDoRelato(relato, max = 600) {
  const m = /n[aã]o documentei\s*:\s*([\s\S]*)$/i.exec(String(relato ?? ''))
  if (!m) return ''
  return m[1].replace(/\s+/g, ' ').trim().slice(0, max)
}

/**
 * Onde a `.IA` deste repositório mora, relativo à raiz: `docs/.IA` (o padrão desde 17/10); a `.IA` da raiz só quando ela existe
 * e a nova não (`pastaIA`, `src/main/pastaIA.ts` — copiado porque este arquivo roda solto na VPS).
 */
export function prefixoDaIA(pastaRepositorio) {
  if (existsSync(join(pastaRepositorio, 'docs', '.IA'))) return 'docs/.IA'
  if (existsSync(join(pastaRepositorio, '.IA'))) return '.IA'
  return 'docs/.IA'
}

/**
 * 06/11 (quarta atividade teste, `duplicar`): a `.IA` do Laboratório está no `.git/info/exclude` (projeto antigo). O git não a
 * enxerga: a worktree temporária nasceu sem ela, o documentador escreveu `.IA/README.md` e `.IA/ARMADILHAS.md` lá, o `status`
 * não os viu e a worktree foi descartada com eles — o patch só levou `CLAUDE.md` e `AGENTS.md`, apontando para um índice que
 * não existe. Com a `.IA` fora do git ela é conhecimento LOCAL: a worktree recebe uma cópia antes da sessão, e o que a sessão
 * escreveu volta ao clone direto, sem commit.
 */
export function iaForaDoGit(pastaRepositorio, prefixoIA) {
  return git(pastaRepositorio, ['check-ignore', '-q', `${prefixoIA}/README.md`]).ok
}

/** Os arquivos da `.IA` (menos as partes locais) com o conteúdo: `{ 'README.md': '…' }`, relativos ao prefixo. Pura de leitura. */
export function arquivosDaIA(raiz, prefixoIA) {
  const base = join(raiz, prefixoIA)
  const out = {}
  if (!existsSync(base)) return out
  const andar = (dir) => {
    for (const nome of readdirSync(dir)) {
      const cheio = join(dir, nome)
      const rel = relative(base, cheio).replace(/\\/g, '/')
      if (PARTES_LOCAIS_DA_IA.has(rel.split('/')[0])) continue
      const st = statSync(cheio)
      if (st.isDirectory()) andar(cheio)
      else if (st.isFile() && st.size <= 512 * 1024) out[rel] = readFileSync(cheio, 'utf8')
    }
  }
  andar(base)
  return out
}

/** Grava em `destino/<prefixo>` os arquivos de `depois` que não existem ou mudaram em relação a `antes`. Devolve os caminhos gravados. */
export function copiarIAMudada(antes, depois, destino, prefixoIA) {
  const gravados = []
  for (const [rel, conteudo] of Object.entries(depois)) {
    if (antes[rel] === conteudo) continue
    const alvo = join(destino, prefixoIA, rel)
    mkdirSync(dirname(alvo), { recursive: true })
    writeFileSync(alvo, conteudo, 'utf8')
    gravados.push(`${prefixoIA}/${rel}`)
  }
  return gravados
}

/**
 * O caminho (absoluto ou relativo à raiz do repositório) é da base de CONHECIMENTO que este fundo pode escrever?
 * `docs/.IA/**` (ou `.IA/**`, conforme `prefixoIA`) menos as partes locais, `CLAUDE.md` e `AGENTS.md` da raiz. Caso-insensível
 * (Windows) e com barras normalizadas. Pura (exportada para o teste).
 */
export function caminhoPermitido(pastaRepositorio, prefixoIA, caminho) {
  const bruto = String(caminho ?? '').trim().replace(/^"|"$/g, '')
  if (!bruto) return false
  const rel = (isAbsolute(bruto) ? relative(pastaRepositorio, bruto) : relative(pastaRepositorio, resolve(pastaRepositorio, bruto))).replace(/\\/g, '/')
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false
  const baixo = rel.toLowerCase()
  if (baixo === 'claude.md' || baixo === 'agents.md') return true
  const prefixo = `${String(prefixoIA).replace(/\\/g, '/').toLowerCase()}/`
  if (!baixo.startsWith(prefixo)) return false
  const dentro = baixo.slice(prefixo.length)
  const primeiraParte = dentro.split('/')[0]
  if (!primeiraParte) return false
  return !PARTES_LOCAIS_DA_IA.has(primeiraParte)
}

/** As linhas de `git status --porcelain -uall` viram caminhos relativos (em rename, o destino). Pura (exportada para o teste). */
export function caminhosDoPorcelain(saida) {
  const caminhos = []
  for (const linha of String(saida ?? '').split('\n')) {
    if (!linha.trim()) continue
    // `XY caminho` (dois códigos de estado e um espaço). Se alguém aparou o espaço inicial (` M x` → `M x`), ainda lê certo.
    const m = /^(?:[ MTADRCU?!]{2} |[MTADRCU?!] )(.*)$/.exec(linha)
    let caminho = (m ? m[1] : linha.slice(3)).trim()
    const seta = caminho.indexOf(' -> ')
    if (seta !== -1) caminho = caminho.slice(seta + 4)
    caminho = caminho.replace(/^"|"$/g, '')
    if (caminho) caminhos.push(caminho)
  }
  return caminhos
}

/** O pedido ao modelo: o system prompt (as regras de casa) e o prompt do usuário (o que esta atividade deixou). Puras, exportadas para o teste. */
export function systemPromptDoDocumentador({ repositorio, prefixoIA }) {
  return [
    REGRA_DE_IDIOMA,
    '',
    `Você é o DOCUMENTADOR DE FUNDO da Mikoshi. Você atualiza a base de conhecimento dos agentes do repositório **${repositorio}** a partir do que uma atividade que acabou de ser mergeada deixou. Ninguém está esperando por você: trabalhe com calma, mas escreva pouco.`,
    '',
    '## O que você pode escrever',
    '',
    `- Só \`${prefixoIA}/**\` (fora de \`environment/\`, \`state/\` e \`rascunho/\`, que são locais), o \`CLAUDE.md\` e o \`AGENTS.md\` da raiz. Qualquer outro arquivo é recusado pela plataforma — código, \`docs/\` fora da \`.IA\`, README.`,
    '- Sem Bash, sem commit, sem push: o commit é da plataforma, só com os arquivos acima.',
    '',
    '## Como escrever (docs/PLANO-IA-ENXUTA.md e a skill padrao-ia)',
    '',
    `- Leia primeiro o \`${prefixoIA}/README.md\` (o índice) e o \`docs/PLANO-IA-ENXUTA.md\` do repositório, se existirem: lá está o teto de tamanho por arquivo (CLAUDE.md ≤ 120 linhas; o README da .IA ≤ 40; a .IA inteira em algumas centenas de linhas). Respeite o teto: se não cabe, tire o que ficou velho.`,
    '- ATUALIZE, não acumule: cada fato num lugar só. Se a atividade mudou um contrato, corrija a frase que o descrevia — não acrescente uma segunda versão ao lado.',
    '- Nunca diário da atividade, inventário do código nem relatório de review. O que entra é o que um agente precisaria saber na PRÓXIMA sessão: armadilha, regra de negócio, mapa de onde mora o quê, comando novo, decisão com o porquê.',
    '- Confira cada fato no código antes de escrever (Read/Grep). O que não conseguir confirmar, não escreva: diga no relato.',
    '- O que precisa de ok humano NÃO escreva: uma decisão que mereceria ADR, uma regra que mudaria a base da verdade (`docs/produto`, `docs/arquitetura`, `docs/decisoes`) — liste como pendência no seu relato final, com o arquivo onde ela deveria entrar.',
    '- Decisão já aceita (ADR existente) não se edita.',
    '- Se nada do que a atividade fez merece entrar na base de conhecimento, não escreva nada e diga por quê.',
    '',
    '## Como terminar',
    '',
    'Termine com o resumo arquivo por arquivo: o que mudou em cada um (uma linha), e as pendências que precisam de ok humano (ADR, base da verdade), se houver.',
    // Avaliação de 30/10 (documentador): as notas 4–7 da Api não foram escritas em lugar nenhum e ninguém soube — o que fica de fora é dito.
    'A ÚLTIMA linha do relato é sempre "Não documentei: …" — o que das notas você decidiu deixar de fora e por quê (já estava na base da verdade, não confirmou no código, não é conhecimento de agente); se não deixou nada de fora, "Não documentei: nada". Essa linha vai para o historico.md da atividade.'
  ].join('\n')
}

export function promptDoDocumentador({ slug, titulo, repositorio, prefixoIA, notas, arquivosTocados, indice, semBase = [] }) {
  const tocados = arquivosTocados.length ? arquivosTocados.map((a) => `- \`${a}\``).join('\n') : '- (nenhum arquivo medido nas fases)'
  return [
    `# Documentar a atividade \`${slug}\` — ${titulo}`,
    '',
    `Repositório: **${repositorio}**. A atividade já foi mergeada na base; o que ela mudou está no clone em que você está (\`git\` não está disponível para você — leia os arquivos).`,
    '',
    '## Arquivos que as fases tocaram neste repositório',
    '',
    tocados,
    '',
    ...(semBase.length ? [`## Repositórios sem base própria`, '', `${semBase.join(', ')} só aceita(m) escrita na pasta do código, sem \`.IA\`. As armadilhas e os mapas dele(s) que estiverem nas notas entram aqui, em \`${prefixoIA}/ARMADILHAS.md\`, com o nome do repositório no item.`, ''] : []),
    '## O que a Arquiteta deixou para você',
    '',
    (notas || '(a Arquiteta não deixou notas — decida pelo diff: leia os arquivos tocados e compare com o que a .IA diz deles)').slice(0, JANELA_DAS_NOTAS),
    '',
    `## Índice atual da base de conhecimento (\`${prefixoIA}/README.md\`)`,
    '',
    '```',
    (indice || '(não existe ainda — crie o README.md da .IA com o mapa mínimo, ≤ 40 linhas)').slice(0, JANELA_DO_INDICE),
    '```',
    '',
    'Atualize só o que a atividade mudou de verdade. Termine com o resumo arquivo por arquivo.'
  ].join('\n')
}

/**
 * A sessão de verdade: `query()` do SDK com `cwd` no repositório (ou na worktree), só leitura + Edit/Write, Bash negado, e o
 * `canUseTool` que decide cada escrita pelo caminho. `permissionMode: 'default'` e Edit/Write FORA de `allowedTools` de
 * propósito: é o que faz o SDK perguntar ao `canUseTool` a cada escrita (em `allowedTools` elas passariam sem pergunta).
 * `MIKOSHI_SESSAO=executor` é o que `ponte-trabalho.mjs` já põe na sessão do `documentar`: os hooks dos repositórios
 * (`docs-protegidos.sh`) leem isso.
 */
async function rodarSessaoComOSdk({ cwd, systemPrompt, prompt, modelo, podeEscrever, abortController = new AbortController() }) {
  const sessao = query({
    prompt,
    options: {
      model: modelo,
      cwd,
      systemPrompt,
      // Avaliação de 30/10: o teto por repositório aborta a sessão por aqui (`documentarRepositorio`), em vez de deixá-la correr até `sair(0)`.
      abortController,
      tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write'],
      allowedTools: ['Read', 'Grep', 'Glob'],
      disallowedTools: ['Bash', 'Agent', 'Task', 'WebFetch', 'WebSearch', 'NotebookEdit', 'MultiEdit', 'TodoWrite', 'Skill', 'ScheduleWakeup', 'ListAgents'],
      permissionMode: 'default',
      maxTurns: MAX_TURNOS,
      env: { ...process.env, MIKOSHI_SESSAO: 'executor' },
      canUseTool: async (toolName, input) => {
        if (toolName === 'Read' || toolName === 'Grep' || toolName === 'Glob') return { behavior: 'allow', updatedInput: input }
        if (toolName === 'Edit' || toolName === 'Write') {
          const alvo = String(input?.file_path ?? '')
          return podeEscrever(alvo)
            ? { behavior: 'allow', updatedInput: input }
            : { behavior: 'deny', message: `Fora da base de conhecimento: o documentador de fundo só escreve em docs/.IA/** (fora de environment/, state/, rascunho/), CLAUDE.md e AGENTS.md da raiz — ${alvo} não é. O que precisa de ok humano vai como pendência no seu relato.` }
        }
        return { behavior: 'deny', message: `${toolName} não está disponível na sessão de documentação de fundo (só Read, Grep, Glob, Edit, Write).` }
      }
    }
  })
  let resultado = ''
  let custoUsd = 0
  for await (const msg of sessao) {
    if (msg.type === 'result') {
      if (typeof msg.total_cost_usd === 'number') custoUsd = msg.total_cost_usd
      if (msg.subtype === 'success') resultado = String(msg.result ?? '')
      else resultado = resultado || `(a sessão terminou em "${msg.subtype}")`
    }
  }
  return { resultado: resultado.trim(), custoUsd }
}

/** O marcador já está no historico.md? `false` em qualquer falha de leitura (mesma régua do historiador). */
function jaTemMarcador(caminho, marcador) {
  try {
    return existsSync(caminho) && readFileSync(caminho, 'utf8').includes(marcador)
  } catch {
    return false
  }
}

/**
 * `iniciarDocumentador` — ver o comentário do topo para o contrato inteiro.
 *
 * `deploy` é o `ModoDeDeploy` da ficha de acessos (`src/main/acessos.ts`: 'jean' | 'autonomo'); sem ficha vale 'jean', o degrau
 * seguro (nada é commitado na base de um projeto cujo merge é do Jean).
 */
export function iniciarDocumentador({ home, emitir, modelo = MODELO_PADRAO, rodarSessao = rodarSessaoComOSdk, deploy = 'jean', tetoPorRepositorioMs = null }) {
  let fila = Promise.resolve()
  let pendentes = 0

  /** 04/11: a documentação do Serviço se perdeu nos três repositórios e ninguém soube. Falha vira aviso para o Jean, além do evento. */
  function falhou(evento) {
    emitir?.({ event: 'documentador-erro', ...evento })
    emitir?.({ event: 'aviso', tipo: 'documentacao-falhou', texto: `A documentação de ${evento.repositorio ?? 'uma atividade'} não foi gravada: ${String(evento.mensagem ?? '').slice(0, 300)} As notas continuam em observacoes/${ARQUIVO_PARA_DOCUMENTAR} da atividade.` })
  }

  function pastaDaAtividade(dados) {
    return resolverPasta({ pasta: dados?.pasta, home, slug: dados?.slug }, null)
  }

  /** Escreve a seção no historico.md da atividade (resolvida NA HORA, como o historiador) sem duplicar por repositório. */
  function anotarNoHistorico(dados, repositorio, linhas) {
    const pasta = pastaDaAtividade(dados)
    if (!pasta) return
    const caminho = join(pasta, 'historico.md')
    const marcador = `<!-- documentador: ${repositorio} -->`
    if (jaTemMarcador(caminho, marcador)) return
    appendFileSync(caminho, `\n#### Documentação de fundo — ${repositorio} (${horaAgora()})\n\n${marcador}\n\n${linhas.join('\n')}\n`, 'utf8')
  }

  function pulou(dados, repositorio, motivo, extra = {}) {
    emitir?.({ event: 'documentador-pulou', slug: dados?.slug ?? null, repositorio, motivo: String(motivo).slice(0, 300), ...extra })
  }

  /** (a) o clone está limpo e na base? Devolve `null` quando pode, ou o motivo para pular. */
  function motivoParaPular(repo) {
    if (!existsSync(repo.pasta)) return `a pasta ${repo.pasta} não existe nesta máquina`
    const dentro = git(repo.pasta, ['rev-parse', '--is-inside-work-tree'])
    if (!dentro.ok || dentro.saida !== 'true') return `${repo.pasta} não é um repositório git`
    const status = git(repo.pasta, ['status', '--porcelain', '-uall'])
    if (!status.ok) return `não consegui ler o estado do clone: ${status.saida.split('\n')[0]}`
    if (status.saida) return `o clone está sujo (${caminhosDoPorcelain(status.saida).length} caminho(s) modificado(s)) — não mexo em clone que não está como o merge deixou`
    const atual = git(repo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (!atual.ok) return `não consegui ler a branch atual: ${atual.saida.split('\n')[0]}`
    if (repo.base && atual.saida !== repo.base) return `o clone está em \`${atual.saida}\`, não na base \`${repo.base}\` — o merge não devolveu o clone à base`
    if (!repo.base && atual.saida === 'HEAD') return 'o clone está com HEAD solto e a atividade não declarou base'
    return null
  }

  /**
   * 02/11 (REIN): a sessão abortada deixava no clone os arquivos que escreveu, e a atividade seguinte não conseguia nascer (a
   * branch só nasce de árvore limpa) — o Jean aprovou o mesmo plano duas vezes. O clone estava limpo antes da sessão (a), então o
   * que está modificado agora é dela: vai como patch para `observacoes/documentacao-pendente.md` e é desfeito no clone, caminho
   * por caminho — nada além do que a sessão mudou.
   */
  function guardarEDesfazer(dados, repo, cwd, mudados, motivo) {
    if (!mudados.length) return 'nenhum arquivo ficou modificado'
    const add = git(cwd, ['add', '-A', '--', ...mudados])
    const diff = add.ok ? git(cwd, ['diff', '--cached']) : { ok: false, saida: '' }
    const pasta = pastaDaAtividade(dados)
    if (pasta && diff.ok && diff.saida) {
      mkdirSync(join(pasta, 'observacoes'), { recursive: true })
      const lista = mudados.map((m) => `\`${m}\``).join(', ')
      appendFileSync(join(pasta, 'observacoes', ARQUIVO_PENDENTE), `\n## ${repo.nome} — ${motivo} (${new Date().toISOString()})\n\nArquivos: ${lista}\n\n\`\`\`diff\n${diff.saida}\n\`\`\`\n`, 'utf8')
    }
    git(cwd, ['reset', '-q', '--', ...mudados])
    const rastreados = mudados.filter((m) => git(cwd, ['cat-file', '-e', `HEAD:${m}`]).ok)
    if (rastreados.length) git(cwd, ['checkout', 'HEAD', '--', ...rastreados])
    for (const m of mudados.filter((x) => !rastreados.includes(x))) rmSync(join(cwd, m), { force: true })
    const depois = git(cwd, ['status', '--porcelain', '-uall'])
    const sobrou = depois.ok ? caminhosDoPorcelain(depois.saida) : ['(não consegui medir)']
    return sobrou.length
      ? `o patch está em observacoes/${ARQUIVO_PENDENTE}, mas o clone continua sujo: ${sobrou.join(', ')}`
      : `o que ela escreveu está em observacoes/${ARQUIVO_PENDENTE} e o clone voltou limpo`
  }

  /** (b)+(c)+(d)+(e) para UM repositório. Lança só por erro inesperado (vira `documentador-erro` pela fila). */
  async function documentarRepositorio(dados, cabecalho, notas, repo) {
    const slug = cabecalho.slug
    const motivo = motivoParaPular(repo)
    if (motivo) {
      pulou(dados, repo.nome, motivo)
      emitir?.({ event: 'aviso', tipo: 'documentacao-falhou', texto: `A documentação de ${repo.nome} não foi gravada: ${motivo}. As notas continuam em observacoes/${ARQUIVO_PARA_DOCUMENTAR} da atividade.` })
      return
    }
    // Sem base declarada (pasta só, sem ambiente): a branch em que o clone está é a base de fato.
    const base = repo.base || git(repo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD']).saida
    const prefixoIA = prefixoDaIA(repo.pasta)
    const arquivosTocados = [...new Set((cabecalho.fases ?? []).filter((f) => !f.repositorio || f.repositorio === repo.nome).flatMap((f) => f.arquivosTocados ?? []))]
    const indice = existsSync(join(repo.pasta, prefixoIA, 'README.md')) ? readFileSync(join(repo.pasta, prefixoIA, 'README.md'), 'utf8') : ''

    // (d) deploy do Jean (DKT): a sessão roda numa WORKTREE temporária da base — o clone de verdade não ganha arquivo solto nem
    // commit local; o que sair vira o diff de `documentacao-pendente.md`, que o Jean aplica e commita quando quiser.
    const pendenteSemCommit = deploy !== 'autonomo'
    let cwd = repo.pasta
    let worktree = null
    if (pendenteSemCommit) {
      worktree = mkdtempSync(join(tmpdir(), 'mikoshi-documentador-'))
      const add = git(repo.pasta, ['worktree', 'add', '--detach', worktree, 'HEAD'])
      if (!add.ok) {
        rmSync(worktree, { recursive: true, force: true })
        pulou(dados, repo.nome, `não consegui abrir a worktree temporária para a documentação pendente: ${add.saida.split('\n')[0]}`)
        return
      }
      cwd = worktree
    }
    // A `.IA` fora do git: a foto de antes vem do clone, e a worktree recebe uma cópia para a sessão ler o que já existe.
    const iaLocal = iaForaDoGit(repo.pasta, prefixoIA)
    const iaAntes = iaLocal ? arquivosDaIA(repo.pasta, prefixoIA) : {}
    if (iaLocal && worktree) copiarIAMudada({}, iaAntes, worktree, prefixoIA)

    try {
      const podeEscrever = (caminho) => caminhoPermitido(cwd, prefixoIA, caminho)
      const systemPrompt = systemPromptDoDocumentador({ repositorio: repo.nome, prefixoIA })
      const semBase = (cabecalho.repositorios ?? []).filter((r) => r?.nome && r.nome !== repo.nome && r.escritaSoEm?.length).map((r) => r.nome)
      const prompt = promptDoDocumentador({ slug, titulo: cabecalho.titulo ?? slug, repositorio: repo.nome, prefixoIA, notas, arquivosTocados, indice, semBase: repo.dono ? semBase : [] })
      const tetoMs = tetoPorRepositorioMs ?? tetoPelasNotas(notas)
      // (a') Avaliação de 30/10: teto POR repositório. Estourou: aborta a sessão, diz o que ficou modificado (sem limpar, sem commitar) e segue.
      const abortController = new AbortController()
      let temporizador = null
      // Sem `unref`: é limpo no `finally` logo abaixo, e precisa segurar o loop enquanto a sessão corre.
      const teto = new Promise((resolve) => {
        temporizador = setTimeout(() => resolve(ESTOUROU_O_TETO), tetoMs)
      })
      let r
      try {
        r = await Promise.race([rodarSessao({ cwd, systemPrompt, prompt, modelo, podeEscrever, repositorio: repo.nome, slug, abortController }), teto])
      } finally {
        clearTimeout(temporizador)
      }
      if (r === ESTOUROU_O_TETO) {
        abortController.abort()
        const status = git(cwd, ['status', '--porcelain', '-uall'])
        const modificados = status.ok ? caminhosDoPorcelain(status.saida) : []
        const segundos = Math.round(tetoMs / 1000)
        const destino = worktree
          ? modificados.length ? `os arquivos (${modificados.join(', ')}) ficaram na worktree temporária, que foi descartada` : 'nenhum arquivo ficou modificado'
          : guardarEDesfazer(dados, repo, cwd, modificados, `teto de ${segundos} s estourado`)
        falhou({ slug, repositorio: repo.nome, mensagem: `teto de ${segundos} s por repositório estourado: a sessão foi abortada e nada foi commitado — ${destino}`.slice(0, 600), arquivosModificados: modificados, tetoMs })
        anotarNoHistorico(dados, repo.nome, [`A sessão de documentação estourou o teto de ${segundos} s por repositório e foi abortada; nada foi commitado — ${destino}.`])
        return
      }
      const custoUsd = Number(r?.custoUsd ?? 0) || 0
      const relato = String(r?.resultado ?? '').trim()
      // (c') Avaliação de 30/10: o que o modelo decidiu NÃO documentar vai para o historico.md (e para o evento), em vez de sumir no relato.
      const naoDocumentei = naoDocumenteiDoRelato(relato)
      const linhaDoNaoDocumentei = naoDocumentei ? `Não documentei: ${naoDocumentei}` : 'Não documentei: (o relato não disse o que ficou de fora)'

      // (c) a guarda dupla: o que a sessão mudou de verdade, medido pelo git — não pelo que ela disse.
      const status = git(cwd, ['status', '--porcelain', '-uall'])
      if (!status.ok) throw new Error(`não consegui medir o que a sessão mudou: ${status.saida.split('\n')[0]}`)
      const mudados = caminhosDoPorcelain(status.saida)
      const fora = mudados.filter((c) => !caminhoPermitido(cwd, prefixoIA, c))
      if (fora.length) {
        const destino = worktree ? 'os arquivos ficaram na worktree temporária, que foi descartada' : guardarEDesfazer(dados, repo, cwd, mudados, 'mudou arquivo fora da base de conhecimento')
        falhou({ slug, repositorio: repo.nome, mensagem: `a sessão mudou arquivo fora da base de conhecimento — nada foi commitado: ${fora.join(', ')}; ${destino}`.slice(0, 600), fora, custoUsd })
        anotarNoHistorico(dados, repo.nome, [`A sessão de documentação mudou arquivo FORA da base de conhecimento (${fora.map((f) => `\`${f}\``).join(', ')}) — nada foi commitado; ${destino}.`, '', `Custo: US$ ${custoUsd.toFixed(4)}.`])
        return
      }
      // A `.IA` fora do git não aparece no `status`: o que mudou nela se mede pelo conteúdo e vai para o clone (sem commit).
      const iaGravada = iaLocal ? copiarIAMudada(iaAntes, arquivosDaIA(cwd, prefixoIA), repo.pasta, prefixoIA) : []
      if (iaGravada.length) {
        emitir?.({ event: 'documentacao', slug, repositorio: repo.nome, arquivos: iaGravada, commit: null, push: false, local: true, custoUsd: mudados.length ? 0 : custoUsd, naoDocumentei })
        anotarNoHistorico(dados, repo.nome, [`${iaGravada.length} arquivo(s) da \`${prefixoIA}\` gravados direto no clone (a \`${prefixoIA}\` deste repositório não é versionada, então não há commit): ${iaGravada.map((m) => `\`${m}\``).join(', ')}.`])
        if (!mudados.length) return
      }
      if (!mudados.length) {
        pulou(dados, repo.nome, 'a sessão não mudou nenhum arquivo da base de conhecimento', { custoUsd, naoDocumentei })
        anotarNoHistorico(dados, repo.nome, [`O documentador de fundo não mudou nenhum arquivo em \`${prefixoIA}\` (custo US$ ${custoUsd.toFixed(4)}).`, '', linhaDoNaoDocumentei, '', relato ? `Relato:\n${relato.slice(0, 1500)}` : ''])
        return
      }

      if (pendenteSemCommit) {
        // `git add -N` não serve para arquivo novo em worktree descartável; `add -A` dos caminhos permitidos + `diff --cached` dá o patch inteiro.
        const add = git(cwd, ['add', '-A', '--', ...mudados])
        if (!add.ok) throw new Error(`git add na worktree: ${add.saida.split('\n')[0]}`)
        const diff = git(cwd, ['diff', '--cached'])
        const pasta = pastaDaAtividade(dados)
        if (pasta) {
          mkdirSync(join(pasta, 'observacoes'), { recursive: true })
          appendFileSync(
            join(pasta, 'observacoes', ARQUIVO_PENDENTE),
            `\n## ${repo.nome} — base \`${base}\` (${new Date().toISOString()})\n\nO merge deste projeto é do Jean (ficha de acessos: deploy "jean"), então a documentação de fundo NÃO foi commitada. Para aplicar na base: \`git -C ${repo.pasta} apply --index\` com o patch abaixo, e commit "${mensagemDoCommit(cabecalho.titulo)}".\n\nArquivos: ${mudados.map((m) => `\`${m}\``).join(', ')}\n\n${relato ? `Relato do documentador:\n\n${relato.slice(0, 3000)}\n\n` : ''}\`\`\`diff\n${diff.saida}\n\`\`\`\n`,
            'utf8'
          )
        }
        emitir?.({ event: 'documentador-pendente', slug, repositorio: repo.nome, arquivos: mudados, base, custoUsd })
        emitir?.({ event: 'documentacao', slug, repositorio: repo.nome, arquivos: mudados, commit: null, push: false, pendente: true, custoUsd, naoDocumentei })
        anotarNoHistorico(dados, repo.nome, [`${mudados.length} arquivo(s) de \`${prefixoIA}\` escritos pelo documentador de fundo: ${mudados.map((m) => `\`${m}\``).join(', ')}.`, '', `Sem commit: o merge deste projeto é do Jean — o diff está em \`observacoes/${ARQUIVO_PENDENTE}\`. Custo: US$ ${custoUsd.toFixed(4)}.`, '', linhaDoNaoDocumentei])
        return
      }

      // (c) o commit só com os caminhos permitidos; (d) push na base porque o projeto publica sozinho.
      const add = git(cwd, ['add', '--', ...mudados])
      if (!add.ok) throw new Error(`git add: ${add.saida.split('\n')[0]}`)
      const commit = git(cwd, ['commit', '-q', '-m', mensagemDoCommit(cabecalho.titulo)])
      if (!commit.ok) {
        // 04/11: o commit recusado pelo hook do Ctrle deixou os arquivos em stage, e isso travaria o plano da próxima atividade. Nunca fica nada para trás.
        const destino = guardarEDesfazer(dados, repo, cwd, mudados, 'commit recusado')
        falhou({ slug, repositorio: repo.nome, mensagem: `git commit: ${commit.saida.split('\n')[0]} — ${destino}`.slice(0, 600), custoUsd })
        anotarNoHistorico(dados, repo.nome, [`O commit da documentação foi recusado (${commit.saida.split('\n')[0].slice(0, 200)}); ${destino}.`])
        return
      }
      const sha = git(cwd, ['rev-parse', '--short', 'HEAD']).saida
      const push = git(cwd, ['push', 'origin', base], { timeoutMs: 120_000 })
      emitir?.({ event: 'documentacao', slug, repositorio: repo.nome, arquivos: mudados, commit: sha, base, push: push.ok, ...(push.ok ? {} : { erroPush: push.saida.split('\n')[0].slice(0, 200) }), custoUsd, naoDocumentei })
      anotarNoHistorico(dados, repo.nome, [
        `${mudados.length} arquivo(s) de \`${prefixoIA}\` escritos pelo documentador de fundo: ${mudados.map((m) => `\`${m}\``).join(', ')}.`,
        '',
        `Commit \`${sha}\` na base \`${base}\`${push.ok ? ', publicado' : ` — ⚠ o push falhou (${push.saida.split('\n')[0].slice(0, 160)}); o commit está no clone`}. Custo: US$ ${custoUsd.toFixed(4)}.`,
        '',
        linhaDoNaoDocumentei
      ])
    } finally {
      if (worktree) {
        git(repo.pasta, ['worktree', 'remove', '--force', worktree])
        rmSync(worktree, { recursive: true, force: true })
        git(repo.pasta, ['worktree', 'prune'])
      }
    }
  }

  async function processarUmaConclusao(dados) {
    const pasta = pastaDaAtividade(dados)
    if (!pasta) throw new Error(`sem pasta para a atividade ${dados?.slug ?? '?'} (nem em atividades/ nem em backlog/)`)
    const caminho = join(pasta, 'observacoes', ARQUIVO_PARA_DOCUMENTAR)
    if (!existsSync(caminho)) {
      pulou(dados, null, `sem observacoes/${ARQUIVO_PARA_DOCUMENTAR} na pasta da atividade`)
      return
    }
    const texto = readFileSync(caminho, 'utf8')
    const cabecalho = lerParaDocumentar(texto)
    if (!cabecalho) throw new Error(`observacoes/${ARQUIVO_PARA_DOCUMENTAR} sem o bloco json do cabeçalho`)
    const notas = notasDoParaDocumentar(texto)
    const repositorios = cabecalho.repositorios.filter((r) => r && typeof r.pasta === 'string' && typeof r.nome === 'string')
    if (!repositorios.length) {
      pulou(dados, null, 'nenhum repositório tocado no cabeçalho')
      return
    }
    // (b') Avaliação de 30/10: as notas citam ao menos um repositório pelo nome → o que elas não citam é pulado sem sessão.
    const citados = repositoriosCitadosNasNotas(notas, repositorios.map((r) => r.nome))
    // 04/11 (padrao-ia §5): repositório com escrita restrita (o Ctrle: só `api/v1/`) não tem `.IA`. O que for dele vai para o dono, o primeiro
    // repositório que pode escrever e tem a base da verdade (`docs/decisoes`). O dono entra mesmo que as notas só citem o restrito.
    const restritos = repositorios.filter((r) => r.escritaSoEm?.length)
    const candidatos = repositorios.filter((r) => !r.somenteLeitura && !r.escritaSoEm?.length)
    const dono = restritos.length ? (candidatos.find((r) => existsSync(join(r.pasta, 'docs', 'decisoes'))) ?? candidatos[0] ?? null) : null
    const restritoCitado = restritos.some((r) => !citados.length || citados.includes(r.nome))
    for (const repo of repositorios) {
      if (repo.somenteLeitura) {
        pulou(dados, repo.nome, 'repositório só de leitura — nada se documenta nele')
        continue
      }
      if (repo.escritaSoEm?.length) {
        pulou(dados, repo.nome, `só aceita escrita em ${repo.escritaSoEm.join(', ')}: sem base de conhecimento própria${dono ? `, o que for dele vai para ${dono.nome}` : ''}`)
        continue
      }
      if (citados.length && !citados.includes(repo.nome) && !(repo === dono && restritoCitado)) {
        pulou(dados, repo.nome, `notas não citam ${repo.nome} (citam ${citados.join(', ')}) — sem sessão; se havia o que documentar nele, a nota precisava dizer o repositório`)
        continue
      }
      try {
        await documentarRepositorio(dados, cabecalho, notas, { ...repo, dono: repo === dono })
      } catch (err) {
        // Um repositório que falha não cala os outros: o erro vira evento e a volta segue.
        falhou({ slug: cabecalho.slug, repositorio: repo.nome, mensagem: String(err?.message || err).slice(0, 300) })
      }
    }
  }

  /** Fire-and-forget de propósito — quem chama nunca dá `await`; a fila serializa, e o retorno só existe para o teste seco. */
  function aoConcluir(dados) {
    pendentes++
    const vez = fila
      .then(() => processarUmaConclusao(dados))
      .catch((err) => {
        falhou({ slug: dados?.slug ?? null, mensagem: String(err?.message || err).slice(0, 300) })
      })
      .finally(() => {
        pendentes--
      })
    fila = vez
    return vez
  }

  /** Espera a fila esvaziar antes do `processo-fim` — nunca mais que `TIMEOUT_FECHAR_MS`. */
  async function fechar() {
    if (pendentes === 0) return
    // `unref` no teto: o timer não segura o processo vivo depois de a fila esvaziar (5 min é muito para um teste seco esperar).
    await Promise.race([
      fila.catch(() => {}),
      new Promise((resolve) => {
        const t = setTimeout(resolve, TIMEOUT_FECHAR_MS)
        t.unref?.()
      })
    ])
  }

  return { aoConcluir, fechar }
}
