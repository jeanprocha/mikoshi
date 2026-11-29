#!/usr/bin/env node
/**
 * TESTE SECO do lote de 29/11/2026, que saiu das quatro rodadas de teste da REIN daquele dia (observação 19, básica, média e complexa).
 *
 *   node scripts/testar-lote-2911.mjs
 *
 *  (1) a marca de teste não falha mais por nome ocupado, e a abertura se desfaz quando a marca não entra (uma rodada de teste abriu atividade de verdade);
 *  (2) a guarda do md5 lê a negação com "nenhum/nada" ("nenhum md5 foi conferido" recusava a conclusão);
 *  (3) o "nao-provado" só entra na guarda da cópia do banco quando o relato fala de leitura que não mostra o gravado;
 *  (4) a subida do ambiente diz qual URL serve à fumaça da entrega (a entrada responde 302);
 *  (5) a descrição do plano diz a regra do `atravessa` antes da recusa;
 *  (6) a régua de estrutura da PO lê o PEDIDO guardado na atividade (a exceção "a palavra que o próprio pedido usa" só olhava título e objetivo), e a abertura
 *      guarda o pedido quando a atividade nasce sem a casca da web.
 * Os textos de exemplo são os das rodadas, sem nome de pessoa nem dado de cliente.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

let falhas = 0
let total = 0
function ok(nome, condicao, detalhe = '') {
  total++
  if (condicao) console.log(`  ✓ ${nome}`)
  else {
    falhas++
    console.log(`  ✗ ${nome}${detalhe ? `\n      ${String(detalhe).slice(0, 900).replace(/\n/g, '\n      ')}` : ''}`)
  }
}

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'lote-2911-'))
const empacotar = (entrada, nome) => {
  const o = join(dir, nome)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile: o, logLevel: 'error' })
  return import(pathToFileURL(o).href)
}
const S = await empacotar('src/main/atividades.ts', 'atividades.mjs')
const ARQ = await empacotar('src/main/arquiteta.ts', 'arquiteta.mjs')
const F = await empacotar('src/main/agentes/ferramentas-fechamento.ts', 'fechamento.mjs')
const QA = await empacotar('src/main/agentes/ferramentas-qa.ts', 'qa.mjs')
const D = await empacotar('src/main/agentes/descricoes.ts', 'descricoes.mjs')
const PO = await empacotar('src/main/agentes/ferramentas-po.ts', 'po.mjs')
const FS = await empacotar('src/main/agentes/ferramentas-spec.ts', 'spec.mjs')
const E = await empacotar('src/main/agentes/estado.ts', 'estado.mjs')
const fonteDaArquiteta = readFileSync('src/main/arquiteta.ts', 'utf8').replace(/\r\n/g, '\n')

/** Um serviço com UMA atividade viva (sem a marca) e, se pedido, pastas já ocupando nomes no arquivo. */
function servicoCom(slug, ocupados = []) {
  const home = mkdtempSync(join(dir, 'home-'))
  const raiz = join(home, 'atividades', slug)
  mkdirSync(raiz, { recursive: true })
  writeFileSync(join(raiz, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: 'glossário', objetivo: 'glossário', estado: 'spec', pasta: raiz, criadaEm: new Date().toISOString(), custoFasesUsd: 0, fases: [] }))
  for (const o of ocupados) mkdirSync(join(home, 'backlog', o), { recursive: true })
  const svc = new S.AtividadeService({ home, projeto: { apelido: 'lab', pasta: join(home, 'projetos', 'lab') }, aoMudar: () => {} })
  return { svc, home }
}
const marca = (rodada, home) => ({ referencia: 'ref-lab', rodada, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 10, regua: join(home, 'regua', 'ref-lab', `rodada-${rodada}`) })

console.log('\n(1) a marca de teste: nome ocupado não a derruba, e sem a marca nada segue como atividade de verdade')
{
  const livre = servicoCom('lab-2026-11-29-glossario')
  const m0 = livre.svc.marcarTeste(marca(0, livre.home))
  ok('1.1: nome livre: o slug ganha -teste-0, como sempre', m0.ok && m0.slug === 'lab-2026-11-29-glossario-teste-0' && existsSync(join(livre.home, 'atividades', m0.slug, 'atividade.json')), JSON.stringify(m0))

  // O caso de 29/11: a rodada 0 de antes foi cancelada cedo (sem escrever a régua) e ficou no arquivo com o MESMO nome que a nova tentaria.
  const ocupado = servicoCom('lab-2026-11-29-glossario', ['lab-2026-11-29-glossario-teste-0'])
  const m1 = ocupado.svc.marcarTeste(marca(0, ocupado.home))
  const gravado = m1.ok ? JSON.parse(readFileSync(join(ocupado.home, 'atividades', m1.slug, 'atividade.json'), 'utf8')) : null
  ok('1.2: nome ocupado no arquivo: a marca ENTRA com um número antes do sufixo (-2-teste-0), em vez de falhar', m1.ok && m1.slug === 'lab-2026-11-29-glossario-2-teste-0', JSON.stringify(m1))
  ok('1.3: ...a pasta é renomeada e o atividade.json guarda a marca (é o que a ponte lê para pôr o dublê nos cartões)', !!gravado && gravado.teste?.referencia === 'ref-lab' && gravado.teste?.rodada === 0 && gravado.slug === m1.slug, JSON.stringify(gravado?.teste))
  ok('1.4: o sufixo -teste-N continua no fim do nome (a régua e o fechamento da rodada leem por ele)', /-teste-0$/.test(m1.slug ?? ''))
  const dois = servicoCom('lab-2026-11-29-glossario', ['lab-2026-11-29-glossario-teste-0', 'lab-2026-11-29-glossario-2-teste-0'])
  ok('1.5: dois nomes ocupados: vai para o terceiro', dois.svc.marcarTeste(marca(0, dois.home)).slug === 'lab-2026-11-29-glossario-3-teste-0')

  ok('1.6: fora do modo teste a abertura não ganha bloco nenhum', JSON.stringify(ARQ.marcaDeTesteNaAbertura({}, { marcarTeste: () => ({ ok: false, mensagem: 'não deveria ser chamado' }) })) === JSON.stringify({ ok: true, bloco: '' }))
  const entrou = ARQ.marcaDeTesteNaAbertura({ teste: marca(1, '/tmp') }, { marcarTeste: () => ({ ok: true, mensagem: 'rodada de teste 1', slug: 'x-teste-1' }) })
  ok('1.7: marca que entrou: o bloco diz MODO TESTE e que o dublê responde os cartões', entrou.ok && /MODO TESTE/.test(entrou.bloco) && /dublê/.test(entrou.bloco))
  const falhou = ARQ.marcaDeTesteNaAbertura({ teste: marca(1, '/tmp') }, { marcarTeste: () => ({ ok: false, mensagem: 'não consegui renomear a pasta' }) })
  ok('1.8: marca que não entrou: devolve o motivo, e não mais um aviso de "segue como atividade de verdade"', falhou.ok === false && falhou.motivo === 'não consegui renomear a pasta')

  const desfeita = ARQ.textoDaRodadaDeTesteNaoAberta('não consegui renomear a pasta', { ok: true, mensagem: 'cancelada' })
  ok('1.9: a recusa diz que a abertura foi desfeita e manda encerrar o turno sem abrir outra', /RODADA DE TESTE NÃO ABERTA/.test(desfeita) && /não consegui renomear a pasta/.test(desfeita) && /foi cancelada e arquivada/.test(desfeita) && /encerre o turno, sem abrir outra/.test(desfeita), desfeita)
  const naoDesfez = ARQ.textoDaRodadaDeTesteNaoAberta('x', { ok: false, mensagem: 'sem atividade ativa' })
  ok('1.10: se nem desfazer deu, a recusa diz que a atividade ficou aberta SEM a marca e que os cartões iriam ao Jean', /não consegui desfazer a abertura \(sem atividade ativa\)/.test(naoDesfez) && /SEM a marca de teste/.test(naoDesfez) && /cartões vão ao Jean/.test(naoDesfez), naoDesfez)
  const assumida = ARQ.textoDaRodadaDeTesteNaoAberta('x', null)
  ok('1.11: na atividade assumida (pendência de verdade) nada é cancelado: a recusa manda não conduzir', /assumida ficou aberta SEM a marca de teste: não a conduza/.test(assumida), assumida)

  ok(
    '1.12: a fiação: iniciar_atividade desfaz a abertura e grava o evento; assumir_atividade recusa; o texto antigo sumiu',
    /const desfeita = atividades\.cancelar\(`rodada de teste que não pôde ser marcada/.test(fonteDaArquiteta) &&
      /event: 'modo-teste-sem-marca', onde: 'iniciar_atividade'/.test(fonteDaArquiteta) &&
      /event: 'modo-teste-sem-marca', onde: 'assumir_atividade'/.test(fonteDaArquiteta) &&
      !/A atividade segue como atividade de verdade \(com o Jean nos cartões\)/.test(fonteDaArquiteta)
  )
}

console.log('\n(2) a guarda do md5 lê a negação com "nenhum/nada"')
{
  const A = F.afirmacaoDeConferenciaDeImpressao
  ok('2.1: a frase da rodada, "nenhum md5 foi conferido", não é afirmação', A('Não houve publicação em ambiente, então nenhum md5 foi conferido.') === null, A('Não houve publicação em ambiente, então nenhum md5 foi conferido.'))
  ok('2.2: "nada foi conferido por md5" também não', A('Sem publicação: nada foi conferido por md5.') === null)
  ok('2.3: a afirmação de verdade continua pega', typeof A('O md5 foi conferido nos dois lados depois do envio.') === 'string')
  ok('2.4: "nenhum" de OUTRA frase não esconde a afirmação', typeof A('Nenhum erro na publicação: o md5 foi conferido e bate.') === 'string', A('Nenhum erro na publicação: o md5 foi conferido e bate.'))
  ok('2.5: a negação antiga segue valendo', A('O md5 não foi conferido.') === null)
}

console.log('\n(3) a guarda da cópia do banco: o "nao-provado" só entra quando o relato fala de leitura que não mostra o gravado')
{
  const R = QA.relatoDeLeituraVelha
  ok('3.1: os relatos da rodada 18 entram ("não mostra … depois de recarregar", "devolveu 404")', R({ porque: 'gravei pela tela e o card não mostra o texto novo depois de recarregar' }) && R({ porque: 'o card não foi provado porque o POST do cadastro novo devolveu 404' }))
  ok('3.2: o relato que cita a cópia ou o sistema de origem entra', R({ porque: 'a leitura vem da cópia do banco, ainda velha' }) && R({ oQueVi: 'o dado está no sistema de origem e a tela traz o antigo' }))
  ok(
    '3.3: o relato da atividade complexa (impressão, sem relação com a cópia) NÃO entra',
    R({ porque: 'Provei por API: a lista de variáveis traz a variável e a prévia sai preenchida. Não provei na tela do editor de template. Também não provei a impressão numa OS real.' }) === false
  )
  ok('3.4: teto de tentativas e tela que não abriu não entram', R({ porque: 'o teto de tentativas da tela acabou antes de eu provar' }) === false && R({ porque: 'não achei o botão do editor' }) === false)

  // O fluxo inteiro: projeto que declara a cópia, critério de tela "nao-provado" sem relação com a cópia → a guarda da cópia não age.
  const home = mkdtempSync(join(dir, 'home-qa-'))
  const projeto = join(home, 'projetos', 'lab')
  mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
  writeFileSync(join(projeto, 'docs', '.IA', 'environment', 'preview.json'), JSON.stringify({ comando: 'x', copiaDoBanco: { envParaRefazer: { LAB_COPIA_PRAZO_MIN: '0' } } }))
  const pasta = join(home, 'atividades', 'lab-2026-11-29-impressao')
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'spec.json'), JSON.stringify({ tipo: 'desenvolvimento', porte: 'medio', objetivo: 'a impressão sai preenchida', dentro: ['x'], fora: [], criterios: [{ id: 'C1', texto: 'quando imprime, a variável sai preenchida', provaPor: 'tela' }, { id: 'C2', texto: 'a lista mostra', provaPor: 'tela' }], contrato: { muda: false }, decidiSozinha: [], aprovadaEm: new Date().toISOString() }))
  const fases = [{ numero: 1, nome: 'f', instrucao: 'x', teste: 'x', depende: [], tentativa: 1, estado: 'ok', atende: ['C1', 'C2'] }]
  const ctx = { atividades: { obterAtiva: () => ({ estado: 'qa', pasta, qa: { rodada: 0, rodadaAbertaEm: new Date(Date.now() - 60_000).toISOString() }, fases }) }, coberturaDoAmbiente: () => null, pastaDoProjeto: projeto }
  const entregar = async (porque) => {
    QA.esquecerRecusasIguais()
    try {
      return await QA.entregarVereditoQa(ctx, { veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'nao-provado', porque }, { id: 'C2', resultado: 'nao-testavel-aqui', porque: 'a interface não mostra este dado' }] })
    } catch (e) {
      return { ok: false, texto: String(e.message) }
    }
  }
  const semRelacao = await entregar('Provei a prévia por API. Não provei na tela do editor de template nem a impressão numa OS real.')
  ok('3.5: no veredito, o "nao-provado" sem relação com a cópia não ganha a recusa da cópia (e o spec.json do teste foi lido)', !/confira a cópia do banco/.test(semRelacao.texto ?? '') && !/spec\.json/.test(semRelacao.texto ?? ''), semRelacao.texto)
  const comRelacao = await entregar('gravei pela tela e o card não mostra o texto novo depois de recarregar')
  ok('3.6: ...e o que fala de leitura que não mostra o gravado continua recusado uma vez, com o caminho', !comRelacao.ok && /C1: antes de reprovar, confira a cópia do banco/.test(comRelacao.texto), comRelacao.texto)
}

console.log('\n(4) a subida do ambiente diz qual URL serve à fumaça da entrega')
{
  ok(
    '4.1: a resposta de subir_preview traz a raiz do ambiente e diz que a entrada responde 302',
    /const linhaDaRaiz = registroDaSubida\?\.url && registroDaSubida\.url !== r\.preview\.url \? `Raiz do ambiente \(é a URL da fumaça de entregar_para_qa; a entrada responde 302\): \$\{registroDaSubida\.url\}\\n` : ''/.test(fonteDaArquiteta) &&
      /URL: \$\{r\.preview\.url\}\\n\$\{linhaDaRaiz\}/.test(fonteDaArquiteta)
  )
}

console.log('\n(5) a descrição do plano diz a regra do `atravessa` antes da recusa')
{
  ok('5.1: definir_fases avisa que a fase que cita middleware global, bootstrap/app ou prefixo de rota DECLARA atravessa, senão o plano é recusado', D.ACRESCIMO_DEFINIR_FASES.includes('DECLARA `atravessa` (true ou false), senão o plano é recusado') && D.ACRESCIMO_DEFINIR_FASES.includes('`bootstrap/app`'))
}

console.log('\n(6) a régua de estrutura da PO lê o pedido guardado na atividade')
{
  const nova = () => mkdtempSync(join(dir, 'ativ-pedido-'))
  const PEDIDO = 'Descrição da etiqueta: cada etiqueta ganha uma descrição curta.\n\nFaça:\n1. O formulário ganha o campo "Descrição", com contador.\n2. A lista de OS ganha a coluna "Condição".'

  // A abertura guarda o pedido no formato da casca da web, e quem lê o recupera linha a linha.
  const p1 = nova()
  ok('6.1: atividade sem histórico: o pedido é gravado no topo, com o cabeçalho e a citação', ARQ.gravarPedidoRecebido(p1, PEDIDO) === true && readFileSync(join(p1, 'historico.md'), 'utf8').startsWith('# Pedido recebido\n\n> Descrição da etiqueta'))
  ok('6.2: ...e as linhas voltam como o Jean escreveu, com a linha em branco no meio', JSON.stringify(E.linhasDoPedidoRecebido(readFileSync(join(p1, 'historico.md'), 'utf8'))) === JSON.stringify(PEDIDO.split('\n')), JSON.stringify(E.linhasDoPedidoRecebido(readFileSync(join(p1, 'historico.md'), 'utf8'))))
  ok('6.3: segunda gravação não duplica (a web, ou a própria abertura, já gravou)', ARQ.gravarPedidoRecebido(p1, 'outro texto') === false && readFileSync(join(p1, 'historico.md'), 'utf8').split('# Pedido recebido').length === 2)
  const p2 = nova()
  writeFileSync(join(p2, 'historico.md'), '\n### Fase 1 · tentativa 1 (11:03)\n\nalgo que já estava lá\n')
  ok('6.4: histórico que já existe sem o pedido: o pedido entra no topo e o que havia continua', ARQ.gravarPedidoRecebido(p2, 'pedido curto') === true && /^# Pedido recebido\n\n> pedido curto\n/.test(readFileSync(join(p2, 'historico.md'), 'utf8')) && readFileSync(join(p2, 'historico.md'), 'utf8').includes('algo que já estava lá'))
  ok('6.5: sem texto ou sem pasta, nada é gravado', ARQ.gravarPedidoRecebido(nova(), '   ') === false && ARQ.gravarPedidoRecebido(undefined, 'x') === false)

  // O vocabulário: título e objetivo, mais o pedido guardado.
  const semPedido = FS.vocabularioDoPedidoDaAtividade({ titulo: 'Descrição da etiqueta da OS', objetivo: 'Cada etiqueta ganha uma descrição curta', pasta: nova() })
  const comPedido = FS.vocabularioDoPedidoDaAtividade({ titulo: 'Descrição da etiqueta da OS', objetivo: 'Cada etiqueta ganha uma descrição curta', pasta: p1 })
  ok('6.6: sem pedido guardado o vocabulário é título e objetivo (como antes); com ele, traz as linhas do pedido', !/campo/.test(semPedido) && /campo "Descrição"/.test(comPedido) && /coluna "Condição"/.test(comPedido))

  const DECISAO_CAMPO = 'Escolhi que o campo Descrição pare de aceitar texto aos 120 caracteres, em vez de deixar passar e mostrar erro ao salvar'
  const DECISAO_COLUNA = 'Escolhi "—" na coluna da lista para OS sem condição e "Não combinada" no detalhe'
  ok('6.7: as duas decisões das atividades de 29/11 eram barradas com o vocabulário antigo', PO.motivosDeEstrutura(DECISAO_CAMPO, semPedido).some((m) => /campo/.test(m)) && PO.motivosDeEstrutura(DECISAO_COLUNA, semPedido).some((m) => /coluna/.test(m)))
  ok('6.8: ...e passam quando o pedido do Jean usa as mesmas palavras', PO.motivosDeEstrutura(DECISAO_CAMPO, comPedido).length === 0 && PO.motivosDeEstrutura(DECISAO_COLUNA, comPedido).length === 0, JSON.stringify([PO.motivosDeEstrutura(DECISAO_CAMPO, comPedido), PO.motivosDeEstrutura(DECISAO_COLUNA, comPedido)]))
  ok('6.9: a regra de outubro segue de pé: a palavra que o pedido NÃO usa continua barrada', PO.motivosDeEstrutura('uma tabela nova guarda as condições', comPedido).some((m) => /tabela/.test(m)) && PO.motivosDeEstrutura('a coluna Arquivadas fica à direita', semPedido).some((m) => /coluna/.test(m)))

  const fonteDaSpec = readFileSync('src/main/agentes/ferramentas-spec.ts', 'utf8').replace(/\r\n/g, '\n')
  const fonteDaPonte = readFileSync('ponte/ponte-arquiteta.mjs', 'utf8').replace(/\r\n/g, '\n')
  ok(
    '6.10: a fiação: escrever_spec e aprovar_spec usam o vocabulário novo; iniciar_atividade guarda o pedido; a ponte passa só o texto que o Jean escreveu',
    (fonteDaSpec.match(/vocabularioDoPedidoDaAtividade\(a\)/g) ?? []).length >= 2 &&
      /gravarPedidoRecebido\(atividades\.obterAtiva\(\)\?\.pasta, opts\.pedidoDoJean\)/.test(fonteDaArquiteta) &&
      /pedidoDoJean: String\(mensagemJean\)/.test(fonteDaPonte) &&
      !/pedidoDoJean: String\(mensagemJean \|\| pedido\)/.test(fonteDaPonte)
  )
}

console.log(falhas ? `\n${falhas} falha(s) de ${total}` : `\ntudo certo (${total} casos)`)
process.exit(falhas ? 1 : 0)
