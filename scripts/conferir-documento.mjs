#!/usr/bin/env node
/**
 * Conferidor dos textos de uma task (docs/PADRAO-DOCUMENTOS.md, §5).
 *
 *   node conferir-documento.mjs <arquivo.md> [mais arquivos]
 *
 * Saída 0: nenhum arquivo tem problema (aviso não conta). 1: algum tem problema.
 * 2: algum arquivo não foi reconhecido pelo nome, não existe, ou faltou argumento (vale sobre o 1:
 * quem recebe 2 não sabe se o texto está certo).
 *
 * AUTOSSUFICIENTE DE PROPÓSITO: só importa módulos `node:`. O instalador (`scripts/instalar-padroes.mjs`)
 * copia este arquivo para a pasta da skill `padrao-documentos` com o nome `conferir.mjs`, e ele roda em
 * máquinas sem o repositório. Por isso também não decide "sou o principal?" pelo nome do arquivo.
 *
 * A suíte (`scripts/testar-conferir-documento.mjs`) roda o conferidor sobre o molde de cada tipo tirado do
 * próprio padrão: se o documento e este arquivo se afastarem, ela reprova.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// ---------------------------------------------------------------------------------------------------------
// Peças para descrever as seções de cada tipo. `exibir` é o que aparece na mensagem; `casa` compara o texto
// do título (já sem a anotação "  (opcional…)" que os moldes põem depois de dois espaços).
// ---------------------------------------------------------------------------------------------------------
const exato = (texto, marca = '##', extra = {}) => ({ exibir: `${marca} ${texto}`, casa: (x) => x === texto, ...extra })
const comecaPor = (texto, marca = '##', extra = {}) => ({ exibir: `${marca} ${texto}…`, casa: (x) => x.startsWith(texto), ...extra })
const regra = (exibir, re, extra = {}) => ({ exibir, casa: (x) => re.test(x), ...extra })

const ROTULOS_CONCLUSAO = [
  exato('CAUSA', '**', { opc: true, rotulo: true }),
  exato('ENTREGA', '**', { rotulo: true }),
  exato('O QUE FOI FEITO', '**', { rotulo: true }),
  exato('O QUE FOI TESTADO', '**', { rotulo: true }),
  comecaPor('O QUE FALTA TESTAR', '**', { rotulo: true }),
  exato('PONTOS DE ATENÇÃO', '**', { rotulo: true }),
  exato('DECISÕES', '**', { opc: true, rotulo: true }),
  exato('PENDÊNCIAS REGISTRADAS', '**', { rotulo: true }),
  exato('PONTOS PARA DECIDIR', '**', { rotulo: true })
].map((r) => ({ ...r, exibir: r.exibir.replace(/^\*\* (.*)$/, '**$1**') }))
// No ajuste só a CAUSA deixa de ser opcional: DECISÕES continua valendo só quando houve decisão.
const ROTULOS_AJUSTE = ROTULOS_CONCLUSAO.map((r) => (r.casa('CAUSA') ? { ...r, opc: false } : r))

const TESTE_DO_ROTEIRO = regra('## Teste <N>: …', /^Teste (\d+|<[^>]*>):/)
const secoesDoRoteiro = (marca) => [
  exato('O que este roteiro confirma', marca),
  exato('Antes de começar', marca),
  { ...TESTE_DO_ROTEIRO, exibir: `${marca} Teste <N>: …` },
  exato('O que não dá para testar agora', marca, { opc: true }),
  exato('O que registrar na task', marca)
]

const SECOES = {
  avaliacao: [
    exato('1. Resposta curta'),
    exato('2. O que o código faz hoje'),
    exato('3. Onde mexer'),
    comecaPor('4. O que pode se perder'),
    exato('5. Proposta de entrega'),
    exato('6. Perguntas'),
    exato('7. Dificuldades e pendências previstas')
  ],
  duvidas: [regra('## <N>) <pergunta>', /^\d+[).] /), exato('De onde vem cada ponto', '##', { opc: true })],
  plano: [
    exato('O QUE FOI DECIDIDO'),
    comecaPor('O QUE MUDA'),
    exato('SEQUÊNCIA DE DESENVOLVIMENTO (FASES)'),
    exato('FORA DO ESCOPO'),
    exato('DIFICULDADES E PENDÊNCIAS PREVISTAS'),
    exato('COMO PROVAR'),
    exato('PONTOS PARA O PLANO LEVAR AOS REVISORES'),
    exato('FLUXO'),
    comecaPor('MATERIAL DE APOIO')
  ],
  conclusao: ROTULOS_CONCLUSAO,
  ajuste: ROTULOS_AJUSTE,
  roteiro: secoesDoRoteiro('##'),
  juntos: [comecaPor('Comentário 1 — Conclusão'), comecaPor('Comentário 2 — Roteiro de teste')],
  pedido: [],
  comentario: []
}

/** `rotulo` é o nome da tabela do §6 do padrão: a suíte compara os tetos por ele. */
export const TIPOS = {
  avaliacao: { rotulo: 'Avaliação', teto: 150, cartao: false },
  duvidas: { rotulo: 'Dúvidas', teto: 150, cartao: true },
  plano: { rotulo: 'Plano', teto: 220, cartao: true },
  conclusao: { rotulo: 'Conclusão', teto: 90, cartao: true },
  roteiro: { rotulo: 'Roteiro de teste', teto: 110, cartao: true },
  juntos: { rotulo: 'Conclusão e roteiro juntos', teto: 180, cartao: true },
  ajuste: { rotulo: 'Ajuste resolvido', teto: 60, cartao: true },
  pedido: { rotulo: 'Pedido de atividade', teto: 60, cartao: false },
  comentario: { rotulo: 'Comentário', teto: 40, cartao: true }
}
for (const [tipo, def] of Object.entries(TIPOS)) def.secoes = SECOES[tipo].map((s) => s.exibir)

/** Prefixo do nome do arquivo -> tipo. O mais longo primeiro não importa: nenhum prefixo contém outro. */
const PREFIXOS = [
  ['avaliacao', 'avaliacao'],
  ['duvidas', 'duvidas'],
  ['plano', 'plano'],
  ['conclusao', 'conclusao'],
  ['roteiro', 'roteiro'],
  ['textos-do-card', 'juntos'],
  ['pedido', 'pedido'],
  ['comentario', 'comentario']
]
const NOMES_ACEITOS = [
  'avaliacao-<card>.md',
  'duvidas-<card>[-rodada-<N>].md',
  'plano-<card>[-entrega-<N>].md',
  'conclusao-<card>[-<sufixo>].md',
  'conclusao-<card>-ajuste-<assunto>.md',
  'roteiro-<card>[-<sufixo>].md',
  'textos-do-card-<card>.md',
  'pedido-<card>[-correcao-<N>].md',
  'comentario-<card>-<assunto>.md'
]

// ---------------------------------------------------------------------------------------------------------
// Leitura do texto
// ---------------------------------------------------------------------------------------------------------
const nfc = (s) => s.normalize('NFC')
const contarLinhas = (t) => (t === '' ? 0 : t.replace(/\n$/, '').split('\n').length)

/** As linhas do texto com o miolo dos blocos cercados (```) em branco: título ou rótulo dentro de exemplo não conta como seção. Os índices se mantêm. */
function linhasForaDeCerca(texto) {
  let dentro = false
  return texto.split('\n').map((l) => {
    if (/^\s*```/.test(l)) {
      dentro = !dentro
      return ''
    }
    return dentro ? '' : l
  })
}

/** Tira a anotação que os moldes põem depois do título ou rótulo ("  (opcional: …)", dois ou mais espaços e parêntese) e o espaço do fim. */
const limpar = (l) => l.replace(/\s+$/, '').replace(/\s{2,}\(.*$/, '').trim()

function cabecalhos(linhas) {
  const lista = []
  linhas.forEach((l, i) => {
    const m = /^(#{1,6}) +(.*)$/.exec(l)
    if (m) lista.push({ i, nivel: m[1].length, texto: limpar(m[2]) })
  })
  return lista
}

/** Rótulos sozinhos na linha, em negrito e em maiúsculas (`**ENTREGA**`). */
function rotulosEmCaixaAlta(linhas) {
  const lista = []
  linhas.forEach((l, i) => {
    const m = /^\*\*([^*]+)\*\*$/.exec(limpar(l))
    if (m && m[1] === m[1].toUpperCase() && /[A-ZÀ-Ý]/.test(m[1])) lista.push({ i, texto: m[1].trim() })
  })
  return lista
}

const primeiraComTexto = (linhas) => linhas.find((l) => l.trim() !== '')

/**
 * Confere que as seções esperadas existem e vêm na ordem. Cada uma é procurada pela primeira ocorrência
 * (seção a mais entre elas é permitida); só depois se compara a ordem. Assim "CAUSA depois de ENTREGA"
 * acusa a troca em vez de fingir que a ENTREGA sumiu.
 */
function conferirOrdem(esperadas, achados, problemas, oQue = 'a seção') {
  const posicoes = esperadas.map((e) => achados.findIndex((a) => e.casa(a.texto)))
  let anterior = null
  esperadas.forEach((e, k) => {
    const p = posicoes[k]
    if (p < 0) {
      if (!e.opc) problemas.push(`Falta ${oQue} ${e.exibir}.`)
      return
    }
    if (anterior && p < anterior.p) problemas.push(`${e.exibir} está fora de ordem: tem de vir depois de ${anterior.e.exibir}.`)
    else anterior = { p, e }
  })
  return posicoes
}

/** As linhas do bloco de um título: até o próximo título de nível igual ou mais alto. */
function corpoDe(cabs, k, linhas) {
  const ate = cabs.slice(k + 1).find((c) => c.nivel <= cabs[k].nivel)
  return linhas.slice(cabs[k].i + 1, ate ? ate.i : linhas.length)
}



// ---------------------------------------------------------------------------------------------------------
// O nome do arquivo
// ---------------------------------------------------------------------------------------------------------
function reconhecerNome(nome) {
  const base = String(nome ?? '').split(/[\\/]/).pop()
  const baixo = base.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const problemas = []
  const prefixos = PREFIXOS.map(([p]) => p).join('|')

  // Ordem antiga `<número>-<tipo>…`: acusa e segue conferindo o conteúdo como o tipo que o nome indica.
  let util = baixo
  const antiga = new RegExp(`^(\\d+)-(${prefixos})(.*?)(\\.md)?$`).exec(baixo)
  if (antiga) {
    util = `${antiga[2]}-${antiga[1]}${antiga[3]}.md`
    problemas.push(`O tipo vem primeiro no nome: renomeie "${base}" para "${util}".`)
  }

  const par = PREFIXOS.find(([p]) => util.startsWith(p) && !/[a-z0-9]/.test(util[p.length] ?? ''))
  if (!par) return { tipo: null, rodada: null, problemas: [`O nome "${base}" não é de nenhum tipo. Nomes aceitos: ${NOMES_ACEITOS.join(', ')}.`] }

  if (!antiga) {
    if (/[A-Z]/.test(base)) problemas.push(`O nome "${base}" tem maiúscula: use só minúsculas ("${baixo}").`)
    if (/[\u0080-\uffff]/.test(base)) problemas.push(`O nome "${base}" tem acento: escreva sem acento ("${baixo}").`)
    if (/\s/.test(base)) problemas.push(`O nome "${base}" tem espaço: use hífen no lugar.`)
    if (!util.endsWith('.md')) problemas.push(`O nome "${base}" tem de terminar em .md.`)
  }
  const resto = util.slice(par[0].length).replace(/\.md$/, '')
  if (!/^-[a-z0-9]/.test(resto)) problemas.push(`Depois do tipo falta o card ou o assunto: "${par[0]}-<card>.md".`)

  let tipo = par[1]
  if (tipo === 'conclusao' && /^conclusao-.+-ajuste-.+/.test(util.replace(/\.md$/, ''))) tipo = 'ajuste'
  const rodada = tipo === 'duvidas' ? /-rodada-(\d+)/.exec(util) : null
  return { tipo, rodada: rodada ? Number(rodada[1]) : null, problemas }
}

// ---------------------------------------------------------------------------------------------------------
// Conferência de cada tipo. Cada uma recebe as linhas (já sem o miolo dos blocos cercados) e devolve problemas.
// ---------------------------------------------------------------------------------------------------------
/**
 * Os itens do bloco de um rótulo, um por linha do texto. Linha recuada é a continuação do item de cima (quem
 * escreve quebra a frase longa), e o traço de separação não é item. `null` se o rótulo não existe: quem acusa
 * a falta é a conferência de ordem.
 */
function itensDoRotulo(linhas, nome) {
  const rotulos = rotulosEmCaixaAlta(linhas)
  const r = rotulos.find((x) => x.texto === nome)
  if (!r) return null
  const fim = Math.min(linhas.length, ...[...rotulos, ...cabecalhos(linhas)].filter((x) => x.i > r.i).map((x) => x.i))
  const itens = []
  for (const l of linhas.slice(r.i + 1, fim)) {
    if (l.trim() === '' || /^-{3,}\s*$/.test(l)) continue
    if (/^\s/.test(l) && itens.length) itens[itens.length - 1] += ` ${l.trim()}`
    else itens.push(l.trim())
  }
  return itens
}

const PENDENCIA = /^(?:[-*] )?(?:Nenhuma\.$|P(?:\d+|<n>) — \S)/
const ORIGEM_DA_DECISAO = /\(decisão de [^,()]+, (?:\d{2}\/\d{2}\/\d{4}|DD\/MM\/AAAA)\)\.?$/

function conferirRegistros(linhas) {
  const problemas = []
  if (itensDoRotulo(linhas, 'PONTOS DE ATENÇÃO')?.length === 0) problemas.push('**PONTOS DE ATENÇÃO** está vazia: diga o que o time precisa saber, ou escreva "Nenhum.".')
  const pendencias = itensDoRotulo(linhas, 'PENDÊNCIAS REGISTRADAS')
  if (pendencias?.length === 0) problemas.push('**PENDÊNCIAS REGISTRADAS** está vazia: liste as pendências ("P<n> — <título> — <por que importa>") ou escreva "Nenhuma.".')
  for (const item of pendencias ?? []) {
    if (!PENDENCIA.test(item)) problemas.push(`Pendência fora do formato "P<n> — <título> — <por que importa>" (ou "Nenhuma."): "${item}".`)
  }
  const decisoes = itensDoRotulo(linhas, 'DECISÕES')
  if (decisoes?.length === 0) problemas.push('**DECISÕES** está vazia: sem decisão tomada no trabalho, tire o rótulo.')
  for (const item of decisoes ?? []) {
    if (!ORIGEM_DA_DECISAO.test(item)) problemas.push(`Decisão sem a origem no fim, "(decisão de <quem>, DD/MM/AAAA)": "${item}".`)
  }
  return problemas
}

function conferirConclusao(linhas, { ajuste, exigirTitulo }, avisos = []) {
  const problemas = []
  const cabs = cabecalhos(linhas)
  if (cabs.some((c) => c.nivel === 1)) problemas.push('A Conclusão não tem título "#": é texto de comentário. Tire a linha de título e deixe só "Task <card> - conclusão…".')
  if (cabs.some((c) => c.nivel >= 2 && /^Teste\b/.test(c.texto))) problemas.push('O roteiro não vai dentro da Conclusão: tire as seções "## Teste" e entregue um roteiro-<card>.md à parte.')
  if (exigirTitulo && !linhas.some((l) => /^Task .+ - conclusão/.test(l.trim()))) problemas.push('Falta a linha "Task <card> - conclusão…" antes dos rótulos.')
  // Aviso, não problema: o ajuste pode responder a um teste do time e não a um comentário (§5 do padrão).
  if (ajuste && !linhas.some((l) => l.trim().startsWith('Responde ao comentário de '))) avisos.push('Diga a que comentário ou teste o ajuste responde ("Responde ao comentário de <data> (<quem>: …)").')
  conferirOrdem(ajuste ? ROTULOS_AJUSTE : ROTULOS_CONCLUSAO, rotulosEmCaixaAlta(linhas), problemas, 'o rótulo')
  problemas.push(...conferirRegistros(linhas))
  return problemas
}

function conferirRoteiro(linhas, { nivel, exigirTitulo }) {
  const problemas = []
  const cabs = cabecalhos(linhas)
  if (exigirTitulo && !cabs.some((c) => c.nivel === 1 && /^Task .+: roteiro de teste/.test(c.texto))) problemas.push('Falta o título "# Task <card>: roteiro de teste <do assunto> no <ambiente>".')
  const marca = '#'.repeat(nivel)
  const doNivel = cabs.filter((c) => c.nivel === nivel)
  const esperadas = secoesDoRoteiro(marca)
  const posicoes = conferirOrdem(esperadas, doNivel, problemas)
  // O 1º teste basta para a ordem; os outros têm de estar antes de "O que não dá para testar agora".
  const naoDa = posicoes[3]
  const ultimoTeste = doNivel.map((c, k) => (TESTE_DO_ROTEIRO.casa(c.texto) ? k : -1)).reduce((a, b) => Math.max(a, b), -1)
  if (naoDa >= 0 && ultimoTeste > naoDa) problemas.push(`Há "${marca} Teste" depois de "${marca} O que não dá para testar agora": os testes vêm antes.`)
  cabs.forEach((c, k) => {
    if (c.nivel !== nivel || !TESTE_DO_ROTEIRO.casa(c.texto)) return
    const corpo = corpoDe(cabs, k, linhas).map((l) => l.trim())
    for (const rotulo of ['**Fazer:**', '**Esperado:**']) {
      if (!corpo.some((l) => l.startsWith(rotulo))) problemas.push(`O "${marca} ${c.texto}" não tem ${rotulo}.`)
    }
  })
  return problemas
}

function conferirDuvidas(linhas, rodada) {
  const problemas = []
  const cabs = cabecalhos(linhas)
  if (!cabs.some((c) => c.nivel === 1 && /^Task .+: dúvidas antes do Plano(\[?, rodada [^\]]+\]?)?$/.test(c.texto))) {
    problemas.push('Falta o título "# Task <card>: dúvidas antes do Plano" (com ", rodada <N>" na rodada 2 em diante).')
  }
  const doisNiveis = cabs.filter((c) => c.nivel === 2)
  const ehBloco = (c) => c.nivel === 2 && /^\d+[).] /.test(c.texto)
  const blocos = doisNiveis.filter(ehBloco)
  if (!blocos.length) problemas.push('Falta ao menos um bloco "## <N>) <pergunta>".')
  cabs.forEach((c, k) => {
    if (!ehBloco(c)) return
    const corpo = corpoDe(cabs, k, linhas).map((l) => l.trim())
    // O rótulo vale com ou sem os dois-pontos: pergunta longa, de vários parágrafos, traz "**Dúvida**" sozinho na linha (visto nos textos reais de dezembro).
    const pos = (rotulo) => corpo.findIndex((l) => l.startsWith(`**${rotulo}:**`) || l.startsWith(`**${rotulo}**`))
    if (pos('Recomendação') >= 0) problemas.push(`O bloco "## ${c.texto}" usa **Recomendação:**; o rótulo certo é **Sugestão:**.`)
    const posicoes = ['Dúvida', 'Exemplo', 'Sugestão'].map(pos)
    posicoes.forEach((p, n) => {
      const nome = ['**Dúvida:**', '**Exemplo:**', '**Sugestão:**'][n]
      if (p < 0 && !(n === 2 && pos('Recomendação') >= 0)) problemas.push(`O bloco "## ${c.texto}" não tem ${nome}.`)
    })
    if (posicoes.every((p) => p >= 0) && !(posicoes[0] < posicoes[1] && posicoes[1] < posicoes[2])) {
      problemas.push(`O bloco "## ${c.texto}" tem os rótulos fora de ordem: **Dúvida:**, **Exemplo:**, **Sugestão:**.`)
    }
  })
  const fim = doisNiveis.findIndex((c) => c.texto === 'De onde vem cada ponto')
  // Opcional; se existir, vem depois do último bloco numerado.
  if (fim >= 0 && fim !== doisNiveis.length - 1) problemas.push('"## De onde vem cada ponto" tem de ser a última seção.')
  // A rodada nova abre dizendo o que a anterior fechou, para o time não reler o que já respondeu: uma seção "## O que a rodada <N> fechou" (a forma dos
  // textos reais) ou, em texto curto, uma linha "O que a rodada anterior fechou: …".
  const dizOQueFechou =
    doisNiveis.some((c) => /^O que a rodada .*fechou/.test(c.texto)) || linhas.some((l) => l.trim().startsWith('O que a rodada anterior fechou:'))
  if (rodada && rodada >= 2 && !dizOQueFechou) {
    problemas.push('Dúvidas da rodada 2 em diante precisam da seção "## O que a rodada <N> fechou" (o que o time já respondeu, e quem).')
  }
  return problemas
}

function conferirPlano(linhas) {
  const problemas = []
  const cabs = cabecalhos(linhas)
  if (!cabs.some((c) => c.nivel === 1 && c.texto.startsWith('Task '))) problemas.push('Falta o título "# Task <card>: <o que entrega>".')
  conferirOrdem(SECOES.plano, cabs.filter((c) => c.nivel === 2), problemas)
  const fases = cabs.filter((c) => (c.nivel === 3 || c.nivel === 4) && c.texto.startsWith('Fase '))
  if (!fases.length) problemas.push('Falta ao menos uma fase ("### Fase 1 - <repositório>: <assunto>").')
  else if (!fases.some((c) => /Fechamento/.test(c.texto))) problemas.push('Falta a fase de Fechamento ("### Fase <N> - Fechamento").')
  return problemas
}

/** As duas linhas que dizem o caminho do card. O molde traz o valor entre <>, que passa como nos outros tipos. */
const LINHAS_DE_CAMINHO = [
  { rotulo: 'Porte:', valido: /^(?:(?:pequeno|médio|grande) [—–-] \S.*|<[^>]*> [—–-] <[^>]*>)$/, forma: 'Porte: <pequeno | médio | grande> — <o critério da régua que decidiu>' },
  { rotulo: 'Próximo passo:', valido: /^(?:(?:segue direto|plano para o time aprovar|dúvidas para o time responder)\.?|<[^>]*>)$/, forma: 'Próximo passo: <segue direto | plano para o time aprovar | dúvidas para o time responder>' }
]

function conferirAvaliacao(linhas) {
  const problemas = []
  const cabs = cabecalhos(linhas)
  if (!cabs.some((c) => c.nivel === 1 && c.texto.startsWith('Avaliação da '))) problemas.push('Falta o título "# Avaliação da <card> — <título curto>".')
  conferirOrdem(SECOES.avaliacao, cabs.filter((c) => c.nivel === 2), problemas)
  const k = cabs.findIndex((c) => c.nivel === 2 && c.texto === '1. Resposta curta')
  if (k >= 0) {
    const linhasDaResposta = corpoDe(cabs, k, linhas)
    const corpo = linhasDaResposta.join('\n')
    for (const r of ['**Tamanho:**', '**Complexidade:**', '**Risco:**']) if (!corpo.includes(r)) problemas.push(`A "1. Resposta curta" não tem ${r}.`)
    for (const { rotulo, valido, forma } of LINHAS_DE_CAMINHO) {
      const linha = linhasDaResposta.map((l) => l.trim()).find((l) => l.startsWith(rotulo))
      if (!linha) problemas.push(`A "1. Resposta curta" não tem a linha "${rotulo}".`)
      else if (!valido.test(linha.slice(rotulo.length).trim())) problemas.push(`"${linha}" não vale: escreva "${forma}".`)
    }
  }
  return problemas
}

function conferirPedido(linhas) {
  // O pedido muda com a atividade (desenvolvimento, correção, teste): só a primeira linha é conferida.
  const primeira = (primeiraComTexto(linhas) ?? '').trim()
  if (primeira.startsWith('#') || primeira.startsWith('@')) return ['A primeira linha do pedido é o título da task, sem "#" e sem menções.']
  return []
}

function conferirComentario(linhas) {
  const cabs = cabecalhos(linhas)
  return cabs.length ? [`Comentário não tem título nem seções (achei "${'#'.repeat(cabs[0].nivel)} ${cabs[0].texto}"): a resposta vem na primeira frase.`] : []
}

function conferirJuntos(linhas, avisos) {
  const problemas = []
  const cabs = cabecalhos(linhas)
  if (!cabs.some((c) => c.nivel === 1 && c.texto.startsWith('Textos para o card '))) problemas.push('Falta o título "# Textos para o card <card> (dois comentários separados; …)".')
  const doisNiveis = cabs.filter((c) => c.nivel === 2)
  const pos = conferirOrdem(SECOES.juntos, doisNiveis, problemas)
  const fatias = []
  // Cada comentário vai do seu título até o do outro (ou o fim): um "#" ou "##" de dentro não o corta, para a regra
  // "a conclusão não tem título #" enxergá-lo.
  const inicio = pos.map((p) => (p >= 0 ? doisNiveis[p].i : -1))
  for (const [k, n] of [[0, 1], [1, 2]]) {
    if (inicio[k] < 0) continue
    const depois = inicio.filter((i) => i > inicio[k])
    fatias.push({ nome: n, linhas: linhas.slice(inicio[k] + 1, depois.length ? Math.min(...depois) : linhas.length) })
  }
  const um = fatias.find((f) => f.nome === 1)
  // Comentário 1: a Conclusão inteira. O "sem título #" vale aqui dentro, não no arquivo (que abre com `# Textos…`).
  if (um) problemas.push(...conferirConclusao(um.linhas, { ajuste: false, exigirTitulo: true }, avisos).map((p) => `Comentário 1: ${p}`))
  const dois = fatias.find((f) => f.nome === 2)
  // Comentário 2: roteiro curto. Só exige um passo numerado e um "Esperado:"; mais que isso pede dois arquivos.
  if (dois) {
    if (!dois.linhas.some((l) => /^\s*\d+\. /.test(l))) problemas.push('Comentário 2: falta ao menos um passo numerado ("1. <o passo>").')
    if (!dois.linhas.some((l) => l.includes('Esperado:'))) problemas.push('Comentário 2: falta ao menos uma linha com "Esperado:".')
    if (cabecalhos(dois.linhas).some((c) => /^Teste\b/.test(c.texto) || c.texto === 'Antes de começar')) {
      avisos.push('O teste pede mais que passos: use dois arquivos (conclusão e roteiro).')
    }
  }
  return { problemas, fatias }
}

// ---------------------------------------------------------------------------------------------------------
// Regras gerais (§5). Estas leem o texto inteiro, bloco cercado incluído: o texto é colado no card do mesmo jeito.
// ---------------------------------------------------------------------------------------------------------
const EXT_CODIGO = 'php|js|ts|vue|mjs|py|sql|css|html|sh'

function ipInterno([a, b]) {
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
}

function regrasGerais(texto, cartao, problemas, avisos) {
  if (cartao) {
    const achados = [...new Set([...texto.matchAll(new RegExp(`[\\w./\\\\-]*\\.(?:${EXT_CODIGO}):\\d+\\b`, 'g'))].map((m) => m[0]))]
    if (achados.length) problemas.push(`Número de linha de código (${achados.slice(0, 3).join(', ')}): cite arquivo e função ("arquivo.php::funcao"), a linha muda.`)
    const linhasCitadas = [...new Set([...texto.matchAll(/\blinhas?\s+\d+(?:\s+(?:a|e)\s+\d+)?/gi)].map((m) => m[0]))]
    if (linhasCitadas.length) avisos.push(`Fala em "${linhasCitadas.slice(0, 3).join('", "')}": se for linha de código, cite arquivo e função; se for linha de tabela da tela, pode ficar.`)
    if (/https?:\/\//.test(texto)) avisos.push('Tem endereço de site (http:// ou https://): confira se o time precisa dele no card.')
  }
  const internos = []
  const outros = []
  for (const m of texto.matchAll(/(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?!\d|\.\d)/g)) {
    const partes = m.slice(1, 5).map(Number)
    if (partes.some((n) => n > 255)) continue
    ;(ipInterno(partes) ? internos : outros).push(m[0])
  }
  if (internos.length) problemas.push(`Endereço IP interno (${[...new Set(internos)].slice(0, 3).join(', ')}): tire do texto.`)
  if (outros.length) avisos.push(`Número com quatro partes (${[...new Set(outros)].slice(0, 3).join(', ')}): se for um IP, tire; se for versão, pode ficar.`)
}

// ---------------------------------------------------------------------------------------------------------
// Entrada pura
// ---------------------------------------------------------------------------------------------------------
export function conferirDocumento({ nome, texto }) {
  const t = nfc(String(texto ?? '').replace(/\r\n/g, '\n'))
  const linhas = contarLinhas(t)
  const reconhecido = reconhecerNome(nome)
  if (!reconhecido.tipo) return { tipo: null, linhas, problemas: reconhecido.problemas, avisos: [] }

  const { tipo } = reconhecido
  const def = TIPOS[tipo]
  const problemas = [...reconhecido.problemas]
  const avisos = []
  const fora = linhasForaDeCerca(t)

  let fatiasDeMencao = null
  if (tipo === 'avaliacao') problemas.push(...conferirAvaliacao(fora))
  else if (tipo === 'duvidas') problemas.push(...conferirDuvidas(fora, reconhecido.rodada))
  else if (tipo === 'plano') problemas.push(...conferirPlano(fora))
  else if (tipo === 'conclusao') problemas.push(...conferirConclusao(fora, { ajuste: false, exigirTitulo: true }))
  else if (tipo === 'ajuste') problemas.push(...conferirConclusao(fora, { ajuste: true, exigirTitulo: true }, avisos))
  else if (tipo === 'roteiro') problemas.push(...conferirRoteiro(fora, { nivel: 2, exigirTitulo: true }))
  else if (tipo === 'pedido') problemas.push(...conferirPedido(fora))
  else if (tipo === 'comentario') problemas.push(...conferirComentario(fora))
  else if (tipo === 'juntos') {
    const j = conferirJuntos(fora, avisos)
    problemas.push(...j.problemas)
    fatiasDeMencao = j.fatias
  }

  regrasGerais(t, def.cartao, problemas, avisos)

  if (def.cartao) {
    // No "juntos" as menções abrem cada comentário (o título do arquivo não vai para o card).
    if (fatiasDeMencao) {
      for (const f of fatiasDeMencao) {
        if (!/@\S/.test(primeiraComTexto(f.linhas) ?? '')) avisos.push(`O comentário ${f.nome} não abre com menções (@) na primeira linha; se o projeto não tem menções, ignore.`)
      }
    } else if (!/@\S/.test(primeiraComTexto(t.split('\n')) ?? '')) {
      avisos.push('A primeira linha não tem menção (@); se o projeto não tem menções, ignore.')
    }
  }
  if (linhas > def.teto) avisos.push(`Tem ${linhas} linhas e o teto de ${def.rotulo.toLowerCase()} é ${def.teto}: corte o que quem lê não usa para decidir ou testar.`)

  return { tipo, linhas, problemas, avisos }
}

// ---------------------------------------------------------------------------------------------------------
// Linha de comando
// ---------------------------------------------------------------------------------------------------------
function principal(args) {
  if (!args.length) {
    console.error('uso: node conferir-documento.mjs <arquivo.md> [mais arquivos]')
    return 2
  }
  let algumProblema = false
  let algumNaoLido = false
  for (const arquivo of args) {
    console.log(arquivo)
    if (!existsSync(arquivo)) {
      console.log('  não existe.')
      algumNaoLido = true
      continue
    }
    let texto
    try {
      texto = readFileSync(arquivo, 'utf8')
    } catch (err) {
      console.log(`  não consegui ler: ${err.message}`)
      algumNaoLido = true
      continue
    }
    const r = conferirDocumento({ nome: arquivo, texto })
    if (!r.tipo) {
      for (const p of r.problemas) console.log(`  ${p}`)
      algumNaoLido = true
      continue
    }
    console.log(`  tipo: ${TIPOS[r.tipo].rotulo} (${r.linhas} linhas)`)
    for (const p of r.problemas) console.log(`  PROBLEMA: ${p}`)
    for (const a of r.avisos) console.log(`  aviso: ${a}`)
    if (!r.problemas.length) console.log('  sem problema.')
    if (r.problemas.length) algumProblema = true
  }
  return algumNaoLido ? 2 : algumProblema ? 1 : 0
}

// Principal só quando executado direto. Compara o caminho real, não o nome: na skill este arquivo é `conferir.mjs`.
const direto = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()
if (direto) process.exitCode = principal(process.argv.slice(2))
