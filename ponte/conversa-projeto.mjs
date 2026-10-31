#!/usr/bin/env node
/**
 * A CONVERSA DE PROJETO — Claude Code puro dentro da web da Mikoshi (docs/CONVERSA-NA-WEB.md, decisão do Jean em 30/10/2026).
 *
 * Um processo por projeto na VPS (`systemd --user`, unidade `mikoshi-conversa@<apelido>`), que mantém UMA sessão do Claude Agent
 * SDK por dias, na pasta do projeto, com o prompt padrão do Claude Code e as ferramentas normais — sem persona nem contrato da
 * Mikoshi. O Jean fala com ela pela aba Conversa da web, de qualquer dispositivo; o fluxo de atividade não muda.
 *
 * O que este módulo faz:
 *  - a FILA de mensagens: a web acrescenta linhas `{em, texto}` em `~/mikoshi-ponte/conversas/<apelido>/entrada.jsonl`; o processo
 *    as vê (`fs.watch` + poll) e as empurra no gerador que alimenta o `query()` (molde de `src/main/conversa.ts`, a persona);
 *  - os EVENTOS: cada mensagem do SDK vira uma linha JSON no stdout (`{em, ator: 'claude', event: …}`), que o `rodar-conversa.sh`
 *    redireciona para `~/mikoshi-ponte/sessoes/cp-<apelido>.jsonl` — o mesmo formato que a web já desenha na Frequência;
 *  - as PERMISSÕES em três degraus (§5): o piso do envelope nega sem perguntar (hook PreToolUse), `classificar` libera o que é
 *    leitura, e o resto vira CARTÃO (`.pergunta.json` com `natureza: 'permissao'`), com "lembrar nesta conversa" e a autonomia do
 *    projeto (`~/acessos/<apelido>/decisoes.json`, `conversa.autonomia`);
 *  - a SESSÃO: `sessao.json` guarda o id para retomar depois de uma queda ou de um reinício; "Nova conversa" é a web apagar esse
 *    arquivo e reiniciar a unidade;
 *  - o SENTINELA `.interromper` corta o turno (`interrupt()`), e o `pulso` a cada minuto durante um turno diz à web que está viva.
 *
 * `criarConversa` recebe o `query` do SDK e o envelope injetados, para o teste seco (`scripts/testar-conversa-projeto.mjs`) rodar
 * sem rede e sem modelo. `main()` só roda quando o módulo é o programa (como `vigia.mjs`).
 */
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'fs'
import { homedir } from 'os'
import { basename, join, resolve, sep } from 'path'

export const PREFIXO = 'cp-'
export const MODELOS = { opus: 'claude-opus-5', sonnet: 'claude-sonnet-5' }
export const MODELO_PADRAO = 'opus'
/** Quanto tempo um cartão de permissão espera o Jean antes de virar "Negar" (§5). */
export const TIMEOUT_CARTAO_MS = 30 * 60_000
/** O `pulso` durante um turno: a web sabe que o processo está vivo mesmo numa ferramenta longa. */
export const PULSO_MS = 60_000
/** Poll de reserva da fila e dos arquivos de resposta — o `fs.watch` é o caminho rápido. */
export const POLL_MS = 2_000
/** A saída de uma ferramenta no evento `ferramenta-fim`: o começo, para a Frequência; o resto fica na sessão do SDK. */
export const TETO_DO_RESUMO = 600
/** O acréscimo ao prompt padrão não é contrato: é curto de propósito. */
export const TETO_DO_ACRESCIMO = 2_500

/**
 * O que a Conversa NÃO tem (D6): o que é do harness do app desktop e não existe na web. Subagentes (`Agent`/`Task`) ficam de
 * fora desta lista de propósito — é como o Claude Code trabalha, e as chamadas deles passam pelos mesmos hooks.
 * `AskUserQuestion` também fica fora: vira cartão (natureza `pergunta`).
 */
export const NEGADAS_NA_CONVERSA = [
  'ScheduleWakeup',
  'SendMessage',
  'ListAgents',
  'Monitor',
  'CronCreate',
  'CronList',
  'CronDelete',
  'Workflow',
  'EnterPlanMode',
  'ExitPlanMode',
  'EnterWorktree',
  'ExitWorktree',
  'RemoteTrigger',
  'PushNotification'
]

const AUTONOMIAS = ['perguntar', 'reversivel-livre', 'tudo']

// ---------------------------------------------------------------------------------------------------------------------
// Funções puras (testáveis sem processo): o projeto, a autonomia, o acréscimo do prompt, a chave de lembrança e a decisão.
// ---------------------------------------------------------------------------------------------------------------------

/** O projeto em `~/mikoshi-web/projetos.json` (`[{apelido, pasta, nome?, notas?}]`). `null` se não está lá. */
export function lerProjeto(home, apelido, fs = { existsSync, readFileSync }) {
  const arq = join(home, 'mikoshi-web', 'projetos.json')
  if (!fs.existsSync(arq)) return null
  try {
    const lista = JSON.parse(fs.readFileSync(arq, 'utf8'))
    const p = Array.isArray(lista) ? lista.find((x) => x && x.apelido === apelido) : null
    if (!p || typeof p.pasta !== 'string') return null
    return { apelido, pasta: p.pasta, nome: typeof p.nome === 'string' && p.nome ? p.nome : apelido, notas: typeof p.notas === 'string' ? p.notas : '' }
  } catch {
    return null
  }
}

/** Todos os projetos de `projetos.json` (`[{apelido, pasta, nome}]`), para a sessão principal enxergar as pastas. */
export function lerProjetos(home, fs = { existsSync, readFileSync }) {
  const arq = join(home, 'mikoshi-web', 'projetos.json')
  if (!fs.existsSync(arq)) return []
  try {
    const lista = JSON.parse(fs.readFileSync(arq, 'utf8'))
    return (Array.isArray(lista) ? lista : []).filter((p) => p && typeof p.apelido === 'string' && typeof p.pasta === 'string').map((p) => ({ apelido: p.apelido, pasta: p.pasta, nome: typeof p.nome === 'string' && p.nome ? p.nome : p.apelido }))
  } catch {
    return []
  }
}

/** A atividade `<slug>` em `~/atividades` (em curso) ou `~/backlog` (fechada): `{slug, apelido, titulo, estado, pasta, viva}`; `null` se não existe. */
export function lerAtividade(home, slug, fs = { existsSync, readFileSync }) {
  for (const [raiz, viva] of [[join(home, 'atividades'), true], [join(home, 'backlog'), false]]) {
    const arq = join(raiz, slug, 'atividade.json')
    if (!fs.existsSync(arq)) continue
    try {
      const a = JSON.parse(fs.readFileSync(arq, 'utf8'))
      return { slug, apelido: typeof a.apelido === 'string' ? a.apelido : null, titulo: typeof a.titulo === 'string' ? a.titulo : slug, estado: typeof a.estado === 'string' ? a.estado : null, pasta: join(raiz, slug), viva }
    } catch {
      return null
    }
  }
  return null
}

/** O tipo pela chave (§11): `principal`, `ca-<slug>` (atividade) ou o apelido de um projeto. */
export function tipoDaChave(apelido) {
  if (apelido === 'principal') return 'principal'
  if (typeof apelido === 'string' && apelido.startsWith('ca-')) return 'atividade'
  return 'projeto'
}

/**
 * Quem é esta conversa (§11): a pasta onde roda, as raízes que enxerga, a casa dela e o que o prompt diz.
 *  - `principal`: roda em `home`, enxerga todas as pastas de projeto, `~/claude`, atividades, backlog, régua e a ponte; casa `~/claude/principal`.
 *  - `atividade` (`ca-<slug>`): roda na pasta do projeto da atividade; enxerga a pasta da atividade e a casa `~/claude/<apelido>/atividades/<slug>`.
 *  - `projeto`: roda na pasta do projeto; casa `~/claude/<apelido>`.
 */
export function resolverIdentidade(home, apelido, fs = { existsSync, readFileSync }, projeto = null) {
  const tipo = tipoDaChave(apelido)
  const comuns = [join(home, 'claude'), join(home, 'atividades'), join(home, 'backlog'), join(home, 'regua'), join(home, 'mikoshi-ponte'), ...(typeof process.getuid === 'function' ? [`/tmp/claude-${process.getuid()}`] : [])]
  if (tipo === 'principal') {
    const projetos = lerProjetos(home, fs)
    return { tipo, apelido, pasta: home, nome: 'Mikoshi', projetos, minha: join(home, 'claude', 'principal'), extras: [...projetos.map((p) => p.pasta), join(home, 'mikoshi-web'), ...comuns], ehMikoshi: true, apelidoDoProjeto: null, atividade: null }
  }
  if (tipo === 'atividade') {
    const slug = apelido.slice(3)
    const atividade = lerAtividade(home, slug, fs)
    if (!atividade) throw new Error(`atividade "${slug}" não está em ${join(home, 'atividades')} nem em ${join(home, 'backlog')}`)
    const proj = projeto ?? (atividade.apelido ? lerProjeto(home, atividade.apelido, fs) : null)
    if (!proj) throw new Error(`a atividade "${slug}" não diz o projeto, ou ele não está em projetos.json`)
    const minha = join(home, 'claude', proj.apelido, 'atividades', slug)
    return { tipo, apelido, pasta: proj.pasta, nome: proj.nome, projetos: [proj], minha, extras: [atividade.pasta, minha, ...comuns], ehMikoshi: proj.apelido === 'mikoshi', apelidoDoProjeto: proj.apelido, atividade }
  }
  const proj = projeto ?? lerProjeto(home, apelido, fs)
  if (!proj) throw new Error(`projeto "${apelido}" não está em ${join(home, 'mikoshi-web', 'projetos.json')}`)
  return { tipo, apelido, pasta: proj.pasta, nome: proj.nome, projetos: [proj], minha: join(home, 'claude', apelido), extras: [join(home, 'claude', apelido), ...comuns], ehMikoshi: apelido === 'mikoshi', apelidoDoProjeto: apelido, atividade: null }
}

/** A etiqueta de contexto (R2): o que vai na frente do texto que o Claude lê. `null` sem contexto. */
export function etiquetaDoContexto(contexto, projetos = []) {
  if (!contexto || typeof contexto !== 'object') return null
  if (contexto.tela === 'home') return '[Você está na HOME da web da Mikoshi — nenhum projeto aberto.]'
  if (contexto.tela === 'projeto' && typeof contexto.apelido === 'string') {
    const p = projetos.find((x) => x.apelido === contexto.apelido)
    return `[Você está na tela do projeto ${p?.nome ?? contexto.apelido}${p ? ` — ${p.pasta}` : ''}.]`
  }
  if (contexto.tela === 'atividade' && typeof contexto.slug === 'string') return `[Você está na tela da atividade ${contexto.slug}.]`
  return null
}

// ---------------------------------------------------------------------------------------------------------------------
// Anexos (31/10): o Jean cola um print ou um texto, ou escolhe um arquivo, na caixa da conversa. A web guarda o arquivo em
// `conversas/<chave>/anexos/<arquivo>` e a linha da fila traz `anexos: [{nome, tipo, tamanho, arquivo}]`. Aqui eles viram o que
// o Claude lê: a imagem como bloco de imagem, o texto por extenso dentro de <anexo>, o resto só como caminho (o Read abre).
// ---------------------------------------------------------------------------------------------------------------------
export const TIPOS_DE_IMAGEM = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const TETO_DA_IMAGEM = 5 * 1024 * 1024
export const TETO_DO_TEXTO_ANEXO = 100_000
export const MAX_ANEXOS = 8
const ARQUIVO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,139}$/

/** Os anexos de uma linha da fila, só os de forma conhecida (o nome do arquivo é só o nome: nunca um caminho). */
export function anexosDaLinha(brutos) {
  if (!Array.isArray(brutos)) return []
  const certos = []
  for (const a of brutos.slice(0, MAX_ANEXOS)) {
    if (!a || typeof a !== 'object') continue
    if (typeof a.arquivo !== 'string' || !ARQUIVO_RE.test(a.arquivo) || a.arquivo.includes('..')) continue
    certos.push({ nome: typeof a.nome === 'string' && a.nome ? a.nome.slice(0, 120) : a.arquivo, tipo: typeof a.tipo === 'string' ? a.tipo : 'application/octet-stream', tamanho: Number.isFinite(a.tamanho) ? a.tamanho : 0, arquivo: a.arquivo })
  }
  return certos
}

/**
 * O que o Claude lê de uma mensagem: sem anexo, o texto (com a etiqueta); com anexo, os blocos. `ler(caminho)` devolve o Buffer
 * do arquivo (injetável: o lab não precisa de disco).
 */
export function conteudoDaMensagem({ texto, etiqueta, anexos, pasta, ler }) {
  const cabeca = [etiqueta, texto].filter((t) => t && t.trim()).join('\n\n')
  if (!anexos.length) return cabeca
  const blocos = [{ type: 'text', text: cabeca || '(sem texto: veja os anexos)' }]
  for (const a of anexos) {
    const caminho = join(pasta, a.arquivo)
    try {
      const dados = ler(caminho)
      if (TIPOS_DE_IMAGEM.includes(a.tipo) && dados.length <= TETO_DA_IMAGEM) {
        blocos.push({ type: 'text', text: `[Anexo: imagem "${a.nome}", arquivo em ${caminho}]` }, { type: 'image', source: { type: 'base64', media_type: a.tipo, data: dados.toString('base64') } })
      } else if (a.tipo.startsWith('text/') || a.tipo === 'application/json') {
        const inteiro = dados.toString('utf8')
        const corte = inteiro.length > TETO_DO_TEXTO_ANEXO
        blocos.push({ type: 'text', text: `<anexo nome="${a.nome}" arquivo="${caminho}"${corte ? ' cortado="sim"' : ''}>\n${corte ? inteiro.slice(0, TETO_DO_TEXTO_ANEXO) : inteiro}\n</anexo>${corte ? `\n(o anexo "${a.nome}" passou de ${TETO_DO_TEXTO_ANEXO} caracteres: o resto está no arquivo)` : ''}` })
      } else {
        blocos.push({ type: 'text', text: `[Anexo: "${a.nome}" (${a.tipo}${TIPOS_DE_IMAGEM.includes(a.tipo) ? ', grande demais para ir na mensagem' : ''}), arquivo em ${caminho}: leia com o Read]` })
      }
    } catch (err) {
      blocos.push({ type: 'text', text: `[Anexo "${a.nome}" não pôde ser lido (${String(err?.message || err).slice(0, 120)})]` })
    }
  }
  return blocos
}

/** `conversa.autonomia` em `~/acessos/<apelido>/decisoes.json` (G.22, por projeto). Sem o campo: `perguntar`. */
export function lerAutonomia(home, apelido, fs = { existsSync, readFileSync }) {
  const arq = join(home, 'acessos', apelido, 'decisoes.json')
  if (!fs.existsSync(arq)) return 'perguntar'
  try {
    const bruto = JSON.parse(fs.readFileSync(arq, 'utf8'))
    const a = bruto?.conversa?.autonomia
    return AUTONOMIAS.includes(a) ? a : 'perguntar'
  } catch {
    return 'perguntar'
  }
}

/** O acréscimo ao preset `claude_code` (§4 e §11). Curto e fixo; o resto é o Claude Code de sempre. Aceita a identidade de `resolverIdentidade` ou o molde antigo `{apelido, nome, pasta, home, ehMikoshi}`. */
export function acrescimoDoPrompt({ tipo = 'projeto', apelido, nome, pasta, home, ehMikoshi = false, minha: minhaDada = null, projetos = [], atividade = null }) {
  const minha = minhaDada ?? join(home, 'claude', apelido)
  const abertura =
    tipo === 'principal'
      ? `Você é a conversa PRINCIPAL da web da Mikoshi, na VPS, rodando em \`${pasta}\`: a mesma conversa na home e em qualquer projeto. Cada mensagem do Jean vem com uma etiqueta dizendo em que tela ele está (home, ou um projeto); leia-a e responda sobre aquele lugar. Os projetos e as pastas deles: ${projetos.map((p) => `${p.nome} (\`${p.pasta}\`)`).join('; ') || 'nenhum registrado'}. Quem fala com você é o Jean, por qualquer dispositivo; ele vê cada ferramenta que você roda e aprova as que pedem cartão. Responda SEMPRE em português do Brasil — inclusive a frase curta que você diz antes de usar uma ferramenta.`
      : tipo === 'atividade'
        ? `Você é a conversa da ATIVIDADE **${atividade?.titulo ?? apelido}** (\`${atividade?.slug ?? ''}\`) do projeto **${nome}**, na VPS, rodando na pasta do projeto \`${pasta}\`. A pasta da atividade é \`${atividade?.pasta ?? ''}\` (SPEC.md, PLAN.md, fases/, provas/, historico.md, qa.json): é a sua fonte; você acompanha, explica e ajuda o Jean a decidir — você NÃO é a Arquiteta nem responde os gates dela. Quem fala com você é o Jean; ele vê cada ferramenta que você roda e aprova as que pedem cartão. Responda SEMPRE em português do Brasil — inclusive a frase curta que você diz antes de usar uma ferramenta.`
        : `Você está na Conversa do projeto **${nome}** da web da Mikoshi, na VPS, na pasta \`${pasta}\`. Quem fala com você é o Jean, por qualquer dispositivo; ele vê cada ferramenta que você roda e aprova as que pedem cartão. Responda SEMPRE em português do Brasil — inclusive a frase curta que você diz antes de usar uma ferramenta.`
  const linhas = [
    abertura,
    tipo === 'principal'
      ? `Duas casas: \`${minha}/\` é sua (memória, notas, roteiros, rascunhos — ninguém mais escreve ali); a \`docs/\` de cada pasta de projeto é do projeto. Dentro de um repositório, \`docs/\` e \`docs/.IA\` só mudam pela Arquiteta da Mikoshi.`
      : `Duas casas: \`${minha}/\` é sua (memória, notas, roteiros, rascunhos — ninguém mais escreve ali); \`${join(pasta, 'docs')}/\` é do projeto. Dentro de um repositório, \`docs/\` e \`docs/.IA\` só mudam pela Arquiteta da Mikoshi: proponha por atividade.`,
    tipo === 'principal'
      ? `As atividades da Mikoshi moram em \`${join(home, 'atividades')}\` (em curso) e \`${join(home, 'backlog')}\` (fechadas); a régua em \`${join(home, 'regua')}\`. O critério do Jean para mexer em código: o que é TRABALHO DE ENTREGA (uma funcionalidade, uma correção que precisa de SPEC, prova e merge) vira atividade — você redige o pedido e ele o entrega pela "Nova atividade" da web; o que é AJUSTE ou MELHORIA que vocês estão discutindo você faz direto, numa branch \`conversa/<assunto>\`, pelo cartão. Diga qual dos dois é antes de mexer. Nunca mexa na branch de uma atividade em curso.`
      : tipo === 'atividade'
        ? atividade?.viva === false
          ? `A atividade JÁ FECHOU (está em \`${join(home, 'backlog')}\`): você a lê, avalia e explica — o que entregou, o que ficou pendente, o que custou. Escreva livremente na sua casa; nos repositórios de \`${pasta}\`, nada por ela: o que faltar vira pedido novo pela "Nova atividade".`
          : `A atividade está correndo: o techlead e os devs da Mikoshi estão na branch dela, nos repositórios de \`${pasta}\`. Leia o que quiser; escreva livremente na pasta da atividade (\`observacoes/\`, \`provas/\`) e na sua casa; mexer nos repositórios enquanto ela corre é cartão com aviso, e só quando o Jean pedir. O que muda o plano ou o escopo é da Arquiteta: redija a mensagem e o Jean manda pelo recado da atividade.`
        : `As atividades da Mikoshi moram em \`${join(home, 'atividades')}\` (em curso) e \`${join(home, 'backlog')}\` (fechadas); a régua em \`${join(home, 'regua')}\`. Você as lê, avalia e propõe. Para executar trabalho num repositório deste projeto, o Jean entrega um pedido pela "Nova atividade" da web; não mexa na branch de uma atividade em curso. Quando precisar escrever num repositório, use uma branch \`conversa/<assunto>\`.`,
    `Use caminhos absolutos (\`${home}/...\`), nunca \`~\`: a guarda de permissão lê o texto literal. O que você não tem aqui: painel de navegador, artefatos, o PC do Jean. Prova de tela é pela cabine da VPS (\`~/mikoshi-ponte/navegador.mjs\`). Não há ninguém olhando um terminal: o que precisa de decisão vira pergunta curta, com opções.`
  ]
  if (ehMikoshi) {
    const repo = tipo === 'principal' ? `${join(home, 'projetos', 'mikoshi')}` : 'deste repositório'
    linhas.push(
      `${tipo === 'principal' ? 'O projeto Mikoshi é a própria plataforma' : 'Este projeto é a própria plataforma'}. A ponte VIVA é \`${join(home, 'mikoshi-ponte')}\` e a web viva é \`${join(home, 'mikoshi-web')}\` (esta é implantada pelo PC do Jean, não por você). Implantar a ponte é pela receita \`scripts/implantar-ponte.sh\` ${tipo === 'principal' ? `do clone em \`${repo}\`` : repo} — sempre com backup e md5, e só com o ok do Jean no cartão.`
    )
  }
  return linhas.join('\n\n').slice(0, TETO_DO_ACRESCIMO)
}

/**
 * A chave de "lembrar nesta conversa" (§5): uma ferramenta de arquivo lembra pela PASTA do alvo (até o segundo nível dentro
 * da raiz), um comando lembra pelas duas primeiras palavras (`git commit`, `npm test`); o resto, pelo nome da ferramenta.
 */
export function chaveDeLembranca(toolName, input, raiz) {
  const alvo = typeof input?.file_path === 'string' ? input.file_path : typeof input?.notebook_path === 'string' ? input.notebook_path : null
  if (alvo) {
    const abs = resolve(alvo)
    const r = resolve(raiz)
    const dentro = abs === r || abs.startsWith(r + sep)
    if (!dentro) return `${toolName}:${abs.split(sep).slice(0, 4).join('/')}`
    // a PASTA do alvo (sem o nome do arquivo), até dois níveis dentro da raiz: `src/a/b.ts` → `src/a`; `x.ts` → `.`
    const pastas = abs.slice(r.length + 1).split(sep).slice(0, -1).slice(0, 2)
    return `${toolName}:${pastas.join('/') || '.'}`
  }
  const comando = typeof input?.command === 'string' ? input.command : typeof input?.script === 'string' ? input.script : null
  if (comando !== null) {
    const palavras = comando.trim().split(/\s+/).filter((p) => !p.startsWith('-'))
    return `${toolName}:${palavras.slice(0, 2).join(' ').slice(0, 60)}`
  }
  return toolName
}

/**
 * O terceiro degrau, puro (§5): dado o que o envelope e o `classificar` disseram, a autonomia do projeto e o que o Jean já
 * mandou lembrar, o que fazer com a chamada. `estacionar` do envelope nunca chega aqui (o hook já negou).
 */
export function decidirPermissao({ classe, decisao, autonomia = 'perguntar', lembrada = false }) {
  if (classe.classe === 'livre') return { acao: 'liberar', por: 'regra', motivo: 'leitura' }
  if (lembrada) return { acao: decisao?.acao === 'liberar-com-copia' ? 'liberar-com-copia' : 'liberar', por: 'lembrado', motivo: 'o Jean mandou lembrar nesta conversa' }
  if (autonomia === 'tudo') return { acao: decisao?.acao === 'liberar-com-copia' ? 'liberar-com-copia' : 'liberar', por: 'regra', motivo: 'autonomia "tudo" deste projeto' }
  if (autonomia === 'reversivel-livre' && classe.classe === 'reversivel') return { acao: 'liberar-com-copia', por: 'regra', motivo: `autonomia "reversivel-livre": ${classe.motivo}` }
  return { acao: 'perguntar', por: 'cartao', motivo: classe.motivo ?? 'pede o ok do Jean' }
}

/** O que a resposta do cartão quis dizer: `permitir`, `lembrar` (permitir e lembrar) ou `negar`. */
export function lerRespostaDoCartao(resposta) {
  const t = String(resposta?.texto ?? '').trim().toLowerCase()
  if (/^permitir e lembrar/.test(t)) return 'lembrar'
  if (/^permitir/.test(t) || resposta?.aprovado === true) return 'permitir'
  return 'negar'
}

/** O texto curto de uma chamada para o cartão e para a linha da Frequência. */
export function resumoDaChamada(toolName, input) {
  const comando = typeof input?.command === 'string' ? input.command : typeof input?.script === 'string' ? input.script : null
  if (comando !== null) return comando.replace(/\s+/g, ' ').trim().slice(0, 300)
  const alvo = typeof input?.file_path === 'string' ? input.file_path : typeof input?.notebook_path === 'string' ? input.notebook_path : null
  if (alvo) return alvo
  try {
    return JSON.stringify(input).slice(0, 300)
  } catch {
    return toolName
  }
}

function textoDoResultado(conteudo) {
  if (typeof conteudo === 'string') return conteudo
  if (Array.isArray(conteudo)) return conteudo.map((b) => (typeof b === 'string' ? b : typeof b?.text === 'string' ? b.text : '')).join('\n')
  return ''
}

// ---------------------------------------------------------------------------------------------------------------------
// A conversa: fila, sessão, eventos, permissões.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * @param {object} o
 * @param {string} o.home — `/home/jean`
 * @param {string} o.apelido
 * @param {Function} o.query — o `query` do SDK (ou o dublê do teste)
 * @param {(ev: object) => void} o.emitir — recebe cada evento SEM `em`/`ator` (o `enviar` carimba)
 * @param {{decidir: Function, classificar: Function}} o.envelope — do `envelope.bundle.mjs`
 * @param {object} [o.projeto] — `{apelido, pasta, nome}`; sem ele, lê `projetos.json`
 * @param {string} [o.modelo] — `opus`|`sonnet`; sem ele, lê `modelo.json` ou o padrão
 * @param {Function} [o.agora]
 */
export function criarConversa({ home, apelido, query, emitir, envelope, projeto = null, modelo = null, agora = () => Date.now(), timeoutCartaoMs = TIMEOUT_CARTAO_MS, pulsoMs = PULSO_MS, pollMs = POLL_MS }) {
  // §11: a chave diz o tipo — `principal`, `ca-<slug>` ou o apelido de um projeto.
  const eu = resolverIdentidade(home, apelido, { existsSync, readFileSync }, projeto)
  const pasta = eu.pasta
  const ehMikoshi = eu.ehMikoshi
  const SESSOES = join(home, 'mikoshi-ponte', 'sessoes')
  const BASE = join(home, 'mikoshi-ponte', 'conversas', apelido)
  const MINHA = eu.minha
  const chave = `${PREFIXO}${apelido}`
  const ARQ_PERGUNTA = join(SESSOES, `${chave}.pergunta.json`)
  const ARQ_RESPOSTA = join(SESSOES, `${chave}.resposta.json`)
  const ARQ_INTERROMPER = join(SESSOES, `${chave}.interromper`)
  const ARQ_SESSAO = join(BASE, 'sessao.json')
  const ARQ_ENTRADA = join(BASE, 'entrada.jsonl')
  const ARQ_OFFSET = join(BASE, 'entrada.offset')
  const ARQ_PERMISSOES = join(BASE, 'permissoes.json')
  const ARQ_MODELO = join(BASE, 'modelo.json')
  const LIXEIRA = join(home, 'mikoshi-ponte', 'lixeira')

  mkdirSync(SESSOES, { recursive: true })
  mkdirSync(BASE, { recursive: true })
  mkdirSync(MINHA, { recursive: true })

  const lerJson = (arq, padrao) => {
    try {
      return existsSync(arq) ? JSON.parse(readFileSync(arq, 'utf8')) : padrao
    } catch {
      return padrao
    }
  }
  const gravarJson = (arq, obj) => {
    const tmp = `${arq}.tmp`
    writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8')
    renameSync(tmp, arq)
  }

  const modeloEscolhido = modelo ?? lerJson(ARQ_MODELO, {}).modelo ?? MODELO_PADRAO
  const model = MODELOS[modeloEscolhido] ?? MODELOS[MODELO_PADRAO]
  const sessaoAnterior = lerJson(ARQ_SESSAO, null)
  const lembradas = new Set(lerJson(ARQ_PERMISSOES, { lembradas: [] }).lembradas ?? [])
  // A autonomia (G.22) é a do projeto: fixa na conversa de projeto e de atividade; na principal, a do projeto da etiqueta da
  // mensagem em curso (`perguntar` na home).
  const autonomiaFixa = eu.apelidoDoProjeto ? lerAutonomia(home, eu.apelidoDoProjeto) : 'perguntar'
  let contextoAtual = null
  const autonomia = () => (eu.tipo === 'principal' ? (contextoAtual?.apelido ? lerAutonomia(home, contextoAtual.apelido) : 'perguntar') : autonomiaFixa)

  let sessionId = sessaoAnterior?.sessionId ?? null
  let q = null
  let turnoEmCurso = false
  let interrompido = false
  let pulso = null
  let acordar = null
  const fila = []
  const inicioDeFerramenta = new Map()
  const mensagensComUso = new Set()
  let ultimaNarracao = ''
  let fechando = false
  const relogios = []

  // ----- a fila: entrada.jsonl → gerador --------------------------------------------------------------------------------
  let offset = Number(lerJson(ARQ_OFFSET, { offset: 0 }).offset) || 0
  let resto = ''
  function lerEntrada() {
    if (!existsSync(ARQ_ENTRADA)) return
    let tamanho
    try {
      tamanho = statSync(ARQ_ENTRADA).size
    } catch {
      return
    }
    if (tamanho < offset) {
      // o arquivo foi recriado (nova conversa): recomeça do zero
      offset = 0
      resto = ''
    }
    if (tamanho === offset) return
    const buf = Buffer.alloc(tamanho - offset)
    const fd = openSync(ARQ_ENTRADA, 'r')
    try {
      readSync(fd, buf, 0, buf.length, offset)
    } finally {
      closeSync(fd)
    }
    offset = tamanho
    gravarJson(ARQ_OFFSET, { offset })
    const texto = resto + buf.toString('utf8')
    const linhas = texto.split('\n')
    resto = linhas.pop() ?? ''
    for (const l of linhas) {
      if (!l.trim()) continue
      try {
        const m = JSON.parse(l)
        const anexos = anexosDaLinha(m.anexos)
        // Texto ou anexo: uma mensagem só com um print vale.
        if ((typeof m.texto === 'string' && m.texto.trim()) || anexos.length)
          fila.push({ texto: typeof m.texto === 'string' ? m.texto : '', em: m.em ?? new Date(agora()).toISOString(), contexto: m.contexto && typeof m.contexto === 'object' ? m.contexto : null, anexos })
      } catch {
        // linha estragada: fica de fora
      }
    }
    if (fila.length && acordar) {
      const a = acordar
      acordar = null
      a()
    }
  }

  async function* mensagens() {
    for (;;) {
      while (!fila.length) {
        if (fechando) return
        await new Promise((r) => {
          acordar = r
        })
      }
      const m = fila.shift()
      interrompido = false
      turnoEmCurso = true
      contextoAtual = m.contexto
      // R2: a etiqueta de contexto vai na frente do que o Claude lê; o transcrito guarda o texto do Jean e o `contexto` à parte.
      const etiqueta = etiquetaDoContexto(m.contexto, eu.projetos)
      emitir({ event: 'texto', ator: 'jean', texto: m.texto, em: m.em, ...(m.contexto ? { contexto: m.contexto } : {}), ...(m.anexos.length ? { anexos: m.anexos } : {}) })
      emitir({ event: 'turno-inicio', ...(m.contexto ? { contexto: m.contexto } : {}) })
      iniciarPulso()
      yield { type: 'user', message: { role: 'user', content: conteudoDaMensagem({ texto: m.texto, etiqueta, anexos: m.anexos, pasta: join(BASE, 'anexos'), ler: readFileSync }) }, parent_tool_use_id: null, session_id: sessionId ?? '' }
    }
  }

  function iniciarPulso() {
    pararPulso()
    pulso = setInterval(() => emitir({ event: 'pulso', turnoEmCurso: true }), pulsoMs)
    pulso.unref?.()
  }
  function pararPulso() {
    if (pulso) clearInterval(pulso)
    pulso = null
  }

  // ----- o cartão (molde do `perguntar` da Arquiteta, sem dublê nem resposta prévia) --------------------------------------
  function perguntar({ natureza, rotulo, texto, opcoes, recomendacao }) {
    const id = `${agora()}`
    const pergunta = { id, tipo: 'pergunta', ator: 'claude', natureza, rotulo, texto, opcoes, ...(recomendacao ? { recomendacao } : {}), em: new Date(agora()).toISOString() }
    try {
      rmSync(ARQ_RESPOSTA, { force: true })
      writeFileSync(ARQ_PERGUNTA, JSON.stringify(pergunta, null, 2), 'utf8')
    } catch (err) {
      emitir({ event: 'erro', mensagem: `não consegui gravar a pergunta: ${String(err)}` })
    }
    emitir({ event: 'pergunta', ...pergunta })
    return new Promise((resolver) => {
      let resolvido = false
      let watcher = null
      try {
        watcher = watch(SESSOES, () => tentar())
        watcher.unref?.()
      } catch {
        // sem watch: sobra o poll
      }
      const poll = setInterval(tentar, pollMs)
      poll.unref?.()
      const prazo = setTimeout(() => {
        if (resolvido) return
        fechar({ texto: 'Negar', aprovado: false, porTimeout: true })
      }, timeoutCartaoMs)
      prazo.unref?.()
      function fechar(resposta) {
        resolvido = true
        clearInterval(poll)
        clearTimeout(prazo)
        try {
          watcher?.close()
        } catch {
          // já fechado
        }
        rmSync(ARQ_RESPOSTA, { force: true })
        rmSync(ARQ_PERGUNTA, { force: true })
        emitir({ event: 'resposta', id, tipo: 'pergunta', texto: resposta.texto, aprovado: resposta.aprovado === true, ...(resposta.porTimeout ? { porTimeout: true } : {}) })
        resolver(resposta)
      }
      function tentar() {
        if (resolvido || !existsSync(ARQ_RESPOSTA)) return
        let r
        try {
          r = JSON.parse(readFileSync(ARQ_RESPOSTA, 'utf8'))
        } catch {
          return
        }
        if (r.id && r.id !== id) return
        fechar({ texto: String(r.texto ?? ''), aprovado: r.aprovado === true })
      }
      tentar()
    })
  }

  // ----- as permissões em três degraus -----------------------------------------------------------------------------------
  const ctxDoEnvelope = () => ({
    raiz: pasta,
    somenteLeitura: false,
    raizesExtras: [MINHA, ...eu.extras],
    ...(ehMikoshi ? { plataformaPorCartao: true } : {})
  })

  /**
   * O que o envelope avalia: a mesma entrada, com `~/` e `$HOME/` trocados pela home. O envelope lê o texto literal, e na prova
   * E4 (31/10) `ls ~/backlog` caiu no piso como "fora da raiz" embora `/home/jean/backlog` esteja nas raízes extras. A ferramenta
   * recebe a entrada original; só a decisão olha a expandida.
   */
  function paraOEnvelope(input) {
    const exp = (t) => t.replace(/(^|[\s=:"'])~(?=\/|$)/g, `$1${home}`).replace(/\$HOME(?=\/|$)/g, home)
    const saida = { ...(input ?? {}) }
    for (const k of ['command', 'script', 'file_path', 'notebook_path', 'path']) if (typeof saida[k] === 'string') saida[k] = exp(saida[k])
    return saida
  }

  async function hookPreToolUse(entrada) {
    if (entrada?.hook_event_name !== 'PreToolUse') return {}
    const toolName = entrada.tool_name
    const input = entrada.tool_input ?? {}
    let decisao
    try {
      decisao = envelope.decidir(toolName, paraOEnvelope(input), ctxDoEnvelope())
    } catch (err) {
      decisao = { acao: 'estacionar', motivo: `o envelope falhou: ${String(err?.message || err)}` }
    }
    if (decisao.acao === 'estacionar') {
      emitir({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo: decisao.motivo, por: 'piso', resumo: resumoDaChamada(toolName, input) })
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `Fora do envelope desta conversa: ${decisao.motivo}. Diga ao Jean o que precisaria e por quê; não tente contornar.`
        }
      }
    }
    const classe = envelope.classificar(toolName, paraOEnvelope(input))
    if (classe.classe === 'livre') return {}
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'A conversa decide pelo cartão.' } }
  }

  function guardarCopias(caminhos) {
    let guardados = 0
    for (const caminho of caminhos ?? []) {
      try {
        if (!existsSync(caminho)) continue
        mkdirSync(LIXEIRA, { recursive: true })
        copyFileSync(caminho, join(LIXEIRA, `${basename(caminho)}.${agora()}.bak`))
        guardados++
      } catch {
        // reversível já quer dizer que dá para desfazer à mão
      }
    }
    return guardados
  }

  async function canUseTool(toolName, input) {
    if (toolName === 'AskUserQuestion') return perguntaDoClaude(input)
    let decisao
    try {
      decisao = envelope.decidir(toolName, paraOEnvelope(input), ctxDoEnvelope())
    } catch (err) {
      decisao = { acao: 'estacionar', motivo: `o envelope falhou: ${String(err?.message || err)}` }
    }
    if (decisao.acao === 'estacionar') {
      emitir({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo: decisao.motivo, por: 'piso', resumo: resumoDaChamada(toolName, input) })
      return { behavior: 'deny', message: `Fora do envelope desta conversa: ${decisao.motivo}.` }
    }
    const classe = envelope.classificar(toolName, paraOEnvelope(input))
    const chaveL = chaveDeLembranca(toolName, input, pasta)
    const resumo = resumoDaChamada(toolName, input)
    let d = decidirPermissao({ classe, decisao, autonomia: autonomia(), lembrada: lembradas.has(chaveL) })
    if (d.acao === 'perguntar') {
      emitir({ event: 'permissao-pedida', toolName, classe: classe.classe, motivo: d.motivo, resumo })
      const resposta = await perguntar({
        natureza: 'permissao',
        rotulo: `Permitir ${toolName}`,
        texto: `**${toolName}** (${classe.classe}: ${d.motivo})\n\n\`\`\`\n${resumo}\n\`\`\`${ultimaNarracao ? `\n\n_${ultimaNarracao.replace(/\s+/g, ' ').trim().slice(0, 240)}_` : ''}`,
        opcoes: [
          { rotulo: 'Permitir', porque: 'só esta chamada' },
          { rotulo: 'Permitir e lembrar nesta conversa', porque: `as próximas iguais (${chaveL}) passam sem cartão` },
          { rotulo: 'Negar', porque: 'o Claude segue sem rodar e diz o que faria' }
        ],
        recomendacao: 'Permitir'
      })
      const leitura = lerRespostaDoCartao(resposta)
      if (leitura === 'negar') {
        emitir({ event: 'permissao-decidida', toolName, acao: 'estacionar', motivo: resposta.porTimeout ? 'sem resposta do Jean em 30 min' : 'o Jean negou', por: 'cartao', resumo })
        return { behavior: 'deny', message: resposta.porTimeout ? 'O Jean não respondeu a tempo; siga sem esta ação e diga o que faria com ela.' : 'O Jean negou esta ação. Diga o que faria com ela e siga.' }
      }
      if (leitura === 'lembrar') {
        lembradas.add(chaveL)
        gravarJson(ARQ_PERMISSOES, { lembradas: [...lembradas] })
      }
      d = { acao: decisao.acao === 'liberar-com-copia' ? 'liberar-com-copia' : 'liberar', por: 'cartao', motivo: leitura === 'lembrar' ? 'o Jean permitiu e mandou lembrar' : 'o Jean permitiu' }
    }
    const guardados = d.acao === 'liberar-com-copia' ? guardarCopias(decisao.caminhos) : 0
    emitir({ event: 'permissao-decidida', toolName, acao: d.acao, motivo: d.motivo, por: d.por, resumo, ...(guardados ? { guardados } : {}) })
    return { behavior: 'allow', updatedInput: input }
  }

  /** `AskUserQuestion` do Claude vira cartão com as opções dele; a resposta volta em `updatedInput.answers` (§5). */
  async function perguntaDoClaude(input) {
    const perguntas = Array.isArray(input?.questions) ? input.questions : []
    const p = perguntas[0]
    if (!p) return { behavior: 'deny', message: 'Pergunta sem conteúdo.' }
    const opcoes = Array.isArray(p.options) ? p.options.map((o) => ({ rotulo: String(o.label ?? o), porque: typeof o.description === 'string' ? o.description : '' })) : []
    const resposta = await perguntar({ natureza: 'pergunta', rotulo: String(p.header ?? 'Pergunta').slice(0, 40), texto: String(p.question ?? ''), opcoes, recomendacao: opcoes[0]?.rotulo })
    const texto = resposta.porTimeout ? '' : String(resposta.texto ?? '').trim()
    if (!texto) return { behavior: 'deny', message: 'O Jean não respondeu a tempo; siga com a sua recomendação e diga que foi sem resposta.' }
    const escolhida = opcoes.find((o) => texto.toLowerCase().startsWith(o.rotulo.toLowerCase()))?.rotulo ?? texto
    const answers = {}
    for (const pergunta of perguntas) answers[String(pergunta.question ?? '')] = escolhida
    return { behavior: 'allow', updatedInput: { ...input, answers } }
  }

  // ----- a tradução das mensagens do SDK em eventos ----------------------------------------------------------------------
  function traduzir(msg) {
    if (msg.type === 'system') {
      if (msg.subtype === 'init') {
        sessionId = msg.session_id
        gravarJson(ARQ_SESSAO, { sessionId, modelo: modeloEscolhido, model: msg.model ?? model, criadaEm: sessaoAnterior?.criadaEm ?? new Date(agora()).toISOString(), retomadaEm: new Date(agora()).toISOString() })
        emitir({ event: 'sessao', sessionId, modelo: msg.model ?? model, cwd: msg.cwd ?? pasta, retomada: !!sessaoAnterior?.sessionId })
      } else if (msg.subtype === 'compact_boundary') {
        const meta = msg.compact_metadata ?? {}
        emitir({ event: 'contexto-podado', gatilho: meta.trigger, tokensAntes: meta.pre_tokens, tokensDepois: meta.post_tokens ?? null })
      }
      return
    }
    if (msg.type === 'assistant') {
      // O SDK repete a mesma mensagem (mesmo `id`) a cada bloco de conteúdo; o `uso` dela conta UMA vez (visto na prova de 30/10:
      // três `uso` iguais para uma resposta). Mesma régua da Arquiteta (`mensagensComUso`).
      const uso = msg.message?.usage
      const idMensagem = msg.message?.id
      if (uso && (!idMensagem || !mensagensComUso.has(idMensagem))) {
        if (idMensagem) mensagensComUso.add(idMensagem)
        emitir({ event: 'uso', modelo: msg.message?.model ?? model, entrada: uso.input_tokens ?? 0, saida: uso.output_tokens ?? 0, cacheEscrita: uso.cache_creation_input_tokens ?? 0, cacheLeitura: uso.cache_read_input_tokens ?? 0 })
      }
      const conteudo = msg.message?.content ?? []
      for (const bloco of conteudo) {
        if (bloco.type === 'text' && bloco.text) {
          ultimaNarracao = bloco.text
          emitir({ event: 'texto', texto: bloco.text, ...(msg.parent_tool_use_id ? { subagente: msg.parent_tool_use_id } : {}) })
        } else if (bloco.type === 'tool_use') {
          inicioDeFerramenta.set(bloco.id, { nome: bloco.name, em: agora() })
          emitir({ event: 'ferramenta-inicio', toolUseId: bloco.id, nome: bloco.name, input: bloco.input, resumo: resumoDaChamada(bloco.name, bloco.input), ...(ultimaNarracao ? { porque: ultimaNarracao.replace(/\s+/g, ' ').trim().slice(0, 240) } : {}), ...(msg.parent_tool_use_id ? { subagente: msg.parent_tool_use_id } : {}) })
        }
      }
      return
    }
    if (msg.type === 'user') {
      for (const bloco of msg.message?.content ?? []) {
        if (bloco?.type !== 'tool_result') continue
        const info = inicioDeFerramenta.get(bloco.tool_use_id)
        inicioDeFerramenta.delete(bloco.tool_use_id)
        const saida = textoDoResultado(bloco.content)
        emitir({ event: 'ferramenta-fim', toolUseId: bloco.tool_use_id, nome: info?.nome ?? null, ok: bloco.is_error !== true, ms: info ? agora() - info.em : null, resumo: saida.replace(/\s+/g, ' ').trim().slice(0, TETO_DO_RESUMO), tamanho: saida.length })
      }
      return
    }
    if (msg.type === 'result') {
      turnoEmCurso = false
      pararPulso()
      const foiInterrompido = interrompido
      interrompido = false
      emitir({ event: 'turno-fim', subtype: msg.subtype, custoUsd: msg.total_cost_usd ?? null, duracaoMs: msg.duration_ms ?? null, turnos: msg.num_turns ?? null, interrompido: foiInterrompido, erro: msg.is_error && !foiInterrompido ? String(msg.result ?? msg.subtype) : null })
    }
  }

  // ----- o sentinela de interrupção -------------------------------------------------------------------------------------
  function observarInterrupcao() {
    const tentar = () => {
      if (!existsSync(ARQ_INTERROMPER)) return
      rmSync(ARQ_INTERROMPER, { force: true })
      interrompido = true
      emitir({ event: 'interrompido' })
      q?.interrupt?.().catch?.(() => {})
    }
    try {
      const w = watch(SESSOES, tentar)
      w.unref?.()
      relogios.push(() => w.close())
    } catch {
      // sem watch: sobra o poll
    }
    const poll = setInterval(tentar, pollMs)
    poll.unref?.()
    relogios.push(() => clearInterval(poll))
  }

  // ----- vida ------------------------------------------------------------------------------------------------------------
  async function iniciar() {
    rmSync(ARQ_INTERROMPER, { force: true })
    try {
      const w = watch(BASE, () => lerEntrada())
      w.unref?.()
      relogios.push(() => w.close())
    } catch {
      // sem watch: sobra o poll
    }
    const poll = setInterval(lerEntrada, pollMs)
    poll.unref?.()
    relogios.push(() => clearInterval(poll))
    observarInterrupcao()
    lerEntrada()
    emitir({ event: 'conversa-aberta', apelido, tipo: eu.tipo, pasta, modelo: model, autonomia: autonomiaFixa, retomada: !!sessionId, lembradas: lembradas.size, ...(eu.atividade ? { slug: eu.atividade.slug, titulo: eu.atividade.titulo } : {}) })
    q = query({
      prompt: mensagens(),
      options: {
        cwd: pasta,
        model,
        systemPrompt: { type: 'preset', preset: 'claude_code', append: acrescimoDoPrompt({ ...eu, home }) },
        settingSources: ['user', 'project'],
        permissionMode: 'default',
        canUseTool,
        hooks: { PreToolUse: [{ hooks: [hookPreToolUse] }] },
        disallowedTools: NEGADAS_NA_CONVERSA,
        includePartialMessages: false,
        settings: { autoCompactEnabled: true, precomputeCompactionEnabled: true },
        env: { ...process.env, MIKOSHI_SESSAO: chave, MIKOSHI_PAPEL: 'claude' },
        ...(sessionId ? { resume: sessionId } : {})
      }
    })
    try {
      for await (const msg of q) traduzir(msg)
    } catch (err) {
      emitir({ event: 'erro', mensagem: String(err?.message || err).slice(0, 600) })
      throw err
    } finally {
      pararPulso()
      for (const parar of relogios.splice(0)) {
        try {
          parar()
        } catch {
          // já parado
        }
      }
      emitir({ event: 'conversa-fechada', sessionId })
    }
  }

  /** Encerra de vez (SIGTERM da unidade): corta o turno e fecha o gerador — o `for await` termina e `iniciar()` devolve. */
  async function parar() {
    fechando = true
    if (turnoEmCurso) {
      interrompido = true
      await q?.interrupt?.().catch?.(() => {})
    }
    if (acordar) {
      const a = acordar
      acordar = null
      a()
    }
    try {
      await q?.return?.(undefined)
    } catch {
      // já encerrada
    }
  }

  return { iniciar, parar, perguntar, canUseTool, hookPreToolUse, lerEntrada, identidade: eu, estado: () => ({ sessionId, turnoEmCurso, fila: fila.length, lembradas: [...lembradas], autonomia: autonomia(), model, tipo: eu.tipo }) }
}

// ---------------------------------------------------------------------------------------------------------------------
// O programa: `node conversa-projeto.mjs <apelido>` (a unidade `mikoshi-conversa@<apelido>` roda pelo `rodar-conversa.sh`).
// ---------------------------------------------------------------------------------------------------------------------

async function main() {
  const apelido = process.argv[2]
  if (!apelido) {
    process.stderr.write('uso: node conversa-projeto.mjs <apelido>\n')
    process.exit(2)
  }
  const home = homedir()
  const enviar = (msg) => process.stdout.write(`${JSON.stringify({ em: new Date().toISOString(), ator: 'claude', ...msg })}\n`)
  if (!/^[a-z0-9][a-z0-9._-]{0,200}$/.test(apelido)) {
    enviar({ event: 'erro', mensagem: `chave inválida: "${apelido}"` })
    process.exit(2)
  }
  let envelope
  try {
    const mod = await import('./envelope.bundle.mjs')
    if (typeof mod.decidir !== 'function' || typeof mod.classificar !== 'function') throw new Error('bundle sem `decidir`/`classificar`')
    envelope = { decidir: mod.decidir, classificar: mod.classificar }
  } catch (err) {
    enviar({ event: 'erro', mensagem: `o envelope compilado não serve à conversa (~/mikoshi-ponte/envelope.bundle.mjs): ${String(err?.message || err)}. Gere com \`npm run build:ponte\` e implante de novo.` })
    process.exit(1)
  }
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  let conversa
  try {
    conversa = criarConversa({ home, apelido, query, emitir: enviar, envelope })
  } catch (err) {
    enviar({ event: 'erro', mensagem: String(err?.message || err) })
    process.exit(1)
  }
  const sair = async () => {
    await conversa.parar()
    process.exit(0)
  }
  process.on('SIGTERM', () => void sair())
  process.on('SIGINT', () => void sair())
  try {
    await conversa.iniciar()
    process.exit(0)
  } catch {
    process.exit(1)
  }
}

if (!process.env.MIKOSHI_CONVERSA_SEM_MAIN) main()
