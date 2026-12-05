#!/usr/bin/env node
/**
 * TESTE SECO do ok do Jean na SPEC (`gate-spec`, docs/PLANO-GATE-SPEC.md).
 *
 * Seco: nenhuma sessão de modelo, nenhum dólar. Chama as ferramentas DE
 * VERDADE do `ponte/arquiteta.bundle.mjs` num HOME temporário, com o
 * `perguntar` trocado por uma fila de respostas — então **rode
 * `npm run build:ponte` antes**, senão mede o bundle velho.
 *
 * O que ele prova:
 *  1. Atividade nova: `definir_fases` recusa sem o ok da SPEC; `aprovar_spec`
 *     recusa SPEC sem critérios numerados e listas vazias, sem acordar o Jean.
 *  2. Devolvida: o comentário dele vai literal para o `SPEC.md`, o ok não
 *     existe e `definir_fases` continua recusado. A pergunta é `gate-spec`, com
 *     objetivo e critérios do disco.
 *  3. Aprovada: `definir_fases` passa; pedir de novo é recusado.
 *  4. D5: mudar o texto da SPEC depois do ok não reabre o gate, e o gate do
 *     plano mostra o que mudou; mudar os critérios reabre.
 *  5. D1(b): SPEC trivial (até 3 critérios) vai junto no gate do plano;
 *     4 critérios recusam; `decisoes_da_spec` diferente de "nada" recusa;
 *     aprovado marca as duas; devolvido registra no `SPEC.md`.
 *  6. `/exec-spec` não pede o ok; atividade de antes do gate também não;
 *     `assumir_atividade` pede.
 *
 * Rode com `node scripts/testar-gate-spec.mjs`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// 05/12: no ok único (SPEC junto do plano) o escopo da SPEC é campo obrigatório do aprovar_plano; fora do ok único os campos são ignorados.
const ESCOPO_DA_SPEC = { dentro_da_spec: ['o que a atividade de teste entrega'], fora_da_spec: [] }

let falhas = 0
function ok(nome, condicao, detalhe = '') {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 600).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const BUNDLE = join(process.cwd(), 'ponte', 'arquiteta.bundle.mjs')
if (!existsSync(BUNDLE)) {
  console.error(`não achei ${BUNDLE} — rode \`npm run build:ponte\` antes`)
  process.exit(1)
}
const { criarFerramentasArquiteta } = await import(pathToFileURL(BUNDLE).href)

const PLANO = {
  escopo_de_teste: 'os testes da área que muda, mais a arquitetura', teste_final: 'teste seco: nada a rodar de ponta a ponta',
  criterios_aceite: 'teste seco: nenhum resultado a cobrar'
}
const fase = (atende) => ({ nome: 'readme', instrucao: 'teste seco: nada a fazer aqui', teste: 'nada a testar, é teste seco', depende: [], atende })
const SPEC_OK = {
  dentro: ['a página de configurações mostra a versão do web e da api'],
  fora: ['nada'],
  decisoes: ['escolhi a rota autenticada em vez da pública, porque o resto da tela já exige login'],
  discovery_lido: ['.IA/ do projeto', 'web/src/configuracoes/'],
  discovery_nao_verificado: ['se a api expõe a versão em produção']
}
const specCom = (n) =>
  `## Objetivo\n\nmostrar as versões\n\n### Como saber que ficou certo\n\n${Array.from({ length: n }, (_, i) => `- C${i + 1}: quando abro a tela, vejo a coisa ${i + 1}`).join('\n')}\n`

/** HOME temporário, projeto com `.IA`, e um `perguntar` que responde em fila (e anota cada pergunta). */
function laboratorio({ respostas = [], modo, comPapelDaPO = false } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'mikoshi-gate-spec-'))
  mkdirSync(join(base, '.IA'), { recursive: true })
  writeFileSync(join(base, 'ponte-trabalho.mjs'), 'process.exit(0)\n', 'utf8')
  const perguntas = []
  const fila = [...respostas]
  const servidor = criarFerramentasArquiteta({
    home: base,
    base,
    projeto: { apelido: 'teste-gate-spec', pasta: base, host: 'local' },
    contratoExecutor: '',
    contratoRevisor: '',
    emitir: () => {},
    perguntar: async (p) => {
      perguntas.push(p)
      return fila.shift() ?? { texto: 'pode ir', aprovado: true }
    },
    avisar: () => {},
    // 15/11: a perna da PO (o aviso da experiência e o de critério técnico só existem para ela)
    ...(comPapelDaPO ? { papelAtual: () => ({ papel: 'po' }) } : {}),
    ...(modo ? { modo, documento: null } : {})
  })
  // G.29: com PO (desenvolvimento médio), `aprovar_spec` exige `criterios_prova` — o assunto deste teste é o gate, não o provaPor
  // (provado em `testar-agentes-ferramentas.mjs`), então a chamada sem o campo ganha "codigo" para cada critério que a atividade tem.
  const chamar = async (nome, args = {}) => {
    if (nome === 'aprovar_spec' && args.criterios_prova === undefined) {
      const dir = ativa()
      const a = dir ? JSON.parse(readFileSync(join(dir, 'atividade.json'), 'utf8')) : null
      args = { ...args, criterios_prova: (a?.criterios ?? []).map((c) => ({ id: c.id, provaPor: 'codigo' })) }
    }
    return (await servidor.instance._registeredTools[nome].handler(args, {})).content[0].text
  }
  const pastas = () => readdirSync(join(base, 'atividades')).map((s) => join(base, 'atividades', s))
  const ativa = () => pastas().find((p) => !['concluida', 'cancelada', 'registrada'].includes(JSON.parse(readFileSync(join(p, 'atividade.json'), 'utf8')).estado))
  const estado = () => JSON.parse(readFileSync(join(ativa(), 'atividade.json'), 'utf8'))
  const spec = () => readFileSync(join(ativa(), 'SPEC.md'), 'utf8')
  const descricao = (nome) => servidor.instance._registeredTools[nome].description
  return { base, chamar, descricao, perguntas, estado, spec, ativa, limpar: () => rmSync(base, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------------- 1 e 2
console.log('\n1) Atividade nova: sem o ok da SPEC não há plano; recusas antes de acordar o Jean')
{
  const lab = laboratorio({ respostas: [{ texto: 'a rota tem de ser pública: é para o suporte ver sem login', aprovado: false }] })
  try {
    const aberta = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api nas configurações' })
    ok('iniciar_atividade avisa do gate', aberta.includes('aprovar_spec'), aberta)
    ok('a atividade nasce exigindo o ok', lab.estado().exigeOkSpec === true, JSON.stringify(lab.estado()))
    const semOk = await lab.chamar('definir_fases', { fases: [fase()], ...PLANO })
    ok('definir_fases recusa sem o ok', semOk.includes('aprovar_spec') && lab.estado().estado === 'spec', semOk)
    const semCriterio = await lab.chamar('aprovar_spec', SPEC_OK)
    ok('aprovar_spec recusa SPEC sem critérios', /critérios numerados/.test(semCriterio) && lab.perguntas.length === 0, semCriterio)
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(4) })
    const vazio = await lab.chamar('aprovar_spec', { ...SPEC_OK, discovery_nao_verificado: [] })
    ok('lista vazia recusa', vazio.includes('discovery_nao_verificado') && lab.perguntas.length === 0, vazio)
    const dentroNada = await lab.chamar('aprovar_spec', { ...SPEC_OK, dentro: ['nada'] })
    ok('"dentro" = nada recusa', dentroNada.includes('"dentro"') && lab.perguntas.length === 0, dentroNada)
    const muitoLido = await lab.chamar('aprovar_spec', { ...SPEC_OK, discovery_lido: Array.from({ length: 11 }, (_, i) => `arquivo ${i}`) })
    ok('mais de 10 itens lidos recusa', muitoLido.includes('agrupe') && lab.perguntas.length === 0, muitoLido)
    const trivialDemais = await lab.chamar('definir_fases', { fases: [fase(['C1', 'C2', 'C3', 'C4'])], ...PLANO, spec_trivial: true })
    ok('spec_trivial com 4 critérios recusa', trivialDemais.includes('spec_trivial recusado'), trivialDemais)

    console.log('\n2) Devolvida: o comentário vai literal para o SPEC.md e o plano continua travado')
    const devolvida = await lab.chamar('aprovar_spec', SPEC_OK)
    const p = lab.perguntas[0]
    ok('a pergunta é gate-spec', p?.tipo === 'gate-spec', JSON.stringify(p))
    // Bloco 5 (2026-10-26): o objetivo vem da seção "Objetivo" do SPEC.md (a última), não do que o iniciar_atividade gravou no estado.
    ok('objetivo (da seção do SPEC.md, sem os critérios) e critérios vêm do disco', p?.spec?.objetivo === 'mostrar as versões' && p.spec.criterios.map((c) => c.id).join() === 'C1,C2,C3,C4', JSON.stringify(p?.spec))
    ok('"nada" some das listas; decisões ficam', p?.spec?.fora.length === 0 && p.spec.decisoes.length === 1 && p.spec.naoVerificado.length === 1, JSON.stringify(p?.spec))
    ok('o texto em prosa tem as decisões', p?.texto.includes('O que eu decidi por conta própria') && p.texto.includes('rota autenticada'), p?.texto)
    ok('a ferramenta manda voltar ao discovery', devolvida.includes('NÃO aprovou a SPEC') && devolvida.includes('aprovar_spec'), devolvida)
    ok('o SPEC.md tem a devolução literal', lab.spec().includes('## Devolução do Jean') && lab.spec().includes('a rota tem de ser pública'), lab.spec())
    ok('sem ok gravado', !lab.estado().specAprovadaEm, JSON.stringify(lab.estado()))
    const aindaNao = await lab.chamar('definir_fases', { fases: [fase(['C1'])], ...PLANO })
    ok('definir_fases continua recusado', aindaNao.includes('aprovar_spec'), aindaNao)

    console.log('\n3) Aprovada: o plano passa; pedir de novo é recusado')
    // Caso real do bloco 5: depois da devolução a SPEC revisada tem objetivo NOVO, e o cartão mostrava o velho do estado.
    // (Sem esta seção nova o cartão repetiria 'mostrar as versões', e este caso falharia.)
    await lab.chamar('registrar_atividade', { secao: 'SPEC revisada', texto: '## Objetivo\n\nmostrar as versões numa rota pública, sem login\n' })
    const aprovada = await lab.chamar('aprovar_spec', { ...SPEC_OK, decisoes: ['escolhi a rota pública, como o Jean pediu'] })
    ok('o cartão seguinte traz o objetivo REVISADO do SPEC.md, não o velho', lab.perguntas.at(-1)?.spec?.objetivo === 'mostrar as versões numa rota pública, sem login', JSON.stringify(lab.perguntas.at(-1)?.spec?.objetivo))
    ok('aprovar_spec volta aprovada', aprovada.includes('O Jean aprovou a SPEC'), aprovada)
    ok('specAprovadaEm gravado', !!lab.estado().specAprovadaEm, JSON.stringify(lab.estado()))
    ok('o SPEC.md registra o ok', lab.spec().includes('## SPEC aprovada pelo Jean'), lab.spec())
    // 06/11 (atividade teste, item 5): o comentário do ok fica escrito na SPEC, na seção das decisões dele.
    ok('o comentário do ok fica escrito na SPEC', lab.spec().includes('### Decisões do Jean no ok') && lab.spec().includes('Comentário: pode ir'), lab.spec().slice(-400))
    const deNovo = await lab.chamar('aprovar_spec', SPEC_OK)
    ok('pedir de novo é recusado', deNovo.includes('já foi aprovada'), deNovo)
    const plano = await lab.chamar('definir_fases', { fases: [fase(['C1', 'C2', 'C3', 'C4'])], ...PLANO })
    ok('definir_fases passa', lab.estado().estado === 'aguardando-ok', plano)

    console.log('\n4) D5: mudar o texto não reabre; o gate do plano mostra o que mudou')
    const ajuste = await lab.chamar('registrar_atividade', { secao: 'SPEC — ajuste depois do plano', texto: 'a tela mostra também o commit curto' })
    ok('mudar o texto não derruba o ok', !!lab.estado().specAprovadaEm && !ajuste.includes('o ok caiu'), ajuste)
    const aprovouPlano = await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada' })
    const gatePlano = lab.perguntas.at(-1)
    ok('o gate do plano mostra a SPEC mudada', gatePlano?.tipo === 'gate-plano' && gatePlano.texto.includes('A SPEC mudou depois do seu ok') && gatePlano.texto.includes('commit curto'), gatePlano?.texto)
    ok('sem SPEC fundida no gate comum', gatePlano?.spec === undefined, JSON.stringify(gatePlano?.spec))
    ok('plano aprovado', lab.estado().estado === 'executando', aprovouPlano)
    // 06/11 (terceira atividade teste): o ok do plano trocou o texto do C4 e a SPEC ficou com o velho; o comentário vai à SPEC também.
    ok('o comentário do ok do plano fica escrito na SPEC', lab.spec().includes('### Decisões do Jean no ok do plano'), lab.spec().slice(-400))
  } finally {
    lab.limpar()
  }
}

console.log('\n3b) Bloco 5: SPEC sem seção "Objetivo" legível — vale o objetivo do estado da atividade')
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Sem seção', objetivo: 'objetivo do estado da atividade' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: '### Como saber que ficou certo\n\n- C1: a tela mostra a versão\n' })
    // Apaga a seção Objetivo do arquivo: o que sobra é só o estado.
    const arq = join(lab.ativa(), 'SPEC.md')
    writeFileSync(arq, readFileSync(arq, 'utf8').replace('## Objetivo', '## Contexto'), 'utf8')
    await lab.chamar('aprovar_spec', SPEC_OK)
    ok('cartão usa o objetivo do estado como reserva', lab.perguntas.at(-1)?.spec?.objetivo === 'objetivo do estado da atividade', JSON.stringify(lab.perguntas.at(-1)?.spec?.objetivo))
  } finally {
    lab.limpar()
  }
}

// 14/11 (ponto 3 da avaliação da semana, mudança 4): critério revisto depois do ok não derruba mais o ok — o cartão do plano mostra a
// diferença e o ok do plano vale para ela. Antes o ok caía e o aprovar_plano recusava (D5).
console.log('\n4b) critério revisto depois do ok vai ao cartão do plano, e o ok do plano o aprova')
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Critério muda', objetivo: 'provar que critério novo vai ao cartão do plano' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(4) })
    await lab.chamar('aprovar_spec', SPEC_OK)
    await lab.chamar('definir_fases', { fases: [fase(['C1', 'C2', 'C3', 'C4'])], ...PLANO })
    const mudou = await lab.chamar('registrar_atividade', { secao: 'SPEC revisada', texto: specCom(5) })
    ok('o ok fica e a ferramenta diz que o cartão do plano mostra a revisão', mudou.includes('cartão do plano') && !!lab.estado().specAprovadaEm && !!lab.estado().criteriosRevistosEm, mudou)
    const n = lab.perguntas.length
    await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada' })
    const cartao = lab.perguntas.at(-1)
    ok('o cartão do plano sai, com o critério novo à vista', lab.perguntas.length === n + 1 && cartao?.tipo === 'gate-plano' && cartao.texto.includes('Critérios revistos depois do seu ok da SPEC') && cartao.texto.includes('C5 (novo)'), cartao?.texto?.slice(-600))
    ok('o ok do plano aprova os critérios revistos', lab.estado().estado === 'executando' && !lab.estado().criteriosRevistosEm && lab.estado().criteriosAprovados?.length === 5, JSON.stringify(lab.estado()))
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------- 5
console.log('\n5) D1(b): SPEC trivial vai junto no gate do plano')
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Trivial', objetivo: 'trocar um texto do rodapé' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })
    const gravado = await lab.chamar('definir_fases', { fases: [fase(['C1', 'C2'])], ...PLANO, spec_trivial: true })
    ok('definir_fases com spec_trivial passa', lab.estado().estado === 'aguardando-ok' && lab.estado().specFundida === true, gravado)
    const semNada = await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada', decisoes_da_spec: 'escolhi o rodapé novo' })
    ok('decisoes_da_spec diferente de "nada" recusa sem perguntar', semNada.includes('aprovar_spec') && lab.perguntas.length === 0, semNada)
    const emLista = await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada', decisoes_da_spec: ['escolhi o rodapé novo'], ...ESCOPO_DA_SPEC })
    ok('SPEC trivial: decisão em lista também recusa, mostrando o que veio', emLista.includes('aprovar_spec') && emLista.includes('escolhi o rodapé novo') && lab.perguntas.length === 0, emLista)
    const semDizer = await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada', ...ESCOPO_DA_SPEC })
    ok('SPEC trivial: o "nada" tem de ser dito; campo ausente recusa', semDizer.includes('precisa ser "nada" (veio vazio)') && lab.perguntas.length === 0, semDizer)
    const aprovado = await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada', decisoes_da_spec: 'nada', ...ESCOPO_DA_SPEC })
    const p = lab.perguntas.at(-1)
    ok('o gate do plano leva a SPEC', p?.tipo === 'gate-plano' && p.texto.includes('A SPEC vai junto') && p.spec?.criterios.length === 2, JSON.stringify(p))
    // Bloco 5: o objetivo do cartão da SPEC fundida também sai do SPEC.md (aqui: a seção 'Objetivo' da specCom), não do estado.
    ok('SPEC fundida: o objetivo do cartão sai da seção do SPEC.md', p?.spec?.objetivo === 'mostrar as versões' && p.texto.includes('**Objetivo:** mostrar as versões\n'), JSON.stringify(p?.spec?.objetivo))
    ok(
      'SPEC fundida com "fora" vazio: o cartão diz "nada" no texto e a lista estruturada fica vazia',
      p?.texto.includes('**Fora do escopo:**\n- nada\n') && p.spec?.dentro.length === 1 && p.spec?.fora.length === 0,
      JSON.stringify(p?.spec)
    )
    ok('aprovar marca as duas', lab.estado().estado === 'executando' && !!lab.estado().specAprovadaEm, aprovado)
    ok('o SPEC.md diz que foi junto', lab.spec().includes('SPEC aprovada pelo Jean (junto com o plano)'), lab.spec())
  } finally {
    lab.limpar()
  }
}
{
  const lab = laboratorio({ respostas: [{ texto: 'o rodapé é outro, o do painel', aprovado: false }] })
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Trivial devolvida', objetivo: 'trocar um texto do rodapé' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(1) })
    await lab.chamar('definir_fases', { fases: [fase(['C1'])], ...PLANO, spec_trivial: true })
    // O "nada" em lista vale como o "nada" em texto.
    const devolvido = await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada', decisoes_da_spec: ['nada'], ...ESCOPO_DA_SPEC })
    ok('devolvido manda voltar à SPEC', devolvido.includes('a SPEC ia junto'), devolvido)
    ok('o SPEC.md tem a devolução', lab.spec().includes('Devolução do Jean (SPEC e plano)') && lab.spec().includes('o do painel'), lab.spec())
    ok('nada aprovado', lab.estado().estado === 'aguardando-ok' && !lab.estado().specAprovadaEm, JSON.stringify(lab.estado()))
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------- 6
console.log('\n6) Quem não pede o ok: /exec-spec e atividade de antes do gate; assumir_atividade pede')
{
  const lab = laboratorio({ modo: 'exec-spec' })
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'SPEC do Jean', objetivo: 'a SPEC veio pronta' })
    ok('/exec-spec nasce sem exigir o ok', lab.estado().exigeOkSpec === undefined && lab.estado().modo === 'exec-spec', JSON.stringify(lab.estado()))
    const recusa = await lab.chamar('aprovar_spec', SPEC_OK)
    ok('aprovar_spec explica que a SPEC é dele', recusa.includes('/exec-spec') && lab.perguntas.length === 0, recusa)
    const plano = await lab.chamar('definir_fases', { fases: [fase()], ...PLANO })
    ok('definir_fases passa sem gate', lab.estado().estado === 'aguardando-ok', plano)
  } finally {
    lab.limpar()
  }
}
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Antiga', objetivo: 'atividade criada antes do gate' })
    const arquivo = join(lab.ativa(), 'atividade.json')
    const a = JSON.parse(readFileSync(arquivo, 'utf8'))
    delete a.exigeOkSpec
    writeFileSync(arquivo, JSON.stringify(a, null, 2), 'utf8')
    const plano = await lab.chamar('definir_fases', { fases: [fase()], ...PLANO })
    ok('atividade de antes do gate não é bloqueada', lab.estado().estado === 'aguardando-ok', plano)
    await lab.chamar('aprovar_plano', { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada' })
    ok('e o plano é aprovado como sempre', lab.estado().estado === 'executando', JSON.stringify(lab.estado()))
  } finally {
    lab.limpar()
  }
}
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Origem', objetivo: 'a atividade que gera a registrada' })
    await lab.chamar('registrar_sub_atividade', { titulo: 'Filha registrada', objetivo: 'um achado de outro objetivo', motivo: 'serve a outro objetivo, apareceu no discovery', entrega_o_pedido: false })
    await lab.chamar('cancelar_atividade', { motivo: 'teste seco: abre espaço para assumir a registrada' })
    const slug = readdirSync(join(lab.base, 'atividades')).find((s) => s.includes('filha'))
    const assumida = await lab.chamar('assumir_atividade', { slug, tipo: 'desenvolvimento', porte: 'medio' })
    ok('assumir avisa do gate', assumida.includes('aprovar_spec'), assumida)
    ok('a assumida exige o ok', lab.estado().exigeOkSpec === true, JSON.stringify(lab.estado()))
    const plano = await lab.chamar('definir_fases', { fases: [fase()], ...PLANO })
    ok('definir_fases recusa na assumida', plano.includes('aprovar_spec'), plano)
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------- critérios revistos
// 2026-10-22, 0.4c da REIN: depois da devolução, a revisão reescreveu o C4 e criou o C6 numa seção com outro
// nome e em `- **C4** — texto`. O cartão do gate seguinte mostrou os critérios velhos.
console.log('\nCritérios revistos depois da devolução: o cartão do gate seguinte mostra os novos')
{
  const lab = laboratorio({ respostas: [{ texto: 'o C4 tem de listar por etapa, e falta o lado do Suporte', aprovado: false }] })
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Conferência', objetivo: 'conferir a homologação por tipo de OS' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(5) })
    await lab.chamar('aprovar_spec', { ...SPEC_OK, fraseParaOJean: 'A SPEC está pronta?' })
    await lab.chamar('registrar_atividade', {
      secao: 'SPEC — revisão depois da devolução',
      texto: '### Como saber que ficou certo (revisão)\n\n- **C4** — quando o relato for lido, ele lista as OS por etapa\n- C6 — quando o relato for lido, ele diz o que o Suporte consegue rodar\n'
    })
    const ids = lab.estado().criterios.map((c) => c.id).join(',')
    ok('revisão parcial mescla por id: C1-C3 e C5 ficam, C4 muda, C6 entra', ids === 'C1,C2,C3,C4,C5,C6', JSON.stringify(lab.estado().criterios))
    ok('o C4 revisto tem o texto novo', lab.estado().criterios.find((c) => c.id === 'C4')?.texto.includes('por etapa'))
    await lab.chamar('aprovar_spec', { ...SPEC_OK, fraseParaOJean: 'A SPEC revista está pronta?' })
    const cartao = lab.perguntas.filter((p) => p.tipo === 'gate-spec').at(-1)
    ok(
      'o cartão do segundo gate traz os critérios revistos',
      cartao?.spec?.criterios?.length === 6 && cartao.spec.criterios.some((c) => c.id === 'C6') && cartao.texto.includes('por etapa'),
      JSON.stringify(cartao?.spec?.criterios)
    )
    // Lista completa (C1 a Cn) substitui, como sempre: é assim que se tira um critério.
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })
    ok('lista completa substitui', lab.estado().criterios.length === 2, JSON.stringify(lab.estado().criterios))
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------- critérios fora do formato: recusa ANTES de gravar
// 25/10, as duas atividades seguidas da REIN: a SPEC veio com "C1. texto" (sem o "- "), foi gravada, o AVISO veio depois
// e a regravação deixou dois blocos "## SPEC" no SPEC.md. Agora a recusa vem antes de gravar e o arquivo não muda.
console.log('\nSPEC sem critérios no formato: recusada antes de gravar (o SPEC.md não muda); com critérios, gravada uma vez')
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Prova na tela', objetivo: 'provar a busca de cliente na tela' })
    const antes = lab.spec()
    // Critério em prosa corrida: nada é reconhecido, a recusa continua (e o texto dela diz os formatos que valem).
    const prosa = '## Objetivo\n\nprovar a busca\n\n## Como saber que ficou certo\n\nOs critérios são que a sessão abre quando entro e que a lista aparece quando busco.\n'
    const recusa = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: prosa })
    ok('critérios em prosa corrida (nada reconhecido) são recusados, dizendo os formatos aceitos', recusa.includes('NÃO gravada') && recusa.includes('- C1: quando') && recusa.includes('"C1. texto"') && recusa.includes('UMA vez'), recusa)
    ok('o SPEC.md não mudou', lab.spec() === antes, lab.spec())
    ok('a atividade segue sem critérios', !lab.estado().criterios?.length, JSON.stringify(lab.estado().criterios))
    // Cabeçalhos de nível 1: a extração os lê (como `extrairObjetivoDaSpec`), então só a falta de critério recusa.
    const nivel1Sem = '# Objetivo\n\nprovar a busca\n\n# Como saber que ficou certo\n\nfunciona se a sessão abrir quando eu entro\n'
    const recusaN1 = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: nivel1Sem })
    ok('cabeçalhos "#" sem critérios no formato: recusado também, SPEC.md igual', recusaN1.includes('NÃO gravada') && lab.spec() === antes, recusaN1)
    const nivel1Com = '# Objetivo\n\nprovar a busca na tela\n\n# Como saber que ficou certo\n\n- C1: quando entro, a sessão abre\n- C2: quando busco, a lista aparece\n'
    const gravada = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: nivel1Com })
    ok('cabeçalhos "#" com critérios no formato: gravada, sem recusa', gravada.startsWith('registrado em SPEC.md') && !gravada.includes('NÃO gravada'), gravada)
    ok('os critérios foram reconhecidos', lab.estado().criterios?.map((c) => c.id).join() === 'C1,C2', JSON.stringify(lab.estado().criterios))
    ok('o SPEC.md ganhou UM bloco "## SPEC"', (lab.spec().match(/^## SPEC \(/gm) ?? []).length === 1, lab.spec())
    // Revisão com critérios já gravados: a recusa não vale (e a parcial segue mesclando por id — teste acima).
    const revisao = await lab.chamar('registrar_atividade', { secao: 'SPEC — revisão', texto: '## Como saber que ficou certo (revisão)\n\nC2. quando busco, a lista aparece ordenada\n' })
    ok('com critérios válidos já gravados, a SPEC que os revisa não é recusada', revisao.startsWith('registrado em SPEC.md'), revisao)
    ok('e os critérios gravados ficam como estavam', lab.estado().criterios?.length === 2, JSON.stringify(lab.estado().criterios))
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------- 25/10 (item 18): "C1. texto", "C1: texto" e "- C1. texto" também são critérios
// As duas atividades de 25/10 da REIN escreveram "C1. texto" e a extração só lia "- C1: texto".
console.log('\ncritérios: o "- " é opcional e o ponto vale como separador (uma só função, nos dois bundles)')
{
  const formatos = {
    '- C1. texto': '## Como saber que ficou certo\n\n- C1. quando entro, abre\n- C2. quando busco, lista\n',
    'C1: texto': '## Como saber que ficou certo\n\nC1: quando entro, abre\nC2: quando busco, lista\n',
    'C1. texto': '## Como saber que ficou certo\n\nC1. quando entro, abre\nC2. quando busco, lista\n',
    '- C1: texto (o de sempre)': '## Como saber que ficou certo\n\n- C1: quando entro, abre\n- C2: quando busco, lista\n',
    '**C1.** texto (negrito)': '## Como saber que ficou certo\n\n**C1.** quando entro, abre\n**C2.** quando busco, lista\n'
  }
  for (const [nome, texto] of Object.entries(formatos)) {
    const lab = laboratorio()
    try {
      await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Formatos', objetivo: 'ler os formatos de critério' })
      const r = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Objetivo\n\nprovar\n\n' + texto })
      const cs = lab.estado().criterios ?? []
      ok(`${nome}: gravado, sem recusa, com C1 e C2 e o texto sem o identificador`, r.startsWith('registrado em SPEC.md') && cs.map((c) => c.id).join() === 'C1,C2' && cs[0].texto === 'quando entro, abre', r + ' ' + JSON.stringify(cs))
    } finally {
      lab.limpar()
    }
  }
  // A numeração explícita é respeitada (não vira posição): "C3. texto" é o C3.
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Ids', objetivo: 'respeitar o id explícito' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Como saber que ficou certo\n\nC1. um\nC3. três\n' })
    ok('"C3. texto" guarda o id C3', lab.estado().criterios?.map((c) => c.id).join() === 'C1,C3', JSON.stringify(lab.estado().criterios))
  } finally {
    lab.limpar()
  }
}
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'SPEC em partes', objetivo: 'escrever a SPEC em duas chamadas' })
    // Sem falar de critérios, a SPEC (ou um trecho dela) continua sendo gravada como sempre: o gatilho é o mesmo do aviso antigo.
    const trecho = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: '## Escopo\n\nso a tela de clientes\n' })
    ok('trecho que não fala de critérios é gravado', trecho.startsWith('registrado em SPEC.md'), trecho)
    // Seção cujo NOME já é a lista: o texto inteiro é a lista, sem cabeçalho próprio.
    const lista = await lab.chamar('registrar_atividade', { secao: 'SPEC — como saber que ficou certo', texto: '- C1: quando abro, vejo\n- C2: quando clico, muda\n' })
    ok('seção "como saber" com a lista no formato é gravada e reconhecida', lista.startsWith('registrado em SPEC.md') && lab.estado().criterios?.length === 2, lista)
    // Seção que não é da SPEC nunca é recusada por isto.
    const historico = await lab.chamar('registrar_atividade', { secao: 'Decisão', texto: 'o critério de corte foi o tamanho do arquivo' })
    ok('seção fora da SPEC não é tocada pela recusa', historico.startsWith('registrado em'), historico)
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------- os tetos de cada seção do registrar_atividade
// 25/10, primeira prova de tela da REIN: a seção de discovery estourou o teto comum (2.249 e 2.050 de 2.000) e foi regravada até caber;
// a descrição da ferramenta não dizia o teto de nenhuma seção.
console.log('\nregistrar_atividade: o teto de cada seção está na descrição, e o discovery tem teto próprio (3.000)')
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Tetos das seções', objetivo: 'medir os tetos do registro' })
    const d = lab.descricao('registrar_atividade')
    ok('a descrição da ferramenta diz o teto de cada seção (comum 2000, discovery 3000, SPEC exec 6000, história 3000) e que passar é recusado', ['2000', '3000', '6000', 'discovery', 'RECUSADO'].every((t) => d.includes(t)) && /seção comum[^;]*até 2000/.test(d) && /discovery\/evidência[^;]*até 3000/.test(d), d.slice(0, 900))
    const texto = (n) => 'x'.repeat(n)
    const disco = await lab.chamar('registrar_atividade', { secao: 'Discovery — o que existe hoje', texto: texto(2800) })
    ok('discovery de 2.800 caracteres (a REIN estourou com 2.249) é gravado', disco.startsWith('registrado em historico.md'), disco)
    // 26/10: até 10% acima do teto grava e AVISA (FOLGA_DE_TAMANHO); acima disso, a recusa de sempre. Caso real de 25/10: 2.938 → 2.284 →
    // 2.228 → 2.115 contra 2.000 — as duas últimas teriam passado de primeira.
    const discoNaFolga = await lab.chamar('registrar_atividade', { secao: 'Discovery — o que existe hoje', texto: texto(3100) })
    ok('discovery de 3.100 (100 acima do teto) é gravado, com o aviso "passou 100 caracteres do teto de 3000" e a meta 2550', discoNaFolga.startsWith('registrado em historico.md') && discoNaFolga.includes('passou 100 caracteres do teto de 3000') && discoNaFolga.includes('mire em 2550'), discoNaFolga)
    const discoGrande = await lab.chamar('registrar_atividade', { secao: 'Discovery — o que existe hoje', texto: texto(3700) })
    // 02/11: a folga subiu para 20% (3.600 para o teto de 3.000).
    ok('discovery de 3.700 (mais de 20% acima) é recusado, dizendo o limite 3000 e quanto cortar', /limite da seção "Discovery — o que existe hoje" é 3000/.test(discoGrande) && discoGrande.includes('corte pelo menos 700') && !discoGrande.includes('registrado em'), discoGrande)
    const evid = await lab.chamar('registrar_atividade', { secao: 'Evidência da medição', texto: texto(2500) })
    ok('seção "Evidência …" também tem o teto de discovery (2.500 cabe, sem aviso)', evid.startsWith('registrado em historico.md') && !evid.includes('passou'), evid)
    const comumNaFolga = await lab.chamar('registrar_atividade', { secao: 'Decisão', texto: texto(2100) })
    ok('seção comum de 2.100: grava com aviso (o teto continua 2000)', comumNaFolga.startsWith('registrado em historico.md') && comumNaFolga.includes('passou 100 caracteres do teto de 2000'), comumNaFolga)
    const comum = await lab.chamar('registrar_atividade', { secao: 'Decisão', texto: texto(2500) })
    ok('seção comum de 2.500 é recusada: o limite continua 2.000', /limite da seção "Decisão" é 2000/.test(comum) && !comum.includes('registrado em'), comum)
    const specNaFolga = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: texto(2100) })
    ok('a SPEC de 2.100 (a 2.115 da noite de 25/10 teria passado) grava com aviso — e o aviso diz o teto 2000', specNaFolga.startsWith('registrado em SPEC.md') && specNaFolga.includes('passou 100 caracteres do teto de 2000'), specNaFolga)
    const spec = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: texto(2500) })
    ok('a SPEC acima da folga (2.500) é recusada: o limite continua 2.000 no modo normal', /limite da seção "SPEC" é 2000/.test(spec) && !spec.includes('registrado em'), spec)
    // 25/10 (item 8): a 1ª recusa manda cortar de uma vez para 1.700 e mover o detalhe para a seção de discovery (nome exato,
    // teto 3.000); a 2ª seguida é mais firme, com a diferença exata.
    ok('SPEC acima do teto (1ª recusa): manda cortar de uma vez para até 1700 e mover o detalhe para "Discovery — o que existe hoje" (teto 3000)', spec.includes('DE UMA VEZ para até 1700') && spec.includes('"Discovery — o que existe hoje"') && spec.includes('teto 3000') && !spec.includes('segunda recusa'), spec)
    // 26/10: o contador é POR ATIVIDADE — gravar OUTRA seção no meio não o zera (em 25/10 a recusa mandava criar a seção de
    // discovery, e gravá-la devolvia a SPEC para a mensagem "de primeira").
    const meio = await lab.chamar('registrar_atividade', { secao: 'Discovery — o que existe hoje', texto: texto(1200) })
    ok('uma seção de outro nome gravada no meio é aceita normalmente', meio.startsWith('registrado em historico.md'), meio)
    const spec2 = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: texto(2515) })
    ok('2ª recusa seguida da SPEC (com outra seção gravada no meio): mais firme, com a diferença exata (515) e a sugestão de mover repetida', spec2.includes('segunda recusa seguida') && spec2.includes('515 acima do teto de 2000') && spec2.includes('"Discovery — o que existe hoje"') && spec2.includes('até 1700'), spec2)
    const specOk = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: texto(1700) })
    ok('a SPEC cortada de uma vez para 1.700 passa, sem aviso', specOk.startsWith('registrado em SPEC.md') && !specOk.includes('passou'), specOk)
    const spec3 = await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: texto(2500) })
    ok('depois de uma SPEC que passou, a contagem zera: a recusa seguinte volta a ser a 1ª', !spec3.includes('segunda recusa') && spec3.includes('DE UMA VEZ'), spec3)
    // 2.700: a 2ª tentativa da mesma seção logo depois da recusa (linha do 2.500, acima) ganha 30% de folga (BT, 30/10; 02/11) — 2.500 passaria.
    const outra = await lab.chamar('registrar_atividade', { secao: 'Decisão', texto: texto(2700) })
    ok('seção que não é SPEC mantém a mensagem de sempre (sem sugestão de mover)', /limite da seção "Decisão" é 2000/.test(outra) && !outra.includes('DE UMA VEZ'), outra)
    const review = await lab.chamar('registrar_atividade', { secao: 'Evidência do review', texto: texto(2500) })
    ok('seção de review não pega o teto de discovery, mesmo com "evidência" no nome', /limite da seção "Evidência do review" é 2000/.test(review), review)
    const plano = await lab.chamar('registrar_atividade', { secao: 'Plano — discovery das fases', texto: texto(2500) })
    ok('seção de plano não pega o teto de discovery', /é 2000/.test(plano), plano)
  } finally {
    lab.limpar()
  }
}

// ---------------------------------------------------------------------- a atividade que nasce no envio
// 2026-10-22: a mikoshi-web grava a atividade `recebida` no instante do envio; a Arquiteta a assume.
console.log('\nA atividade recebida no envio: o estado orienta, e o iniciar_atividade a assume (mesma pasta)')
{
  const lab = laboratorio()
  try {
    const slug = 'teste-gate-spec-2026-10-22-confira-a-homologacao'
    const pasta = join(lab.base, 'atividades', slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(
      join(pasta, 'atividade.json'),
      JSON.stringify({ apelido: 'teste-gate-spec', slug, titulo: 'Confira a homologação', objetivo: 'Confira a homologação por tipo de OS.', estado: 'recebida', fases: [], criadaEm: new Date().toISOString(), custoFasesUsd: 0, pasta })
    )
    const estado = await lab.chamar('estado_da_atividade', {})
    ok('estado_da_atividade numa recebida: mostra o pedido e diz o que fazer', estado.includes('A plataforma abriu') && estado.includes('Confira a homologação por tipo de OS.') && estado.includes('iniciar_atividade'), estado.slice(0, 300))
    const aberta = await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Conferência da homologação', objetivo: 'conferir por tipo de OS o que o time precisa' })
    ok('iniciar_atividade assume a recebida em vez de recusar', aberta.includes('é a que a plataforma criou'), aberta.slice(0, 300))
    const a = lab.estado()
    ok('a assumida fica na mesma pasta, com o título dela e em spec, exigindo o ok', a.slug === slug && a.titulo === 'Conferência da homologação' && a.estado === 'spec' && a.exigeOkSpec === true, JSON.stringify(a).slice(0, 300))
    ok('a SPEC nasce com o objetivo redigido por ela', lab.spec().includes('conferir por tipo de OS'))
    ok('só uma atividade na pasta de atividades', readdirSync(join(lab.base, 'atividades')).length === 1)
  } finally {
    lab.limpar()
  }
}

console.log('\nNíveis de atividade (2026-10-23): o tipo e o porte decidem o caminho')
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'medio', titulo: 'Como a rota chama o método', objetivo: 'entender como a rota chama o método do legado' })
    ok('o tipo e o porte ficam gravados', lab.estado().tipo === 'investigacao' && lab.estado().porte === 'medio', JSON.stringify(lab.estado()).slice(0, 200))
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(5) })
    const { escopo_de_teste: _sem, ...SEM_ESCOPO } = PLANO
    const fundida = await lab.chamar('definir_fases', { fases: [fase(['C1', 'C2', 'C3', 'C4', 'C5'])], ...SEM_ESCOPO, spec_trivial: true })
    ok('investigação: SPEC e plano num ok só, mesmo com 5 critérios e sem escopo de teste', lab.estado().specFundida === true && lab.estado().estado === 'aguardando-ok', fundida)
    ok('ok único: o definir_fases já avisa que o aprovar_plano leva o escopo da SPEC em itens', fundida.includes('dentro_da_spec') && fundida.includes('fora_da_spec'), fundida)
    // 05/12 (Laboratório): o cartão e o spec.json do ok único saíam com "dentro" e "fora" vazios. O escopo virou campo obrigatório do aprovar_plano.
    const PEDIDO = { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada', decisoes_da_spec: 'escolhi ler só a api/v1' }
    const semEscopo = await lab.chamar('aprovar_plano', PEDIDO)
    ok(
      'ok único sem o escopo da SPEC: recusa pedindo dentro_da_spec e fora_da_spec numa volta só, sem acordar o Jean',
      semEscopo.includes('dentro_da_spec:') && semEscopo.includes('fora_da_spec:') && semEscopo.includes('NADA foi enviado ao Jean') && lab.perguntas.length === 0,
      semEscopo
    )
    const semFora = await lab.chamar('aprovar_plano', { ...PEDIDO, dentro_da_spec: ['a rota de versões'] })
    ok(
      'ok único: fora_da_spec ausente recusa (lista vazia é resposta, ausência não)',
      semFora.includes('fora_da_spec:') && !semFora.includes('dentro_da_spec:') && lab.perguntas.length === 0,
      semFora
    )
    const itemLongo = await lab.chamar('aprovar_plano', { ...PEDIDO, dentro_da_spec: ['x'.repeat(401)], fora_da_spec: [] })
    ok('ok único: item do escopo acima do teto recusa dizendo qual', itemLongo.includes('dentro_da_spec[0]: 401 caracteres') && lab.perguntas.length === 0, itemLongo)
    const gate = await lab.chamar('aprovar_plano', { ...PEDIDO, dentro_da_spec: ['  a rota  de versões da api/v1 ', ''], fora_da_spec: ['as rotas da v2', 'nada'] })
    ok('investigação: decisão sobre a SPEC vai no cartão, sem recusa', lab.perguntas.at(-1)?.texto.includes('escolhi ler só a api/v1') && !gate.includes('precisa ser "nada"'), gate.slice(0, 200))
    const cartaoDoOkUnico = lab.perguntas.at(-1)
    ok(
      'ok único: o cartão traz o escopo no texto (para quem lê pela conversa), antes dos critérios',
      cartaoDoOkUnico?.texto.includes('**Dentro do escopo:**\n- a rota de versões da api/v1\n\n**Fora do escopo:**\n- as rotas da v2\n\n**Como saber que ficou certo:**'),
      cartaoDoOkUnico?.texto.slice(0, 600)
    )
    ok(
      'ok único: a SPEC estruturada do cartão (o que a web desenha) leva o escopo limpo: sem item vazio e sem "nada"',
      JSON.stringify(cartaoDoOkUnico?.spec?.dentro) === '["a rota de versões da api/v1"]' && JSON.stringify(cartaoDoOkUnico?.spec?.fora) === '["as rotas da v2"]',
      JSON.stringify(cartaoDoOkUnico?.spec)
    )
    const specGravada = JSON.parse(readFileSync(join(lab.ativa(), 'spec.json'), 'utf8'))
    ok(
      'ok único: depois do ok, o spec.json guarda o escopo que o Jean aprovou (é o "Fora" que o fechamento respeita)',
      JSON.stringify(specGravada.dentro) === '["a rota de versões da api/v1"]' && JSON.stringify(specGravada.fora) === '["as rotas da v2"]',
      JSON.stringify(specGravada)
    )
  } finally {
    lab.limpar()
  }
}
// 05/12 (Laboratório, "renomear tarefa"): as decisões da SPEC do ok único eram um texto só e viravam UMA entrada do spec.json.
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'medio', titulo: 'Decisões em itens', objetivo: 'entender como a rota chama o método do legado' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(2) })
    const SEM_ESCOPO = Object.fromEntries(Object.entries(PLANO).filter(([campo]) => campo !== 'escopo_de_teste'))
    const gravado = await lab.chamar('definir_fases', { fases: [fase(['C1', 'C2'])], ...SEM_ESCOPO, spec_trivial: true })
    ok('ok único: o definir_fases diz que as decisões da SPEC vão uma por item', gravado.includes('uma decisão por item') && !gravado.includes('precisa ser "nada"'), gravado)
    const PEDIDO = { resumo: 'uma fase só, teste seco de ponta a ponta', decisoes: 'nada', ...ESCOPO_DA_SPEC }
    const longa = await lab.chamar('aprovar_plano', { ...PEDIDO, decisoes_da_spec: ['x'.repeat(401)] })
    ok('ok único: decisão acima do teto de um item recusa dizendo qual, sem acordar o Jean', longa.includes('decisoes_da_spec[0]: 401 caracteres') && lab.perguntas.length === 0, longa)
    const LONGA = 'escolhi manter o nome antigo da rota enquanto os dois consumidores não migram para a versão nova, porque trocar agora quebra o painel'
    await lab.chamar('aprovar_plano', { ...PEDIDO, decisoes_da_spec: ['escolhi ler só a api/v1, porque a v2 ainda não está no ar', '  renomear vale   em qualquer estado ', 'nada', LONGA] })
    const cartao = lab.perguntas.at(-1)
    ok(
      'ok único: várias decisões saem em lista no texto do cartão, uma por linha',
      cartao?.texto.includes('**O que eu decidi sozinha na SPEC:**\n- escolhi ler só a api/v1, porque a v2 ainda não está no ar\n- renomear vale em qualquer estado\n- escolhi manter'),
      cartao?.texto.slice(0, 900)
    )
    ok('ok único: a SPEC estruturada do cartão leva as decisões em itens (sem o "nada")', cartao?.spec?.decisoes.length === 3 && cartao.spec.decisoes[1] === 'renomear vale em qualquer estado', JSON.stringify(cartao?.spec?.decisoes))
    const gravada = JSON.parse(readFileSync(join(lab.ativa(), 'spec.json'), 'utf8'))
    ok(
      'ok único: o spec.json guarda uma entrada por decisão, cada uma com o seu porquê',
      gravada.decidiSozinha.length === 3 &&
        gravada.decidiSozinha[0].decisao === 'escolhi ler só a api/v1' &&
        gravada.decidiSozinha[0].porque === 'a v2 ainda não está no ar' &&
        gravada.decidiSozinha[1].porque === 'dito no cartão do gate da SPEC',
      JSON.stringify(gravada.decidiSozinha)
    )
    ok(
      'spec.json: o tema de uma decisão longa corta na última palavra inteira, com reticências',
      gravada.decidiSozinha[2].tema.length <= 81 && gravada.decidiSozinha[2].tema.endsWith('…') && LONGA.startsWith(gravada.decidiSozinha[2].tema.slice(0, -1) + ' ') && gravada.decidiSozinha[1].tema === 'renomear vale em qualquer estado',
      JSON.stringify(gravada.decidiSozinha.map((d) => d.tema))
    )
  } finally {
    lab.limpar()
  }
}
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'investigacao', porte: 'medio', titulo: 'Decisões em texto', objetivo: 'entender como a rota chama o método do legado' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(1) })
    const SEM_ESCOPO = Object.fromEntries(Object.entries(PLANO).filter(([campo]) => campo !== 'escopo_de_teste'))
    await lab.chamar('definir_fases', { fases: [fase(['C1'])], ...SEM_ESCOPO, spec_trivial: true })
    await lab.chamar('aprovar_plano', {
      resumo: 'uma fase só, teste seco de ponta a ponta',
      decisoes: 'nada',
      ...ESCOPO_DA_SPEC,
      decisoes_da_spec: '- escolhi ler só a api/v1,\n  porque a v2 não está no ar\n- o total conta todas as tarefas\n\n2. sem arquivo, imprime zeros'
    })
    const cartao = lab.perguntas.at(-1)
    ok(
      'ok único: o texto com marcadores (o que ela mandava até hoje) vira um item por marcador, com a linha de continuação junto',
      JSON.stringify(cartao?.spec?.decisoes) === JSON.stringify(['escolhi ler só a api/v1, porque a v2 não está no ar', 'o total conta todas as tarefas', 'sem arquivo, imprime zeros']),
      JSON.stringify(cartao?.spec?.decisoes)
    )
  } finally {
    lab.limpar()
  }
}
{
  const lab = laboratorio()
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'pequeno', titulo: 'Um rótulo', objetivo: 'trocar um rótulo da tela de clientes' })
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specCom(4) })
    const { escopo_de_teste: _sem, ...SEM_ESCOPO } = PLANO
    const semEscopo = await lab.chamar('definir_fases', { fases: [fase(['C1'])], ...SEM_ESCOPO, spec_trivial: true })
    ok('desenvolvimento sem escopo de teste recusa', semEscopo.includes('escopo_de_teste'), semEscopo)
    await lab.chamar('definir_fases', { fases: [fase(['C1'])], ...PLANO, spec_trivial: true })
    ok('desenvolvimento pequeno: um ok só e o escopo gravado', lab.estado().specFundida === true && lab.estado().escopoDeTeste === PLANO.escopo_de_teste, JSON.stringify(lab.estado()).slice(0, 300))
  } finally {
    lab.limpar()
  }
}

// 15/11 (avaliação de 14/11, item H1): o aviso "você não olhou a experiência" era sobrescrito pelo aviso de critério técnico.
console.log('\n7) aprovar_spec: critério de tela sem ficha e sem ver_tela leva o aviso da experiência (junto com o de critério técnico)')
{
  const lab = laboratorio({ comPapelDaPO: true })
  try {
    await lab.chamar('iniciar_atividade', { tipo: 'desenvolvimento', porte: 'medio', titulo: 'Versão na tela', objetivo: 'mostrar a versão do web e da api nas configurações' })
    const specMd =
      '## Objetivo\n\nmostrar as versões\n\n### Como saber que ficou certo\n\n- C1: quando abro a tela, vejo a versão\n- C2: o comando sai com exit 0 e grava o arquivo versao.json\n\n' +
      '## Experiência\n\n1. Abro "Configurações". 2. Vejo "Versão do web" no rodapé.\nTela Configurações — muda o rodapé.\n- C1: quando abro a tela, então vejo "Versão do web".\n'
    await lab.chamar('registrar_atividade', { secao: 'SPEC', texto: specMd })
    const r = await lab.chamar('aprovar_spec', { ...SPEC_OK, criterios_prova: [{ id: 'C1', provaPor: 'tela' }, { id: 'C2', provaPor: 'codigo' }] })
    ok('o aprovar_spec seguiu (sem ficha nem API conhecida, só avisa)', r.includes('O Jean aprovou a SPEC') && lab.perguntas.length === 1, r)
    ok('o retorno traz o aviso de que a experiência não foi olhada', r.includes('você não olhou a experiência') && r.includes('C1'), r)
    ok('...e também o aviso do critério em língua técnica (os dois juntos)', r.includes('Critério na língua do desenvolvedor'), r)
  } finally {
    lab.limpar()
  }
}

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
process.exit(falhas ? 1 : 0)
