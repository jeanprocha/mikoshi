#!/usr/bin/env node
/**
 * TESTE SECO da SPEC DE PASSAGEM (20/11): `/exec-spec` + uma SPEC pronta abre a atividade SEM a PO regravar a SPEC
 * (`src/main/agentes/passagem-da-spec.ts` e `abrirPelaPassagemDaSpec`, em `ponte/ponte-arquiteta.mjs`).
 *
 * Seco: nenhum modelo, nenhum dólar. Roda as ferramentas DE VERDADE do `ponte/arquiteta.bundle.mjs` num HOME temporário (o molde de
 * `testar-gate-spec.mjs`) e o leitor/orquestrador do `ponte/agentes.bundle.mjs` e da ponte — então **rode `npm run build:ponte` antes**.
 *
 * O que prova (a letra é a do pedido):
 *  (a) uma SPEC real no padrão — nas DUAS formas em que chega (markdown e cópia de tela, sem `#` e `-`) — vira a MESMA estrutura que a PO
 *      gravaria (spec-proposta.json e SPEC.md iguais aos de um `escrever_spec` direto) e chega ao cartão `gate-spec` sem sessão de PO;
 *  (b) SPEC acima de um teto cai na PO, com a lista dos problemas, e NADA é gravado (a atividade nem abre);
 *  (c) documento fora do padrão cai na PO (sem título, sem critérios, seção desconhecida, "perguntas em aberto");
 *  (d) pedido comum, sem `/exec-spec` (e `/exec-plan`), segue como hoje: nenhuma ferramenta é chamada;
 *  (e) com a chave desligada (variável, arquivo ou ficha) segue como hoje, e o evento diz por quê;
 *  e as dispensas: a decisão de estrutura do Jean passa na passagem e deixa de passar quando a PO regrava; o cartão pede a experiência olhada
 *  à PO e não à SPEC pronta; devolvida pelo Jean, a PO recebe a devolução e a atividade já aberta; a rodada de teste que para no cartão.
 *
 * Rode com `node scripts/testar-passagem-da-spec.mjs`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 700).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const url = (p) => pathToFileURL(resolve(p)).href
for (const b of ['arquiteta', 'agentes']) {
  if (!existsSync(join(process.cwd(), 'ponte', `${b}.bundle.mjs`))) {
    console.error(`não achei ponte/${b}.bundle.mjs — rode \`npm run build:ponte\` antes`)
    process.exit(1)
  }
}
// A ponte lê HOME, o modelo, a sessão e a chave na carga do módulo (molde de `testar-agentes-pernas.mjs`).
const homeDaPonte = mkdtempSync(join(tmpdir(), 'mikoshi-passagem-ponte-'))
process.env.HOME = homeDaPonte
process.env.USERPROFILE = homeDaPonte
mkdirSync(join(homeDaPonte, 'mikoshi-ponte', 'sessoes'), { recursive: true })
process.argv[2] = 'claude-opus-5-5'
process.argv[3] = ''
process.argv[4] = 'arq-teste'
const { criarFerramentasArquiteta } = await import(url('ponte/arquiteta.bundle.mjs'))
const agentes = await import(url('ponte/agentes.bundle.mjs'))
const { abrirPelaPassagemDaSpec } = await import(url('ponte/ponte-arquiteta.mjs'))

// ---------------------------------------------------------------------------------------------------------------- os documentos
/** A SPEC no markdown do padrão (a Experiência com o cenário de C1 e C2: tela; C3 é de suíte: código). */
const SPEC_MD = `/exec-spec teste-passagem

# Esconder tarefas concluídas por padrão

## Objetivo
A lista de tarefas passa a esconder as concluídas por padrão, para a pessoa ver primeiro o que falta fazer; um botão mostra todas de novo.

## O pedido
"Quando eu abro a lista, quero ver só o que falta."

## Escopo
### Dentro
- a lista de tarefas esconde as concluídas ao abrir
- um botão "Mostrar concluídas" na lista
### Fora
- apagar tarefas concluídas
- mudar o filtro por etiqueta

## Decisões já tomadas
- O filtro mora na camada de formatação, nunca em \`bin/\`.
- A escolha de mostrar ou esconder vale só até fechar a lista.

## Como saber que ficou certo
- C1: quando a pessoa abre a lista com tarefas concluídas, as concluídas não aparecem
- C2: quando a pessoa clica em "Mostrar concluídas", as concluídas aparecem junto das abertas
- C3: quando se roda a suíte, ela passa sem falha

## Experiência
Fluxo:
1. A pessoa abre a lista de tarefas.
2. Ela vê só as abertas e o botão "Mostrar concluídas".
3. Ela clica no botão e vê todas.
O que ela lê: "Mostrar concluídas"; "Esconder concluídas"
O que muda em cada tela:
- Lista de tarefas — ganha o botão e esconde as concluídas.
Cenários:
- C1: quando a pessoa abre a lista, então vê só as tarefas abertas.
- C2: quando a pessoa clica em "Mostrar concluídas", então vê todas as tarefas.

## Perguntas para a Arquiteta
- Onde o estado do botão fica guardado.

## Ambiente
tipo: desenvolvimento
porte: medio
`

/** O MESMO documento como chega de uma tela renderizada copiada: sem `#` nem `-`, títulos soltos, a Experiência achatada numa linha. */
const SPEC_DA_TELA = `/exec-spec teste-passagem


Esconder tarefas concluídas por padrão
Objetivo
A lista de tarefas passa a esconder as concluídas por padrão, para a pessoa ver primeiro o que falta fazer; um botão mostra todas de novo.

O pedido
"Quando eu abro a lista, quero ver só o que falta."

Escopo
Dentro
a lista de tarefas esconde as concluídas ao abrir
um botão "Mostrar concluídas" na lista
Fora
apagar tarefas concluídas
mudar o filtro por etiqueta
Decisões já tomadas
O filtro mora na camada de formatação, nunca em \`bin/\`.
A escolha de mostrar ou esconder vale só até fechar a lista.
Como saber que ficou certo
C1: quando a pessoa abre a lista com tarefas concluídas, as concluídas não aparecem
C2: quando a pessoa clica em "Mostrar concluídas", as concluídas aparecem junto das abertas
C3: quando se roda a suíte, ela passa sem falha
Experiência
Fluxo: 1. A pessoa abre a lista de tarefas. 2. Ela vê só as abertas e o botão "Mostrar concluídas". 3. Ela clica no botão e vê todas. O que ela lê: "Mostrar concluídas"; "Esconder concluídas". O que muda em cada tela: Lista de tarefas — ganha o botão e esconde as concluídas. Cenários: C1: quando a pessoa abre a lista, então vê só as tarefas abertas. C2: quando a pessoa clica em "Mostrar concluídas", então vê todas as tarefas.

Perguntas para a Arquiteta
Onde o estado do botão fica guardado.
Ambiente
tipo: desenvolvimento
porte: medio
`

const semComandos = (t) => t.replace(/^\/exec-spec[^\n]*\n/, '')

// ---------------------------------------------------------------------------------------------------------------- o laboratório
/** HOME temporário + as ferramentas de verdade, com a perna da PO e um `perguntar` que responde em fila (e anota cada cartão). */
function laboratorio({ respostas = [], repositorios } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-passagem-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  const perguntas = []
  const eventos = []
  const fila = [...respostas]
  const projeto = { apelido: 'teste-passagem', pasta: base, host: 'local', ...(repositorios ? { repositorios } : {}) }
  const servidor = criarFerramentasArquiteta({
    home: base,
    base,
    projeto,
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: (e) => eventos.push(e),
    perguntar: async (p) => {
      perguntas.push(p)
      return fila.shift() ?? { texto: 'Aprovado pela tela.', aprovado: true }
    },
    avisar: () => {},
    papelAtual: () => ({ papel: 'po' })
  })
  const chamadas = []
  const retornos = {}
  const chamar = async (nome, args) => {
    chamadas.push(nome)
    const r = await servidor.instance._registeredTools[nome].handler(args, {})
    retornos[nome] = r.content.map((c) => c.text).join('\n')
    return { texto: retornos[nome], isError: r.isError === true }
  }
  const pastas = () => (existsSync(join(base, 'atividades')) ? readdirSync(join(base, 'atividades')).map((s) => join(base, 'atividades', s)) : [])
  const viva = () => pastas().find((p) => !['concluida', 'cancelada', 'registrada'].includes(JSON.parse(readFileSync(join(p, 'atividade.json'), 'utf8')).estado)) ?? null
  const estado = () => JSON.parse(readFileSync(join(viva(), 'atividade.json'), 'utf8'))
  const ler = (arq) => readFileSync(join(viva(), arq), 'utf8')
  const eventosDePassagem = []
  const passar = (texto, extras = {}) =>
    abrirPelaPassagemDaSpec({
      agentes,
      texto,
      projeto,
      estadoDaViva: null,
      pastaDaViva: viva,
      base,
      env: { MIKOSHI_SPEC_DE_PASSAGEM: '1' },
      multiRepo: (repositorios?.length ?? 0) >= 2,
      chamar,
      enviar: (e) => {
        if (e.event === 'spec-de-passagem') eventosDePassagem.push(e)
      },
      ...extras
    })
  return { base, projeto, chamar, chamadas, retornos, perguntas, eventos, eventosDePassagem, passar, pastas, viva, estado, ler, limpar: () => rmSync(base, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------------------------------------------------------- 0. o leitor
console.log('\n0) O leitor: as duas formas do documento dão a MESMA estrutura')
const lidoMd = agentes.lerSpecPronta(agentes.pedidoDeExecSpec(SPEC_MD).documento)
const lidoTela = agentes.lerSpecPronta(agentes.pedidoDeExecSpec(SPEC_DA_TELA).documento)
{
  ok('o markdown do padrão é lido', lidoMd.ok, JSON.stringify(lidoMd.problemas))
  ok('a cópia da tela (sem # nem -, Experiência achatada) é lida', lidoTela.ok, JSON.stringify(lidoTela.problemas))
  ok('as duas formas dão o MESMO que `escrever_spec` recebe', lidoMd.ok && lidoTela.ok && JSON.stringify(lidoMd.spec.entrada) === JSON.stringify(lidoTela.spec.entrada), (() => { const a = lidoMd.spec?.entrada ?? {}; const b = lidoTela.spec?.entrada ?? {}; return Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => `${k}:\n  md   ${JSON.stringify(a[k])}\n  tela ${JSON.stringify(b[k])}`).join('\n') })())
  const e = lidoMd.spec?.entrada
  ok('título, objetivo, dentro, fora e decisões', lidoMd.spec?.titulo === 'Esconder tarefas concluídas por padrão' && e?.objetivo.startsWith('A lista de tarefas passa a esconder') && e.dentro.length === 2 && e.fora.length === 2 && e.decidiSozinha.length === 2, JSON.stringify(e))
  ok('o pedido vai para o contexto', e?.contexto?.startsWith('O pedido do Jean: "Quando eu abro a lista'), e?.contexto)
  ok('critérios Cn; prova por cenário: C1 e C2 tela, C3 código', e?.criterios.map((c) => `${c.id}:${c.provaPor}`).join() === 'C1:tela,C2:tela,C3:codigo' && !!e.criterios[0].cenario && !e.criterios[2].cenario, JSON.stringify(e?.criterios))
  ok('a Experiência: fluxo em 3 passos, textos entre aspas, o que muda', e?.experiencia?.fluxo.length === 3 && e.experiencia.textos.join('|') === 'Mostrar concluídas|Esconder concluídas' && e.experiencia.muda.length === 1, JSON.stringify(e?.experiencia))
  ok('a prova por onde foi DEDUZIDA vem dita (o documento não a diz)', lidoMd.spec?.provaPorDeduzida.length === 3 && lidoMd.spec.tipo === 'desenvolvimento' && lidoMd.spec.porte === 'medio')
  const semPrefixo = agentes.lerSpecPronta(semComandos(SPEC_MD).replace(/^# /m, '')) // o título sem `# ` (a primeira linha solta)
  ok('o título pode vir sem "# "', semPrefixo.ok && semPrefixo.spec.titulo === 'Esconder tarefas concluídas por padrão', JSON.stringify(semPrefixo.problemas))
  const explicito = agentes.lerSpecPronta(`Título qualquer\nObjetivo\nUm objetivo com mais de vinte caracteres, no padrão.\nDentro\nmudar a coisa\nComo saber que ficou certo\nC1: quando a pessoa faz X, Y acontece (prova: codigo)\nC2: quando se roda a suíte, ela passa\nAmbiente\ntipo: desenvolvimento\nporte: medio`)
  ok('"(prova: codigo)" explícito vale e sai do texto; sem Cn vira numeração por posição', explicito.ok && explicito.spec.entrada.criterios[0].texto === 'quando a pessoa faz X, Y acontece' && explicito.spec.entrada.criterios[0].provaPor === 'codigo', JSON.stringify(explicito))
  const parece = agentes.lerSpecPronta(`Título qualquer\nObjetivo\nUm objetivo com mais de vinte caracteres, no padrão.\nDentro\nmudar a coisa\nComo saber que ficou certo\nC1: quando a pessoa clica no botão, a tela mostra a lista (prova: codigo)\nAmbiente\ntipo: desenvolvimento\nporte: medio`)
  ok('critério de API sem cenário fica como código e vai nomeado ao cartão (a plataforma só manda à QA o que tem cenário)', (() => { const api = agentes.lerSpecPronta(`Título qualquer\nObjetivo\nUm objetivo com mais de vinte caracteres, no padrão.\nDentro\nmudar a coisa\nComo saber que ficou certo\nC1: quando se chama a Api, o status é 200\nAmbiente\ntipo: desenvolvimento\nporte: medio`); return api.ok && api.spec.entrada.criterios[0].provaPor === 'codigo' && api.spec.provaPorDeduzida[0].pareceDeTelaOuApi === true && JSON.stringify(agentes.chamadasDaPassagem(api.spec, { multiRepo: false }).aprovar.discovery_nao_verificado).includes('parece de tela ou API') })())
  ok('TRAVA: critério que fala de tela e ficaria como código (sem cenário) NÃO abre: cai na PO, dizendo qual', (() => { const t = agentes.lerSpecPronta(`Título qualquer\nObjetivo\nUm objetivo com mais de vinte caracteres, no padrão.\nDentro\nmudar a coisa\nComo saber que ficou certo\nC1: quando a pessoa clica no botão, a tela mostra a lista\nAmbiente\ntipo: desenvolvimento\nporte: medio`); return !t.ok && t.problemas.some((p) => p.startsWith('C1 fala de tela') && p.includes('QA')) })())
  ok('...com (prova: codigo) explícito ou com cenário na Experiência a trava não age', parece.ok && lidoMd.ok)
}

// ---------------------------------------------------------------------------------------------------------------- a
console.log('\n(a) A SPEC pronta vira a MESMA estrutura que a PO gravaria e chega ao cartão sem sessão de PO')
for (const [rotulo, texto] of [['markdown', SPEC_MD], ['cópia da tela', SPEC_DA_TELA]]) {
  const lab = laboratorio()
  const ref = laboratorio()
  try {
    const r = await lab.passar(texto)
    ok(`[${rotulo}] destino "bola": o Jean aprovou no cartão e a vez é da Arquiteta`, r.destino === 'bola', JSON.stringify(r))
    ok(`[${rotulo}] as três ferramentas, nessa ordem, e só elas`, lab.chamadas.join() === 'iniciar_atividade,escrever_spec,aprovar_spec', lab.chamadas.join())
    const card = lab.perguntas[0]
    ok(`[${rotulo}] UM cartão gate-spec (o de sempre)`, lab.perguntas.length === 1 && card?.tipo === 'gate-spec' && card.natureza === 'aprovacao' && card.rotulo === 'Aprovação · SPEC', JSON.stringify(card)?.slice(0, 300))
    ok(`[${rotulo}] o cartão diz, numa linha, que a SPEC veio pronta e não foi reescrita`, card?.spec?.lido[0]?.startsWith('A SPEC veio pronta do Jean (/exec-spec)') && card.texto.includes('sem a PO reescrever'), card?.spec?.lido?.join(' | '))
    ok(`[${rotulo}] o cartão leva objetivo, dentro, fora, critérios com o selo de prova e as decisões do Jean`, card?.spec?.objetivo.startsWith('A lista de tarefas') && card.spec.dentro.length === 2 && card.spec.fora.length === 2 && card.spec.criterios.map((c) => `${c.id}:${c.provaPor}`).join() === 'C1:tela,C2:tela,C3:codigo' && card.spec.decisoes[0].startsWith('Do Jean, na SPEC (não reabrir): O filtro mora'), JSON.stringify(card?.spec)?.slice(0, 500))
    ok(`[${rotulo}] o "não verificado" diz que a plataforma não olhou a tela nem a API`, card?.spec?.naoVerificado[0]?.includes('A plataforma não olhou a tela') && card.spec.naoVerificado[0].includes('deduziu'), card?.spec?.naoVerificado?.[0])
    ok(`[${rotulo}] o cartão sai com a conferência do chat pedida, como o de hoje`, card?.conferencia === 'pedir', JSON.stringify(card?.conferencia))
    ok(`[${rotulo}] aprovada: a atividade está em "plano" e o spec.json nasceu com a origem escrever_spec`, lab.estado().estado === 'plano' && JSON.parse(lab.ler('spec.json')).origem === 'escrever_spec', lab.estado().estado)
    ok(`[${rotulo}] a atividade nasceu como desenvolvimento médio, com o ok da SPEC exigido (o fluxo da PO)`, lab.estado().tipo === 'desenvolvimento' && lab.estado().porte === 'medio' && lab.estado().exigeOkSpec === true)
    const ev = lab.eventosDePassagem.map((e) => e.resultado).join()
    ok(`[${rotulo}] eventos: gravada e aprovada (a medição enxerga a passagem)`, ev === 'gravada,aprovada', ev)

    // A MESMA estrutura que a PO gravaria: o escrever_spec direto, com a mesma entrada, na atividade da PO.
    const e = lidoMd.spec.entrada
    await ref.chamar('iniciar_atividade', { titulo: 'Esconder tarefas concluídas por padrão', objetivo: e.objetivo, tipo: 'desenvolvimento', porte: 'medio' })
    const escrita = await ref.chamar('escrever_spec', e)
    ok(`[${rotulo}] (referência) a PO, com a mesma entrada, grava sem recusa — só a decisão de estrutura é dispensada na passagem`, escrita.isError === true && escrita.texto.includes('decidiSozinha[0] fala de estrutura'), escrita.texto.slice(0, 400))
    const semEstrutura = { ...e, decidiSozinha: [e.decidiSozinha[1]] }
    const viaPo = await ref.chamar('escrever_spec', semEstrutura)
    ok(`[${rotulo}] (referência) a mesma SPEC sem a decisão de estrutura passa pelo escrever_spec direto`, !viaPo.isError, viaPo.texto.slice(0, 300))
    const tirarHora = (j) => ({ ...j, aprovadaEm: 'x', specMd: undefined, decidiSozinha: undefined })
    const daPassagem = JSON.parse(lab.ler('spec.json'))
    const daPo = JSON.parse(ref.ler('spec-proposta.json'))
    const mesmoSemDecisao = JSON.stringify({ ...tirarHora(daPassagem), decisoes: undefined }) === JSON.stringify({ ...tirarHora(daPo), decisoes: undefined })
    ok(`[${rotulo}] spec.json da passagem = o da PO (objetivo, dentro, fora, critérios com provaPor, experiência, perguntas) — fora as decisões`, mesmoSemDecisao, `${JSON.stringify(tirarHora(daPassagem)).slice(0, 400)}\n${JSON.stringify(tirarHora(daPo)).slice(0, 400)}`)
    const mdPassagem = lab.ler('SPEC.md').split('\n## Decisões do Jean')[0]
    ok(`[${rotulo}] o SPEC.md é o gerado por gerarSpecMd: mesmas seções, na mesma ordem`, ['# Esconder', '## Objetivo', '## Contexto', '## Escopo', '## Decidi sozinha', '## Como saber que ficou certo', '## Experiência', '## Perguntas para a Arquiteta'].every((t, i, l) => mdPassagem.includes(t) && (i === 0 || mdPassagem.indexOf(l[i - 1]) < mdPassagem.indexOf(t))), mdPassagem.slice(0, 400))
    ok(`[${rotulo}] a marca da passagem fica na pasta (aguardando: false, com o hash do SPEC.md)`, JSON.parse(lab.ler('passagem-da-spec.json')).aguardando === false && /^[0-9a-f]{64}$/.test(JSON.parse(lab.ler('passagem-da-spec.json')).specMdSha256))
  } finally {
    lab.limpar()
    ref.limpar()
  }
}

// ---------------------------------------------------------------------------------------------------------------- b
console.log('\n(b) SPEC acima de um teto cai na PO, com a lista dos problemas — e nada é gravado')
{
  const lab = laboratorio()
  try {
    const longo = SPEC_MD.replace('- a lista de tarefas esconde as concluídas ao abrir', `- ${'a lista de tarefas esconde as concluídas ao abrir, com todo o cuidado do mundo. '.repeat(8)}`).replace('- C3: quando se roda a suíte, ela passa sem falha', `- C3: quando se roda a suíte, ela passa sem falha, ${'e continua passando '.repeat(30)}`)
    const r = await lab.passar(longo)
    ok('destino "po" e o bloco traz a lista (dentro e critério acima do teto)', r.destino === 'po' && r.bloco.includes('dentro[0]') && r.bloco.includes('C3:') && r.bloco.includes('o teto'), r.bloco)
    ok('o bloco diz o que foi feito: nada gravado, atividade não aberta', r.bloco.includes('Nada foi gravado') && r.bloco.includes('SPEC é do Jean'), r.bloco)
    ok('NENHUMA ferramenta foi chamada, nenhuma atividade nasceu, nenhum cartão', lab.chamadas.length === 0 && lab.pastas().length === 0 && lab.perguntas.length === 0)
    const ev = lab.eventosDePassagem[0]
    ok('o evento diz que caiu na PO e por quê (validação, com os problemas)', ev?.resultado === 'caiu-na-po' && ev.motivo === 'validacao' && ev.problemas.length >= 2, JSON.stringify(ev))
    const objetivoLongo = agentes.lerSpecPronta(semComandos(SPEC_MD).replace(/## Objetivo\n.*\n/, `## Objetivo\n${'A lista esconde as concluídas para a pessoa ver o que falta. '.repeat(20)}\n`))
    ok('o objetivo acima do teto também cai (o mesmo teto de escrever_spec)', !objetivoLongo.ok && objetivoLongo.problemas.some((p) => p.startsWith('objetivo:')), JSON.stringify(objetivoLongo.problemas))
    const regressao = agentes.lerSpecPronta(semComandos(SPEC_MD).replace('- C3: quando se roda a suíte, ela passa sem falha', '- C3: quando a pessoa abre a lista, ela continua funcionando como antes'))
    ok('critério de regressão com prova pela tela cai (é da suíte; a regra é a da PO)', !regressao.ok || regressao.spec.entrada.criterios[2].provaPor === 'codigo', JSON.stringify(regressao.problemas))
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------------------------------------------------- c
console.log('\n(c) Documento fora do padrão cai na PO')
{
  const casos = [
    ['prosa solta, sem seção nenhuma', '/exec-spec teste-passagem\n\nQuero que a lista esconda as concluídas, tá? Obrigado.', /fora de qualquer seção|falta a seção "Objetivo"/],
    ['sem título (começa em "Objetivo")', '/exec-spec teste-passagem\n\nObjetivo\nUm objetivo com mais de vinte caracteres.\nDentro\nx\nComo saber que ficou certo\nC1: quando a pessoa faz X, Y acontece', /sem título/],
    ['sem critérios', '/exec-spec teste-passagem\n\nTítulo\nObjetivo\nUm objetivo com mais de vinte caracteres.\nDentro\nmudar a lista', /falta "Como saber que ficou certo"/],
    ['seção desconhecida em markdown', `${SPEC_MD}\n## Riscos\n- vários\n`, /seção "Riscos" não reconhecida/],
    ['"Perguntas em aberto"', `${SPEC_MD}\n## Perguntas em aberto\n- quem decide?\n`, /Perguntas em aberto/],
    ['critério que não é "quando X, Y"', SPEC_MD.replace('- C3: quando se roda a suíte, ela passa sem falha', '- C3: tudo funciona direito'), /C3: escreva "quando X, Y"/],
    ['critério marcado (prova: tela) sem Experiência', semComandos(SPEC_MD).replace(/## Experiência[\s\S]*?## Perguntas/, '## Perguntas').replace('- C1: quando a pessoa abre a lista com tarefas concluídas, as concluídas não aparecem', '- C1: quando a pessoa abre a lista com tarefas concluídas, as concluídas não aparecem (prova: tela)').replace('as concluídas aparecem junto das abertas', 'as concluídas aparecem junto das abertas (prova: codigo)').replace(/^/, '/exec-spec teste-passagem\n'), /C1: critério de tela precisa do cenario|a experiência é obrigatória/],
    ['Experiência sem os rótulos do padrão', SPEC_MD.replace(/Fluxo:[\s\S]*?(?=\n## Perguntas)/, 'A pessoa abre a lista e vê o resultado.\n'), /Experiência não traz nenhum dos rótulos/],
    ['projeto diferente na primeira linha', SPEC_MD.replace('/exec-spec teste-passagem', '/exec-spec dkt'), null]
  ]
  for (const [nome, texto, re] of casos) {
    const lab = laboratorio()
    try {
      const r = await lab.passar(texto)
      const ev = lab.eventosDePassagem[0]
      ok(`${nome}: cai na PO com a lista, sem gravar nada`, r.destino === 'po' && ev?.resultado === 'caiu-na-po' && lab.chamadas.length === 0 && lab.pastas().length === 0 && (re ? re.test(r.bloco) : r.bloco.includes('projeto')), `${r.destino}\n${r.bloco?.slice(0, 500)}`)
    } finally {
      lab.limpar()
    }
  }
  // Tipo e porte NÃO têm padrão: sem os dois no "Ambiente", quem escolhe é a PO.
  for (const [nome, texto] of [
    ['sem tipo nem porte', SPEC_MD.replace('\n## Ambiente\ntipo: desenvolvimento\nporte: medio\n', '')],
    ['só o tipo', SPEC_MD.replace('porte: medio\n', '')],
    ['só o porte', SPEC_MD.replace('tipo: desenvolvimento\n', '')]
  ]) {
    const lab = laboratorio()
    try {
      const r = await lab.passar(texto)
      ok(`${nome}: cai na PO com o motivo "tipo ou porte não determinado", sem abrir nada`, r.destino === 'po' && r.bloco.includes('tipo ou porte não determinado') && lab.eventosDePassagem[0]?.motivo === 'perfil-indeterminado' && lab.chamadas.length === 0 && lab.pastas().length === 0, r.bloco)
    } finally {
      lab.limpar()
    }
  }
  ok('tipo que não existe também cai na PO', !agentes.lerSpecPronta(semComandos(SPEC_MD).replace('tipo: desenvolvimento', 'tipo: ajuste')).ok)
  // Perfil que dispensa a PO (documentação, pequeno…): a plataforma só ABRE a atividade com o perfil do documento e passa a bola à Arquiteta.
  for (const [tipo, porte] of [['documentacao', 'medio'], ['desenvolvimento', 'pequeno']]) {
    const lab = laboratorio()
    try {
      const r = await lab.passar(SPEC_MD.replace('tipo: desenvolvimento', `tipo: ${tipo}`).replace('porte: medio', `porte: ${porte}`))
      ok(`${tipo} ${porte} (sem PO): abre, grava a SPEC do dono pelo registrar_atividade, sem cartão; a bola vai à Arquiteta`, r.destino === 'bola' && lab.chamadas[0] === 'iniciar_atividade' && lab.chamadas.slice(1).every((c) => c === 'registrar_atividade') && !lab.chamadas.includes('escrever_spec') && lab.perguntas.length === 0 && lab.estado().tipo === tipo && lab.estado().porte === porte && lab.eventosDePassagem[0]?.resultado === 'aberta-sem-po' && lab.eventosDePassagem[0]?.specGravada === true, JSON.stringify(lab.eventosDePassagem))
    } finally {
      lab.limpar()
    }
  }
  // 21/11: o perfil vem ANTES dos problemas da SPEC. Medido nas 28 SPECs reais: 11 de perfil sem PO caíam na PO por regra que só serve a quem
  // grava a SPEC (a trava da tela, em 27 das 28). Só o que impede ABRIR a atividade (título, objetivo, tipo, porte) barra o perfil sem PO.
  console.log('\nO perfil antes dos problemas da SPEC: sem PO, só o que impede abrir a atividade barra')
  {
    const semExperiencia = SPEC_MD.replace(/## Experiência[\s\S]*?(?=## Perguntas)/, '')
    const comPerfil = (md, tipo, porte) => md.replace('tipo: desenvolvimento', `tipo: ${tipo}`).replace('porte: medio', `porte: ${porte}`)
    const docTela = comPerfil(semComandos(semExperiencia), 'documentacao', 'pequeno')
    const l1 = agentes.lerSpecPronta(docTela)
    ok('documentação pequeno com critério que "fala de tela", sem cenário e sem prova: perfil-sem-po', !l1.ok && l1.motivo === 'perfil-sem-po' && !!l1.abertura && l1.ignorados?.some((x) => /fala de tela/.test(x)), JSON.stringify(l1).slice(0, 400))
    const l2 = agentes.lerSpecPronta(comPerfil(semComandos(SPEC_MD).replace('## Decisões já tomadas', '## Riscos\n- vários\n\n## Decisões já tomadas').replace(/### Dentro[\s\S]*?### Fora/, '### Fora'), 'desenvolvimento', 'pequeno'))
    ok('desenvolvimento pequeno com seção desconhecida e sem "Dentro": perfil-sem-po, com os problemas em ignorados', !l2.ok && l2.motivo === 'perfil-sem-po' && (l2.ignorados?.length ?? 0) >= 2 && l2.ignorados.some((x) => /Riscos/.test(x)) && l2.ignorados.some((x) => /Dentro/.test(x)), JSON.stringify(l2).slice(0, 500))
    const l3 = agentes.lerSpecPronta(comPerfil(semComandos(SPEC_MD).replace(/## Objetivo\n[^\n]*\n\n/, ''), 'verificacao', 'medio'))
    ok('verificação médio sem "Objetivo" continua barrada (problema de abertura)', !l3.ok && l3.motivo !== 'perfil-sem-po' && l3.problemas.some((x) => /Objetivo/.test(x)), JSON.stringify(l3).slice(0, 300))
    const l4 = agentes.lerSpecPronta(comPerfil(semComandos(SPEC_MD).replace('# Esconder tarefas concluídas por padrão\n\n', ''), 'documentacao', 'pequeno'))
    ok('documentação pequeno sem título continua barrada', !l4.ok && l4.motivo !== 'perfil-sem-po' && l4.problemas.some((x) => /sem título/.test(x)), JSON.stringify(l4).slice(0, 300))
    const l5 = agentes.lerSpecPronta(semComandos(semExperiencia))
    ok('desenvolvimento médio com o mesmo critério de tela sem cenário continua nao-reconhecido (a trava vale para quem tem PO)', !l5.ok && l5.motivo === 'nao-reconhecido' && l5.problemas.some((x) => /fala de tela/.test(x)), JSON.stringify(l5).slice(0, 300))
    ok('perfil que não existe continua barrando mesmo com tipo e porte ditos', !agentes.lerSpecPronta(comPerfil(semComandos(semExperiencia), 'ajuste', 'pequeno')).ok && agentes.lerSpecPronta(comPerfil(semComandos(semExperiencia), 'documentacao', 'enorme')).motivo !== 'perfil-sem-po')
    const lab = laboratorio()
    try {
      const r = await lab.passar(comPerfil(semExperiencia, 'documentacao', 'medio'))
      const ev = lab.eventosDePassagem[0]
      ok('o caminho inteiro com problema da SPEC: só iniciar_atividade, sem cartão, aberta-sem-po com a contagem dos ignorados', r.destino === 'bola' && lab.chamadas.join() === 'iniciar_atividade' && lab.perguntas.length === 0 && ev?.resultado === 'aberta-sem-po' && ev.ignorados >= 1, JSON.stringify(lab.eventosDePassagem))
    } finally {
      lab.limpar()
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------- SPEC do dono, sem PO
console.log('\nPerfil sem PO: a plataforma grava a SPEC do dono (22/11; a Arquiteta redigitava a SPEC inteira, 10 chamadas medidas em 21/11)')
{
  const doc = (tipo, porte, md = SPEC_MD) => md.replace('tipo: desenvolvimento', `tipo: ${tipo}`).replace('porte: medio', `porte: ${porte}`)
  const lab = laboratorio()
  try {
    const r = await lab.passar(doc('documentacao', 'medio'))
    const ev = lab.eventosDePassagem[0]
    ok('só as chamadas esperadas: iniciar_atividade e uma registrar_atividade por seção, na ordem', lab.chamadas.join() === 'iniciar_atividade,registrar_atividade,registrar_atividade,registrar_atividade,registrar_atividade,registrar_atividade,registrar_atividade', lab.chamadas.join())
    ok('o destino é a bola (a Arquiteta), com o bloco de "SPEC já gravada"', r.destino === 'bola' && r.blocoParaArquiteta === agentes.BLOCO_DA_SPEC_JA_GRAVADA && /já está gravada como ele escreveu/.test(r.blocoParaArquiteta) && /Não regrave nem reescreva a SPEC/.test(r.blocoParaArquiteta), JSON.stringify(r))
    ok('o evento: aberta-sem-po com specGravada true e sem "porque"', ev?.resultado === 'aberta-sem-po' && ev.specGravada === true && !('porque' in ev), JSON.stringify(ev))
    // 22/12: a marca que dispensa a guarda das decisões do time (`aprovar_spec`/`aprovar_plano`) enquanto o SPEC.md é o que a plataforma gravou do Jean.
    const marcaSemPo = JSON.parse(lab.ler('passagem-da-spec.json'))
    ok('a marca da passagem sem PO: `semPo`, `aguardando` falso e o hash do SPEC.md gravado', marcaSemPo.semPo === true && marcaSemPo.aguardando === false && marcaSemPo.specMdSha256 === (await import('node:crypto')).createHash('sha256').update(lab.ler('SPEC.md'), 'utf8').digest('hex'), JSON.stringify(marcaSemPo))
    const md = lab.ler('SPEC.md')
    const cab = [...md.matchAll(/^## (.+?)(?: \(\d\d:\d\d\))?$/gm)].map((m) => m[1]).join(' | ')
    ok('o SPEC.md tem as seções do caminho da Arquiteta, nessa ordem', cab === 'Objetivo | SPEC — escopo | SPEC — decisoes | SPEC — criterios | SPEC — experiencia | SPEC — contexto | SPEC — perguntas', cab)
    const e = lidoMd.spec.entrada
    const faltando = [e.objetivo, ...e.dentro, ...e.fora, ...e.criterios.map((c) => c.texto), ...e.perguntasParaArquiteta, e.contexto, ...e.experiencia.fluxo, ...e.experiencia.muda, ...e.criterios.filter((c) => c.cenario).map((c) => c.cenario)].filter((t) => !md.includes(t))
    ok('100% do conteúdo do dono: objetivo, cada Dentro e Fora, critério, pergunta, o pedido e a Experiência', faltando.length === 0, JSON.stringify(faltando))
    ok('cada decisão com o prefixo "Do Jean, na SPEC (não reabrir)"', e.decidiSozinha.every((d) => md.includes(`- Do Jean, na SPEC (não reabrir): ${d}`)))
    ok('os critérios C1 a C3 saem de "Como saber que ficou certo" e estão no estado da atividade', lab.estado().criterios.map((c) => c.id).join() === 'C1,C2,C3' && md.includes('### Como saber que ficou certo'), JSON.stringify(lab.estado().criterios))
    ok('a marca "(prova: …)" não é inventada: a prova deduzida não entra no texto', !/\(prova:/.test(md))
    ok('sem escrever_spec, sem spec-proposta.json, sem cartão e sem marca da passagem', !existsSync(join(lab.viva(), 'spec-proposta.json')) && lab.perguntas.length === 0)
  } finally {
    lab.limpar()
  }
  // A prova que o dono escreveu fica no texto (o perfil sem PO não tem campo de prova por critério).
  const comProva = laboratorio()
  try {
    await comProva.passar(doc('documentacao', 'medio', SPEC_MD.replace('- C3: quando se roda a suíte, ela passa sem falha', '- C3: quando se roda a suíte, ela passa sem falha (prova: codigo)')))
    ok('"(prova: codigo)" escrito pelo dono continua no critério', /- C3: quando se roda a suíte, ela passa sem falha \(prova: codigo\)/.test(comProva.ler('SPEC.md')) && comProva.eventosDePassagem[0]?.specGravada === true)
  } finally {
    comProva.limpar()
  }
  // Com problema da SPEC (`ignorados`): como antes, só abre.
  const ig = laboratorio()
  try {
    const r = await ig.passar(doc('documentacao', 'medio', SPEC_MD.replace(/## Experiência[\s\S]*?(?=## Perguntas)/, '')))
    const ev = ig.eventosDePassagem[0]
    ok('documento com problema da SPEC (ignorados): só iniciar_atividade, nada de SPEC, specGravada false, sem bloco', r.destino === 'bola' && !r.blocoParaArquiteta && ig.chamadas.join() === 'iniciar_atividade' && ev?.specGravada === false && ev.ignorados >= 1 && !/^## SPEC — /m.test(ig.ler('SPEC.md')), JSON.stringify(ev))
  } finally {
    ig.limpar()
  }
  // Seção acima do limite: nada gravado da SPEC, atividade aberta.
  const grande = laboratorio()
  try {
    const longo = SPEC_MD.replace('- Onde o estado do botão fica guardado.', `- ${'Onde o estado do botão fica guardado e por quanto tempo. '.repeat(50)}`)
    const r = await grande.passar(doc('documentacao', 'medio', longo))
    const ev = grande.eventosDePassagem[0]
    ok('seção acima do limite: só iniciar_atividade, SPEC.md sem seção nenhuma, specGravada false com o porquê', r.destino === 'bola' && !r.blocoParaArquiteta && grande.chamadas.join() === 'iniciar_atividade' && ev?.specGravada === false && /SPEC — perguntas/.test(ev.porque) && /limite é 2000/.test(ev.porque) && !/^## SPEC — /m.test(grande.ler('SPEC.md')), JSON.stringify(ev))
  } finally {
    grande.limpar()
  }
  // Recusa no meio da gravação: o que entrou é desfeito (SPEC.md e critérios voltam ao que eram).
  const meio = laboratorio()
  try {
    let n = 0
    const r = await meio.passar(doc('documentacao', 'medio'), { chamar: async (nome, args) => (nome === 'registrar_atividade' && ++n === 4 ? { texto: 'recusado de propósito', isError: true } : meio.chamar(nome, args)) })
    const ev = meio.eventosDePassagem[0]
    ok('recusa na 4ª seção: tudo desfeito (sem seção da SPEC, sem critérios), atividade aberta, specGravada false com o porquê', r.destino === 'bola' && !r.blocoParaArquiteta && ev?.specGravada === false && /desfeito/.test(ev.porque) && !/^## SPEC — /m.test(meio.ler('SPEC.md')) && (meio.estado().criterios ?? []).length === 0, JSON.stringify(ev))
  } finally {
    meio.limpar()
  }
  // Perfil com PO: inalterado.
  const comPo = laboratorio()
  try {
    await comPo.passar(SPEC_MD)
    ok('perfil com PO (desenvolvimento médio): iniciar, escrever_spec e aprovar_spec, sem registrar_atividade', comPo.chamadas.join() === 'iniciar_atividade,escrever_spec,aprovar_spec' && comPo.eventosDePassagem.map((x) => x.resultado).join() === 'gravada,aprovada')
  } finally {
    comPo.limpar()
  }
}

// ---------------------------------------------------------------------------------------------------------------- d
console.log('\n(d) Pedido comum, sem /exec-spec, segue como hoje')
{
  const lab = laboratorio()
  try {
    for (const [nome, texto] of [
      ['pedido de uma linha', 'Esconda as tarefas concluídas por padrão na lista.'],
      ['SPEC colada SEM o comando', semComandos(SPEC_MD)],
      ['/exec-plan (não é da passagem)', SPEC_MD.replace('/exec-spec', '/exec-plan')],
      ['/exec-spec sem documento embaixo', '/exec-spec teste-passagem'],
      ['o comando no meio do texto', `Rode o /exec-spec abaixo\n${semComandos(SPEC_MD)}`]
    ]) {
      const r = await lab.passar(texto)
      ok(`${nome}: destino "nada", sem ferramenta, sem evento`, r.destino === 'nada' && lab.chamadas.length === 0 && lab.eventosDePassagem.length === 0, JSON.stringify(r))
    }
    const emCurso = await abrirPelaPassagemDaSpec({ agentes, texto: SPEC_MD, projeto: lab.projeto, estadoDaViva: 'spec', pastaDaViva: lab.viva, base: lab.base, env: { MIKOSHI_SPEC_DE_PASSAGEM: '1' }, chamar: lab.chamar, enviar: () => {} })
    ok('com a atividade já em curso (relançamento do vigia), o fluxo de sempre decide', emCurso.destino === 'nada' && lab.chamadas.length === 0)
    const recebida = await abrirPelaPassagemDaSpec({ agentes, texto: SPEC_MD, projeto: lab.projeto, estadoDaViva: 'recebida', pastaDaViva: lab.viva, base: lab.base, env: { MIKOSHI_SPEC_DE_PASSAGEM: '1' }, chamar: lab.chamar, enviar: () => {} })
    ok('mas com a casca "recebida" (o que a web cria no envio) a passagem vale', recebida.destino === 'bola', JSON.stringify(recebida))
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------------------------------------------------- e
console.log('\n(e) DESLIGADA POR PADRÃO: só liga por escolha explícita, e o ".desligada" vale sobre tudo')
{
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-passagem-chave-'))
  const ficha = (valor) => {
    mkdirSync(join(base, 'projeto', 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(join(base, 'projeto', 'docs', '.IA', 'environment', 'ambientes.json'), JSON.stringify({ homologacao: { specDePassagem: valor } }), 'utf8')
    return join(base, 'projeto')
  }
  try {
    ok('desligada por padrão (sem variável, arquivo nem ficha)', agentes.passagemLigada({ env: {}, base }).ligada === false)
    for (const v of ['1', 'sim', 'on', 'true', 'ligada']) ok(`a variável MIKOSHI_SPEC_DE_PASSAGEM=${v} liga`, agentes.passagemLigada({ env: { MIKOSHI_SPEC_DE_PASSAGEM: v }, base }).ligada === true)
    for (const v of ['0', 'off', 'nao', 'false', 'desligada', '', 'talvez']) ok(`a variável MIKOSHI_SPEC_DE_PASSAGEM="${v}" não liga`, agentes.passagemLigada({ env: { MIKOSHI_SPEC_DE_PASSAGEM: v }, base }).ligada === false)
    writeFileSync(join(base, 'spec-de-passagem.ligada'), '', 'utf8')
    ok('o arquivo spec-de-passagem.ligada na pasta da ponte liga (sem implantar)', agentes.passagemLigada({ env: {}, base }).ligada === true)
    ok('...mas a variável em 0 vence o arquivo', agentes.passagemLigada({ env: { MIKOSHI_SPEC_DE_PASSAGEM: '0' }, base }).ligada === false)
    writeFileSync(join(base, 'spec-de-passagem.desligada'), '', 'utf8')
    ok('o arquivo spec-de-passagem.desligada vale sobre tudo (arquivo .ligada, variável 1 e ficha true)', agentes.passagemLigada({ env: { MIKOSHI_SPEC_DE_PASSAGEM: '1' }, base, pastaDoProjeto: ficha(true) }).ligada === false)
    rmSync(join(base, 'spec-de-passagem.desligada'))
    rmSync(join(base, 'spec-de-passagem.ligada'))
    ok('a chave specDePassagem: true na ficha liga SÓ aquele projeto', agentes.passagemLigada({ env: {}, base, pastaDoProjeto: ficha(true) }).ligada === true && agentes.passagemLigada({ env: {}, base }).ligada === false)
    ok('specDePassagem: false na ficha vence o arquivo .ligada', (writeFileSync(join(base, 'spec-de-passagem.ligada'), '', 'utf8'), agentes.passagemLigada({ env: {}, base, pastaDoProjeto: ficha(false) }).ligada === false))
    ok('ficha ilegível ou sem a chave não liga', agentes.passagemLigada({ env: {}, base: join(base, 'x'), pastaDoProjeto: join(base, 'nao-existe') }).ligada === false)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
  // Desligada, a plataforma NÃO chama ferramenta, NÃO emite evento nenhum e NÃO devolve bloco: o pedido segue à PO como sempre.
  for (const [nome, env] of [['padrão (sem nada)', {}], ['variável em 0', { MIKOSHI_SPEC_DE_PASSAGEM: '0' }]]) {
    const lab = laboratorio()
    try {
      const r = await abrirPelaPassagemDaSpec({ agentes, texto: SPEC_MD, projeto: lab.projeto, estadoDaViva: null, pastaDaViva: lab.viva, base: lab.base, env, chamar: lab.chamar, enviar: (e) => lab.eventosDePassagem.push(e) })
      ok(`${nome}: destino "nada", nenhuma ferramenta, nenhuma atividade, nenhum evento, sem bloco`, r.destino === 'nada' && r.bloco === undefined && lab.chamadas.length === 0 && lab.pastas().length === 0 && lab.eventosDePassagem.length === 0, JSON.stringify(r))
    } finally {
      lab.limpar()
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------- as dispensas
console.log('\nAs dispensas: o que só existe para obrigar a PO não vale numa SPEC pronta; o que protege conteúdo continua')
{
  const lab = laboratorio({ respostas: [{ texto: 'Troque o botão por um link.', aprovado: false }] })
  try {
    const r0 = await lab.passar(SPEC_MD)
    ok('(preparo) o Jean devolveu a SPEC no cartão: a PO assume com a atividade aberta', r0.destino === 'po')
    // A PO regrava a SPEC (a devolução do Jean): a SPEC passa a ser dela e vale a régua inteira.
    const reescrita = await lab.chamar('escrever_spec', lidoMd.spec.entrada)
    ok('a decisão de estrutura do Jean passou na passagem; regravada pela PO, a mesma decisão é recusada (a régua volta)', reescrita.isError && reescrita.texto.includes('decidiSozinha[0] fala de estrutura'), reescrita.texto.slice(0, 300))
    const certa = await lab.chamar('escrever_spec', { ...lidoMd.spec.entrada, decidiSozinha: [lidoMd.spec.entrada.decidiSozinha[1]] })
    ok('a PO regrava uma SPEC que passa: a marca deixa de valer (hash novo) e o aprovar_spec volta a cobrir a experiência', !certa.isError)
    const aprovar = await lab.chamar('aprovar_spec', { ...agentes.chamadasDaPassagem(lidoMd.spec, { multiRepo: false }).aprovar, decisoes: ['A escolha vale só até fechar a lista.'] })
    ok('...e o cartão dela NÃO leva a linha da SPEC pronta', !aprovar.isError && !(lab.perguntas.at(-1)?.texto ?? '').includes('veio pronta do Jean') && lab.perguntas.at(-1)?.spec?.lido[0]?.startsWith('O documento que o Jean mandou'), JSON.stringify(lab.perguntas.at(-1)?.spec?.lido))
  } finally {
    lab.limpar()
  }
  const comUso = laboratorio()
  try {
    // O mesmo documento pelo caminho da PO (sem a marca): o aprovar_spec cobra a experiência olhada. Num laboratório sem ficha do navegador nem API
    // conhecida o que ele faz é AVISAR (com ficha, recusa antes do cartão); na passagem o aviso não existe, porque quem afirmou do produto foi o Jean.
    await comUso.chamar('iniciar_atividade', { titulo: 'Esconder tarefas concluídas por padrão', objetivo: lidoMd.spec.entrada.objetivo, tipo: 'desenvolvimento', porte: 'medio' })
    await comUso.chamar('escrever_spec', { ...lidoMd.spec.entrada, decidiSozinha: [lidoMd.spec.entrada.decidiSozinha[1]] })
    const argsAprovar = agentes.chamadasDaPassagem(lidoMd.spec, { multiRepo: false }).aprovar
    const r = await comUso.chamar('aprovar_spec', { ...argsAprovar, decisoes: ['A escolha vale só até fechar a lista.'] })
    ok('pelo caminho da PO (sem a marca), o aprovar_spec cobra a experiência olhada nos critérios de tela', !r.isError && r.texto.includes('você não olhou a experiência'), r.texto.slice(-500))
    const passagem = laboratorio()
    try {
      await passagem.passar(SPEC_MD)
      ok('na passagem esse aviso não existe: a SPEC é do Jean', !passagem.retornos.aprovar_spec.includes('não olhou a experiência') && passagem.retornos.aprovar_spec.startsWith('O Jean aprovou a SPEC'), passagem.retornos.aprovar_spec.slice(-400))
    } finally {
      passagem.limpar()
    }
  } finally {
    comUso.limpar()
  }
  const mexida = laboratorio()
  try {
    // A passagem grava; depois alguém edita o SPEC.md à mão: a marca deixa de valer só se o hash mudar na proposta — a edição manual já é avisada pelo gate.
    const r = await mexida.passar(SPEC_MD, { chamar: async (nome, args) => (nome === 'aprovar_spec' ? { texto: 'O Jean NÃO aprovou a SPEC. O que ele respondeu (já gravado no SPEC.md, seção "Devolução do Jean"):\n\nTroque o botão por um link.', isError: false } : mexida.chamar(nome, args)) })
    ok('devolvida pelo Jean: destino "po", com a devolução dele e a atividade já aberta com a SPEC gravada', r.destino === 'po' && r.bloco.includes('Troque o botão por um link') && r.bloco.includes('JÁ está aberta') && r.bloco.includes('JÁ foi gravada'), r.bloco)
    ok('...e o evento é "devolvida" (a passagem funcionou; a PO só reage à devolução)', mexida.eventosDePassagem.map((e) => e.resultado).join() === 'gravada,devolvida', mexida.eventosDePassagem.map((e) => e.resultado).join())
    ok('...a SPEC da passagem segue válida (marca com hash) até a PO a regravar', agentes.lerSpecPronta !== undefined && JSON.parse(mexida.ler('passagem-da-spec.json')).aguardando === false)
  } finally {
    mexida.limpar()
  }
  const recusa = laboratorio()
  try {
    const r = await recusa.passar(SPEC_MD, { chamar: async (nome, args) => (nome === 'escrever_spec' ? { texto: 'SPEC NÃO gravada (nada mudou): 1 problema(s) de uma vez, corrija todos e chame escrever_spec de novo.\n- objetivo: x', isError: true } : recusa.chamar(nome, args)) })
    ok('escrever_spec recusa depois de abrir: destino "po", "já aberta, SPEC não gravada", e a marca é desfeita', r.destino === 'po' && r.bloco.includes('JÁ está aberta') && r.bloco.includes('ainda NÃO foi gravada') && JSON.parse(recusa.ler('passagem-da-spec.json')).aguardando === false && recusa.eventosDePassagem[0].motivo === 'escrever_spec', r.bloco)
  } finally {
    recusa.limpar()
  }
  const encerrada = laboratorio()
  try {
    let fim = false
    const r = await encerrada.passar(SPEC_MD, { rodadaEncerrada: () => fim, chamar: async (nome, args) => { const x = await encerrada.chamar(nome, args); if (nome === 'aprovar_spec') fim = true; return x } })
    ok('rodada de teste que para no cartão da SPEC: destino "rodada-encerrada", sem perna seguinte', r.destino === 'rodada-encerrada', JSON.stringify(r))
  } finally {
    encerrada.limpar()
  }
}

// ---------------------------------------------------------------------------------------------------------------- contrato
console.log('\nContrato (vários repositórios): a procura de consumidores continua sendo da Arquiteta')
{
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-passagem-repos-'))
  const repos = ['Api', 'Web'].map((nome) => {
    const pasta = join(base, nome)
    mkdirSync(pasta, { recursive: true })
    return { nome, pasta }
  })
  rmSync(base, { recursive: true, force: true })
  const lab = laboratorio({ repositorios: repos.map((r) => ({ nome: r.nome, pasta: join(tmpdir(), `mikoshi-passagem-${r.nome}`) })) })
  try {
    for (const r of lab.projeto.repositorios) mkdirSync(r.pasta, { recursive: true })
    const ch = agentes.chamadasDaPassagem(lidoMd.spec, { multiRepo: true })
    ok('sem "Contrato" no documento: muda false, a confirmar pela Arquiteta (a procura dela é obrigatória)', ch.aprovar.contrato.muda === false && ch.aprovar.contrato.confirmar_pela_arquiteta === true && ch.aprovar.contrato.o_que.includes('não declara contrato'))
    const comContrato = agentes.lerSpecPronta(semComandos(SPEC_MD).replace('## Ambiente', '## Contrato\nmuda: sim\no que: o campo "concluida" passa a vir na lista da Api\n\n## Ambiente'))
    ok('com a seção "Contrato" do documento, vale o que o Jean disse', comContrato.ok && agentes.chamadasDaPassagem(comContrato.spec, { multiRepo: true }).aprovar.contrato.muda === true)
    ok('projeto de um repositório só não leva contrato', !('contrato' in agentes.chamadasDaPassagem(lidoMd.spec, { multiRepo: false }).aprovar))
    const r = await lab.passar(SPEC_MD)
    const card = lab.perguntas[0]
    ok('o cartão do projeto multi-repo leva a declaração pendente da Arquiteta', r.destino === 'bola' && card?.spec?.contrato?.pendenteDeConsumidores === true && card.spec.contrato.confirmarPelaArquiteta === true, JSON.stringify(card?.spec?.contrato) + JSON.stringify(r))
  } finally {
    lab.limpar()
    for (const r of lab.projeto.repositorios ?? []) rmSync(r.pasta, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------------------------------------------- main() de ponta a ponta
console.log('\nA ponte de ponta a ponta (main() com as ferramentas de verdade e um queryFn dublê): a perna da PO não chega a abrir sessão')
{
  const metodologia = await import(url('ponte/metodologia.bundle.mjs'))
  const vivo = join(homeDaPonte, 'vivo')
  mkdirSync(vivo, { recursive: true })
  const contratos = metodologia.carregarContratos(vivo, resolve('ponte'))
  const sessoes = join(homeDaPonte, 'mikoshi-ponte', 'sessoes')
  const pastaProjeto = join(homeDaPonte, 'projeto-main')
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  writeFileSync(join(homeDaPonte, 'mikoshi-ponte', 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  const projeto = { apelido: 'teste-passagem', pasta: pastaProjeto }
  let instancias = 100
  const rodarMain = async ({ pedido, aprovar = true, texto = 'Aprovado pela tela.', ligar = true }) => {
    if (ligar) process.env.MIKOSHI_SPEC_DE_PASSAGEM = '1'
    else delete process.env.MIKOSHI_SPEC_DE_PASSAGEM
    for (const d of ['atividades', 'backlog']) rmSync(join(homeDaPonte, d), { recursive: true, force: true })
    for (const f of ['jsonl', 'pergunta.json', 'resposta.json']) rmSync(join(sessoes, `arq-teste.${f}`), { force: true })
    const ponte = await import(`${url('ponte/ponte-arquiteta.mjs')}?i=${instancias++}`)
    const { criarFerramentasArquiteta, estimarCustoUsd } = await import(url('ponte/arquiteta.bundle.mjs'))
    const chamadasAoModelo = []
    const queryFn = ({ prompt, options }) => {
      const n = chamadasAoModelo.push({ prompt, options })
      return {
        async *[Symbol.asyncIterator]() {
          yield { type: 'system', subtype: 'init', session_id: `s-${n}`, model: options.model ?? 'm' }
          yield { type: 'result', subtype: 'success', result: '', total_cost_usd: 0.01, session_id: `s-${n}` }
        },
        interrupt: async () => {}
      }
    }
    const saida = []
    const original = process.stdout.write.bind(process.stdout)
    process.stdout.write = (l) => (saida.push(String(l)), true)
    // O Jean responde o cartão assim que ele aparece (a web grava o `.resposta.json`; aqui é o teste).
    const arquivoPergunta = join(sessoes, 'arq-teste.pergunta.json')
    let cartao = null
    const parar = { fim: false }
    const responder = (async () => {
      while (!parar.fim && !cartao) {
        if (existsSync(arquivoPergunta)) {
          try {
            cartao = JSON.parse(readFileSync(arquivoPergunta, 'utf8'))
          } catch {
            cartao = null
          }
          if (cartao) writeFileSync(join(sessoes, 'arq-teste.resposta.json'), JSON.stringify({ id: cartao.id, texto: aprovar ? texto : 'Troque o botão por um link.', aprovado: aprovar }))
        }
        if (!cartao) await new Promise((r) => setTimeout(r, 25))
      }
    })()
    try {
      await ponte.main({
        pedido,
        mensagemJean: pedido,
        projeto,
        home: homeDaPonte,
        queryFn,
        ferramentas: { criar: criarFerramentasArquiteta, estimarCustoUsd, blocoContextoDoProjeto: () => '' },
        contratos,
        lerFicha: null,
        historiador: null,
        juiz: null,
        documentador: null,
        sair: () => {}
      })
    } finally {
      parar.fim = true
      await responder
      process.stdout.write = original
    }
    const eventos = saida
      .join('')
      .split('\n')
      .filter((l) => l.trim().startsWith('{'))
      .map((l) => JSON.parse(l))
    return { chamadasAoModelo, eventos, cartao }
  }
  const papeis = (r) => r.eventos.filter((e) => e.event === 'agente').map((e) => `${e.papel}${e.momento ? `/${e.momento}` : ''}:${e.motivo}`).join()

  // 1. A SPEC pronta, aprovada no cartão: nenhuma sessão de PO; a primeira chamada ao modelo já é a Arquiteta do plano.
  {
    const r = await rodarMain({ pedido: SPEC_DA_TELA })
    ok('o cartão da SPEC chegou ao Jean (gate-spec) sem nenhuma chamada ao modelo antes', r.cartao?.tipo === 'gate-spec' && r.cartao.spec?.lido[0]?.includes('veio pronta do Jean'), JSON.stringify(r.cartao)?.slice(0, 300))
    ok('a ÚNICA chamada ao modelo é a da Arquiteta do plano (a PO não abriu sessão)', r.chamadasAoModelo.length === 1 && r.chamadasAoModelo[0].options.systemPrompt.includes('Você é a arquiteta'), `${r.chamadasAoModelo.length} chamadas; ${r.chamadasAoModelo[0]?.options.systemPrompt.slice(0, 120)}`)
    ok('as pernas: a da PO abriu (sem query) e a bola passou à Arquiteta do plano', papeis(r) === 'po:inicio,arquiteta/plano:troca', papeis(r))
    ok('nenhum evento "sessao" nem "uso" da PO: custo de modelo da PO = 0', !r.eventos.some((e) => (e.event === 'sessao' || e.event === 'uso') && (e.papel === 'po' || e.ator === 'po')))
    const tools = r.eventos.filter((e) => e.event === 'ferramenta-inicio').map((e) => `${e.nome.replace('mcp__arquiteta__', '')}:${/sem modelo/.test(e.modelo) ? 'plataforma' : 'modelo'}`)
    ok('os eventos da tela: as três ferramentas da PO, marcadas como da plataforma', tools.join() === 'iniciar_atividade:plataforma,escrever_spec:plataforma,aprovar_spec:plataforma', tools.join())
    ok('o evento da medição: spec-de-passagem gravada → aprovada', r.eventos.filter((e) => e.event === 'spec-de-passagem').map((e) => e.resultado).join() === 'gravada,aprovada')
    ok('a atividade ficou em "plano", conduzida por agentes (não lida como legada)', (() => { const pasta = readdirSync(join(homeDaPonte, 'atividades')).map((n) => join(homeDaPonte, 'atividades', n))[0]; const a = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8')); return a.estado === 'plano' && a.comPo === true && !!a.agente })())
  }
  // 2. A SPEC acima de um teto: a PO abre com a lista dos problemas.
  {
    const longo = SPEC_MD.replace('- a lista de tarefas esconde as concluídas ao abrir', `- ${'a lista de tarefas esconde as concluídas ao abrir, com todo o cuidado do mundo. '.repeat(8)}`)
    const r = await rodarMain({ pedido: longo })
    ok('SPEC acima do teto: a primeira chamada é a da PO, e o prompt dela traz a lista dos problemas', r.chamadasAoModelo.length === 1 && r.chamadasAoModelo[0].options.systemPrompt.includes('Você é a PO') && r.chamadasAoModelo[0].prompt.includes('dentro[0]') && r.chamadasAoModelo[0].prompt.includes('O Jean abriu esta atividade com /exec-spec'), r.chamadasAoModelo[0]?.prompt.slice(-900))
    ok('nenhum cartão, e o evento diz que caiu na PO por validação', !r.cartao && r.eventos.find((e) => e.event === 'spec-de-passagem')?.resultado === 'caiu-na-po' && papeis(r) === 'po:inicio', papeis(r))
  }
  // 3. Pedido comum: como hoje.
  {
    const r = await rodarMain({ pedido: 'quero uma lista de itens' })
    ok('pedido comum: a PO abre sem bloco algum e não há evento de passagem', r.chamadasAoModelo.length === 1 && !r.chamadasAoModelo[0].prompt.includes('/exec-spec') && !r.eventos.some((e) => e.event === 'spec-de-passagem'))
  }
  // 4. DESLIGADA (o padrão): o pedido /exec-spec real segue à PO com o MESMO prompt de abertura de antes, e a plataforma não chama ferramenta.
  {
    const r = await rodarMain({ pedido: SPEC_DA_TELA, ligar: false })
    const controle = await rodarMain({ pedido: SPEC_DA_TELA.replace('/exec-spec', '/exec-plan'), ligar: false }) // o caminho de sempre: nada reconhece este comando
    const p = r.chamadasAoModelo[0]
    ok('padrão desligado: a PO abre sem cartão, sem a atividade aberta pela plataforma e sem nenhuma ferramenta chamada por ela', r.chamadasAoModelo.length === 1 && p.options.systemPrompt.includes('Você é a PO') && !r.cartao && !r.eventos.some((e) => e.event === 'ferramenta-inicio') && !existsSync(join(homeDaPonte, 'atividades')) && papeis(r) === 'po:inicio', papeis(r))
    ok('o prompt de abertura da PO é IDÊNTICO ao do caminho de sempre (mesmo texto, nenhum bloco de problemas)', p.prompt === controle.chamadasAoModelo[0].prompt.replaceAll('/exec-plan', '/exec-spec') && !p.prompt.includes('O Jean abriu esta atividade com /exec-spec') && p.prompt.includes('Esconder tarefas concluídas por padrão'), p.prompt.slice(-400))
    ok('...e o system prompt também, e nenhum evento spec-de-passagem', p.options.systemPrompt === controle.chamadasAoModelo[0].options.systemPrompt && !r.eventos.some((e) => e.event === 'spec-de-passagem'))
  }
  // 5. O Jean devolve a SPEC no cartão: a PO abre com a devolução dele e a atividade já aberta.
  {
    const r = await rodarMain({ pedido: SPEC_DA_TELA, aprovar: false })
    const p = r.chamadasAoModelo[0]
    ok('devolvida: a PO abre depois do cartão, com a devolução do Jean no prompt e a SPEC já gravada', r.cartao?.tipo === 'gate-spec' && r.chamadasAoModelo.length === 1 && p.options.systemPrompt.includes('Você é a PO') && p.prompt.includes('Troque o botão por um link') && p.prompt.includes('JÁ foi gravada'), p?.prompt.slice(-700))
    ok('o evento: gravada → devolvida (e não "caiu na PO")', r.eventos.filter((e) => e.event === 'spec-de-passagem').map((e) => e.resultado).join() === 'gravada,devolvida')
  }
  // 6. Perfil sem PO com a SPEC gravada pela plataforma: a Arquiteta abre sabendo (e só nesse caso).
  {
    const sem = SPEC_MD.replace('tipo: desenvolvimento', 'tipo: documentacao')
    const r = await rodarMain({ pedido: sem })
    const p = r.chamadasAoModelo[0]
    ok('sem PO, SPEC gravada: o prompt da Arquiteta traz o bloco "já está gravada" e nenhuma sessão de PO abriu', r.chamadasAoModelo.length === 1 && p?.prompt.includes('a SPEC dele já está gravada como ele escreveu (SPEC.md). Não regrave nem reescreva a SPEC') && p.options.systemPrompt.includes('Você é a arquiteta'), `${r.chamadasAoModelo.length}: ${p?.prompt.slice(-400)}`)
    ok('...e o evento diz specGravada true', r.eventos.some((e) => e.event === 'spec-de-passagem' && e.resultado === 'aberta-sem-po' && e.specGravada === true))
    const r2 = await rodarMain({ pedido: sem.replace(/## Experiência[\s\S]*?(?=## Perguntas)/, '') })
    ok('sem PO, documento com problema da SPEC: o prompt da Arquiteta NÃO traz o bloco', r2.chamadasAoModelo.length === 1 && !r2.chamadasAoModelo[0].prompt.includes('já está gravada como ele escreveu'))
  }
}

// ---------------------------------------------------------------------------------------------------------------- a referência
console.log('\nA referência de teste: docs/referencias/rein-exec-spec-de-passagem/')
{
  const pasta = join(process.cwd(), 'docs', 'referencias', 'rein-exec-spec-de-passagem')
  const pedido = readFileSync(join(pasta, 'pedido.md'), 'utf8')
  const inicio = JSON.parse(readFileSync(join(pasta, 'inicio.json'), 'utf8'))
  const exec = agentes.pedidoDeExecSpec(pedido)
  ok('pedido.md é um /exec-spec rein com documento', exec?.apelidoDito === 'rein' && exec.documento.length > 500)
  const lido = agentes.lerSpecPronta(exec.documento)
  ok('o documento passa na leitura e nas validações (vai direto ao cartão)', lido.ok, JSON.stringify(lido.problemas))
  ok('4 critérios, todos de código (só documentação, sem Experiência), desenvolvimento médio', lido.ok && lido.spec.entrada.criterios.length === 4 && lido.spec.entrada.criterios.every((c) => c.provaPor === 'codigo') && lido.spec.tipo === 'desenvolvimento' && lido.spec.porte === 'medio')
  ok('inicio.json com os 4 shas da referência de observação do cliente (cópia)', Object.values(inicio.repositorios).length === 4 && Object.values(inicio.repositorios).every((s) => /^[0-9a-f]{40}$/.test(s)) && inicio.data === JSON.parse(readFileSync(join(process.cwd(), 'docs', 'referencias', 'rein-teste-observacao-do-cliente', 'inicio.json'), 'utf8')).data)
  ok('README.md existe e diz como rodar', existsSync(join(pasta, 'README.md')) && readFileSync(join(pasta, 'README.md'), 'utf8').includes('--ate spec'))
}

rmSync(homeDaPonte, { recursive: true, force: true })
console.log(falhas === 0 ? '\nTudo certo.\n' : `\n${falhas} falha(s).\n`)
process.exit(falhas === 0 ? 0 : 1)
