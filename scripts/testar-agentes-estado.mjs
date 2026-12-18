#!/usr/bin/env node
/**
 * TESTE SECO do G.29, passo 1a (docs/PLANO-G29.md §1 a §4 e §7) — a base que os passos seguintes (ferramentas, ponte,
 * plataforma web) usam sem reinventar: a máquina de papéis (`src/main/agentes/papeis.ts`), os arquivos de passagem
 * (`src/main/agentes/estado.ts`) e as transições novas de `AtividadeService` (`src/main/atividades.ts`).
 *
 * Seco: nenhuma sessão de modelo, nenhum SSH. Os três módulos são bundlados com esbuild na hora (molde de
 * `scripts/testar-boletim.mjs`) e a classe roda contra pastas temporárias de verdade, não contra dublês.
 *
 * O que prova, em ordem:
 *  (a) `papelAtual`: cada estado, com e sem PO, com triagem aberta, nos modos, com atividade legada; a regra de "sem PO"
 *      do módulo puro confere com `gateUnico` de `atividades.ts` em todas as combinações de tipo e porte; as listas de
 *      ferramentas batem com a tabela do §4 (e o `@integracoes` está no fechamento).
 *  (b) `modeloDoPapel(papel, momento, modeloArg, env, extras)` — a régua por momento (item 18, 28/10, revista pelas decisões do Jean depois
 *      da rodada 0): PO, plano e fechamento em Opus (ou no modelo do argumento); triagem em Haiku; techlead no MÍNIMO Sonnet (Haiku na
 *      variável vale Sonnet, com aviso — `escolherModeloDoPapel`); QA pela variável, senão pelo plano (`extras.modeloDaQa`), senão a
 *      reserva `MIKOSHI_ARQUITETA_MODELO_EXECUCAO`, senão Sonnet; uma variável `MIKOSHI_MODELO_*` por perna.
 *  (c) As transições: spec→plano com PO, spec→aguardando-ok sem PO, executando→qa, qa→executando com fase de correção
 *      `origem: qa` (sem checkpoint), qa→revisao, revisao→executando por `origem: review`, a terceira rodada de QA recusada,
 *      o teto de duas rodadas, conclusão recusada em `executando`/`qa` quando a atividade tem agente, o gate do merge,
 *      a triagem, e os contadores por papel.
 *  (d) Os arquivos de passagem: escrever, ler, formato inválido recusado sem tocar o arquivo antigo, ids sequenciais,
 *      `QA.md` gerado do JSON, escrita atômica (nada de `.tmp` sobrando).
 *  (e) Atividade de antes do G.29 (sem os campos novos): `papelAtual` devolve a Arquiteta e as transições de hoje funcionam.
 *
 * Rode com `npm run test:agentes-estado`.
 */
import { buildSync } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EXTERNOS_DE_TESTE } from './lib/externos-de-teste.mjs'

const DIST_TESTE = process.env.MIKOSHI_DIST_TESTE ?? join(process.cwd(), 'dist-teste')
mkdirSync(DIST_TESTE, { recursive: true })
const dir = mkdtempSync(join(DIST_TESTE, 'agentes-estado-'))

function bundlar(entrada, nome) {
  const outfile = join(dir, `${nome}.mjs`)
  buildSync({ entryPoints: [entrada], bundle: true, format: 'esm', platform: 'node', external: EXTERNOS_DE_TESTE, outfile, logLevel: 'error' })
  return pathToFileURL(outfile).href
}

const atividadesMod = await import(bundlar('src/main/atividades.ts', 'atividades'))
const papeis = await import(bundlar('src/main/agentes/papeis.ts', 'papeis'))
const estado = await import(bundlar('src/main/agentes/estado.ts', 'estado'))
const { AtividadeService, gateUnico, ehLegada, TIPOS_ATIVIDADE, PORTES_ATIVIDADE, LIMITE_DE_RODADAS_DA_QA } = atividadesMod

let falhas = 0
function ok(condicao, descricao) {
  if (condicao) console.log(`  ✓ ${descricao}`)
  else {
    falhas++
    console.log(`  ✗ ${descricao}`)
  }
}
function igual(real, esperado, descricao) {
  const a = JSON.stringify(real)
  const b = JSON.stringify(esperado)
  ok(a === b, a === b ? descricao : `${descricao} — veio ${a}, esperava ${b}`)
}

/** Um `AtividadeService` de verdade, contra um `home`/projeto descartáveis. */
function novoServico(apelido) {
  const home = mkdtempSync(join(dir, 'home-'))
  const pastaProjeto = join(dir, `projeto-${apelido}-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  const svc = new AtividadeService({ home, projeto: { apelido, pasta: pastaProjeto }, aoMudar: () => {} })
  return { svc, home }
}

const SPEC_COM_DOIS_CRITERIOS = '### Como saber que ficou certo\n\n- C1: quando abro a tela, vejo a lista\n- C2: quando chamo a API, ela devolve cinco itens\n'

/** Abre uma atividade de desenvolvimento médio (com PO), com dois critérios, e devolve o serviço. */
function abrirComPo(apelido = 'lab') {
  const { svc, home } = novoServico(apelido)
  svc.iniciar('Lista de itens', 'Mostrar a lista de itens na tela e na API.')
  svc.definirPerfil('desenvolvimento', 'medio')
  svc.registrar('SPEC', SPEC_COM_DOIS_CRITERIOS)
  return { svc, home }
}

const FASES = [
  { nome: 'Tela da lista', instrucao: 'monte a tela da lista', teste: 'a lista aparece', atende: ['C1'] },
  { nome: 'API da lista', instrucao: 'exponha a API da lista', teste: 'a API devolve cinco itens', atende: ['C2'] }
]

function planejar(svc, qa = { exigida: true, motivo: 'C1 e C2 se provam por tela e API' }) {
  const r = svc.definirFases(FASES, 'rodar os testes da área e a arquitetura', 'a lista aparece e a API devolve cinco itens', false, 'testes da área mais a arquitetura', qa)
  if (!r.ok) throw new Error(`definirFases falhou: ${r.mensagem}`)
}

/** 14/11: a reprovação com "falhou" espera a causa do techlead; aqui, todas como defeito de código (abre as "Corrigir Cn"). */
function classificarComoCodigo(svc) {
  const pend = svc.obterAtiva().qa?.aClassificar
  if (!pend) throw new Error('não há reprovação a classificar')
  const r = svc.classificarReprovacao(pend.criterios.map((c) => ({ id: c.id, causa: 'codigo', evidencia: `o diff da fase não trata o caso de ${c.id} (Itens.php:12)` })))
  if (!r.ok) throw new Error(`classificarReprovacao falhou: ${r.mensagem}`)
  return r
}

function fecharFaseOk(svc, numero) {
  svc.marcarFaseEmCurso(numero, `faça a fase ${numero}`)
  svc.registrarObservacao()
  const r = svc.marcarFase(numero, 'ok', 'saída da evidência, tudo certo', 'nada')
  if (!r.ok) throw new Error(`marcarFase(${numero}, 'ok') falhou: ${r.mensagem}`)
}

/** Leva uma atividade com PO até `executando` com as duas fases ok (pronta para entregar). */
function ateAsFasesOk(apelido) {
  const { svc, home } = abrirComPo(apelido)
  svc.aprovarSpec('ok')
  planejar(svc)
  svc.aprovarPlano()
  fecharFaseOk(svc, 1)
  fecharFaseOk(svc, 2)
  return { svc, home }
}

const reprovaC2 = {
  veredito: 'reprovado',
  criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/', como: 'abri a tela' },
    { id: 'C2', resultado: 'falhou', como: 'GET /itens', oQueVi: 'lista vazia', esperava: 'cinco itens' }
  ]
}
const aprova = {
  veredito: 'aprovado',
  criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/' },
    { id: 'C2', resultado: 'passou', prova: 'provas/qa/c2/' }
  ]
}

// =============================================================================
console.log('\n(a) papelAtual — a tabela do §1, estado por estado')
// =============================================================================
{
  const { papelAtual, semPoPeloPerfil, ferramentasDoPapel, FERRAMENTAS_POR_PAPEL, MARCADOR_INTEGRACOES, ATORES } = papeis
  const dev = { tipo: 'desenvolvimento', porte: 'medio' }

  igual(papelAtual({}), { papel: 'po' }, 'sem atividade: PO')
  igual(papelAtual({ estado: null }), { papel: 'po' }, 'estado nulo: PO')
  for (const e of ['recebida', 'registrada', 'spec']) {
    igual(papelAtual({ estado: e }), { papel: 'po' }, `${e} sem perfil: PO`)
    igual(papelAtual({ estado: e, perfil: dev }), { papel: 'po' }, `${e}, desenvolvimento médio: PO`)
    igual(papelAtual({ estado: e, perfil: { tipo: 'desenvolvimento', porte: 'grande' } }), { papel: 'po' }, `${e}, desenvolvimento grande: PO`)
    igual(papelAtual({ estado: e, perfil: { tipo: 'desenvolvimento', porte: 'pequeno' } }), { papel: 'arquiteta', momento: 'plano' }, `${e}, desenvolvimento pequeno: Arquiteta no plano (sem PO)`)
    igual(papelAtual({ estado: e, perfil: { tipo: 'documentacao', porte: 'grande' } }), { papel: 'arquiteta', momento: 'plano' }, `${e}, documentação: Arquiteta no plano (sem PO)`)
  }
  igual(papelAtual({ perfil: { tipo: 'investigacao', porte: 'medio' } }), { papel: 'arquiteta', momento: 'plano' }, 'sem atividade mas com perfil que dispensa PO: Arquiteta no plano')
  igual(papelAtual({ estado: 'concluida' }), { papel: 'po' }, 'atividade concluída conta como sem atividade: PO')
  igual(papelAtual({ estado: 'plano' }), { papel: 'arquiteta', momento: 'plano' }, 'plano: Arquiteta (plano)')
  igual(papelAtual({ estado: 'aguardando-ok' }), { papel: 'arquiteta', momento: 'plano' }, 'aguardando-ok: Arquiteta (plano)')
  igual(papelAtual({ estado: 'executando' }), { papel: 'techlead' }, 'executando: techlead')
  igual(papelAtual({ estado: 'executando', triagemAberta: true }), { papel: 'arquiteta', momento: 'triagem' }, 'executando com triagem aberta: Arquiteta (triagem)')
  igual(papelAtual({ estado: 'spec', triagemAberta: true }), { papel: 'po' }, 'a triagem aberta só conta em executando')
  igual(papelAtual({ estado: 'qa' }), { papel: 'qa' }, 'qa: QA')
  igual(papelAtual({ estado: 'revisao' }), { papel: 'arquiteta', momento: 'fechamento' }, 'revisao: Arquiteta (fechamento)')
  // FLUXO-V3 (30/10): em `revisao` com a revisão do código aberta, a Arquiteta está no momento `revisao` (o review antes da publicação).
  igual(papelAtual({ estado: 'revisao', revisaoDoCodigoAberta: true }), { papel: 'arquiteta', momento: 'revisao' }, 'revisao com revisaoDoCodigoAberta: Arquiteta (revisao)')
  igual(papelAtual({ estado: 'executando', revisaoDoCodigoAberta: true }), { papel: 'techlead' }, 'revisaoDoCodigoAberta só conta em revisao')
  igual(papelAtual({ estado: 'aguardando-merge' }), { papel: 'arquiteta', momento: 'fechamento' }, 'aguardando-merge: Arquiteta (fechamento)')
  for (const modo of ['consulta', 'exec-spec', 'exec-plan']) {
    igual(papelAtual({ estado: 'executando', modo }), { papel: 'arquiteta' }, `modo ${modo} (mesmo em executando): Arquiteta sem momento`)
    igual(papelAtual({ modo }), { papel: 'arquiteta' }, `modo ${modo} sem atividade: Arquiteta sem momento`)
  }
  igual(papelAtual({ estado: 'spec', legado: true }), { papel: 'arquiteta' }, 'atividade legada em spec: Arquiteta sem momento')
  igual(papelAtual({ estado: 'executando', legado: true }), { papel: 'arquiteta' }, 'atividade legada em executando: Arquiteta sem momento (não techlead)')
  igual(papelAtual({ estado: 'recebida', legado: true }), { papel: 'po' }, 'a casca recebida não é legada: ainda é o começo')
  igual(papelAtual({ estado: 'estado-do-futuro' }), { papel: 'arquiteta' }, 'estado desconhecido: o degrau seguro é a Arquiteta')

  // O módulo puro não importa `atividades.ts`, então a regra de "sem PO" é uma cópia de `gateUnico`: conferida em todas as combinações.
  const tipos = [...TIPOS_ATIVIDADE, undefined]
  const portes = [...PORTES_ATIVIDADE, undefined]
  let divergiu = null
  for (const tipo of tipos) for (const porte of portes) if (semPoPeloPerfil({ tipo, porte }) !== gateUnico({ tipo, porte })) divergiu = `${tipo}/${porte}`
  ok(divergiu === null, `semPoPeloPerfil == gateUnico em todas as ${tipos.length * portes.length} combinações de tipo e porte${divergiu ? ` (divergiu em ${divergiu})` : ''}`)
  igual([...estado.TIPOS_DA_SPEC], [...TIPOS_ATIVIDADE], 'os tipos da SPEC (estado.ts) são os de atividades.ts')
  igual([...estado.PORTES_DA_SPEC], [...PORTES_ATIVIDADE], 'os portes da SPEC (estado.ts) são os de atividades.ts')

  // Ferramentas: exatamente a tabela do §4.
  igual(
    FERRAMENTAS_POR_PAPEL.po,
    // Bloco 4 (item 16): o discovery da PO é pela experiência — ganhou ver_tela e chamar_api (esta só de leitura: GET/HEAD).
    ['estado_da_atividade', 'iniciar_atividade', 'assumir_atividade', 'observar_projeto', 'ver_tela', 'chamar_api', 'ler_legado', 'escrever_spec', 'registrar_atividade', 'perguntar_ao_jean', 'anotar_no_caderno', 'aprovar_spec', 'cancelar_atividade'],
    'ferramentas da PO'
  )
  igual(
    FERRAMENTAS_POR_PAPEL['arquiteta-plano'],
    ['estado_da_atividade', 'observar_projeto', 'procurar_consumidores', 'consultar_ambiente', 'ler_legado', 'chamar_api', 'simular_guarda', 'definir_fases', 'ajustar_plano', 'aprovar_plano', 'perguntar_ao_jean', 'anotar_no_caderno', 'registrar_atividade', 'cancelar_atividade'],
    'ferramentas da Arquiteta no plano'
  )
  igual(
    FERRAMENTAS_POR_PAPEL['arquiteta-triagem'],
    ['estado_da_atividade', 'observar_projeto', 'perguntar_ao_jean', 'responder_triagem', 'anotar_no_caderno', 'registrar_atividade'],
    'ferramentas da Arquiteta na triagem'
  )
  igual(
    FERRAMENTAS_POR_PAPEL['arquiteta-revisao'],
    // FLUXO-V3 (30/10): o review do código antes da publicação — review final, correções, pendências e a liberação; nada de consolidar/concluir.
    ['estado_da_atividade', 'observar_projeto', 'revisar_mudanca', 'acrescentar_fase', 'liberar_publicacao', 'registrar_pendencias', 'registrar_prova', 'pedir_rodada_extra_da_qa', 'perguntar_ao_jean', 'anotar_no_caderno', 'registrar_atividade', 'cancelar_atividade'],
    'ferramentas da Arquiteta na revisão (FLUXO-V3)'
  )
  const fech = FERRAMENTAS_POR_PAPEL['arquiteta-fechamento']
  ok(
    ['estado_da_atividade', 'observar_projeto', 'revisar_mudanca', 'acrescentar_fase', 'registrar_pendencias', 'consolidar', 'corrigir_commit', 'publicar_no_ambiente', 'executar_no_ambiente', 'consultar_ambiente', 'perguntar_ao_jean', 'registrar_atividade', 'concluir_atividade', 'cancelar_atividade', 'assumir_atividade'].every((f) => fech.includes(f)),
    'ferramentas da Arquiteta no fechamento (as nomeadas do §4)'
  )
  ok(fech.includes(MARCADOR_INTEGRACOES) && !fech.includes('publicar_branch') && !fech.some((f) => f.startsWith('vercel')), 'o fechamento leva o marcador @integracoes no lugar de vercel_* e publicar_branch')
  igual(
    FERRAMENTAS_POR_PAPEL.techlead,
    // G.29 melhorias por agente, bloco 1b (decisão 8 do Jean, 27/10): o techlead ganhou `acrescentar_fase` (só com origem techlead, limites medidos).
    // PENDENCIAS-V2 item 7 (28/10): `ver_tela` para conferir que a tela subiu antes de entregar à QA (a prova de critério segue da QA).
    // Decisão do Jean depois da rodada 0 (28/10): `decidir_teste` — o techlead decide o teste da fase antes de o dev escrever.
    ['estado_da_atividade', 'executar_fase', 'executar_fases', 'decidir_teste', 'ler_diff_da_fase', 'julgar_fase', 'anotar_no_caderno', 'reabrir_fase', 'acrescentar_fase', 'registrar_evidencia', 'registrar_achado', 'pedir_triagem', 'entregar_para_qa', 'classificar_reprovacao', 'entregar_para_revisao', 'observar_projeto', 'executar_no_ambiente', 'consultar_ambiente', 'enviar_ao_ambiente', 'publicar_codigo', 'publicar_no_ambiente', 'republicar_no_ambiente', 'subir_preview', 'ver_tela', 'chamar_api', 'simular_guarda', 'registrar_atividade'],
    'ferramentas do techlead'
  )
  igual(
    FERRAMENTAS_POR_PAPEL.qa,
    // Bloco 5 (item 20): a QA ganhou ver_tela (explorar sem roteiro) e dados_de_teste (massa no ambiente de teste da ficha).
    ['estado_da_atividade', 'testar_na_tela', 'ver_tela', 'chamar_api', 'dados_de_teste', 'ler_tela_no_codigo', 'subir_preview', 'consultar_ambiente', 'registrar_atividade', 'entregar_veredito_qa'],
    'ferramentas da QA'
  )
  ok(!FERRAMENTAS_POR_PAPEL.techlead.includes('perguntar_ao_jean') && !FERRAMENTAS_POR_PAPEL.techlead.includes('concluir_atividade'), 'o techlead não pergunta ao Jean nem conclui')
  ok(!FERRAMENTAS_POR_PAPEL.po.some((f) => /executar|publicar|vercel|ambiente/.test(f)), 'a PO não tem execução, ambiente nem publicação')
  ok(ferramentasDoPapel('arquiteta', 'plano', { comPo: true }).every((f) => f !== 'iniciar_atividade' && f !== 'aprovar_spec'), 'com PO, a Arquiteta do plano não vê iniciar_atividade nem aprovar_spec')
  ok(ferramentasDoPapel('arquiteta', 'plano', { comPo: false }).includes('iniciar_atividade') && ferramentasDoPapel('arquiteta', 'plano', { comPo: false }).includes('aprovar_spec'), 'sem PO, a Arquiteta do plano também abre a atividade e pede o ok da SPEC')
  ok(!ferramentasDoPapel('arquiteta', 'triagem', { comPo: false }).includes('iniciar_atividade'), 'a exceção sem PO é só do momento do plano')
  igual([...ATORES], ['po', 'arquiteta', 'techlead', 'executor', 'revisor', 'observador', 'qa', 'jean'], 'os atores do JSONL')
}

// =============================================================================
console.log('\n(b) modeloDoPapel — a régua por momento (item 18, 28/10)')
// =============================================================================
{
  const { modeloDoPapel, escolherModeloDoPapel, ehHaiku, MODELO_PADRAO_TECHLEAD, MODELO_PADRAO_QA } = papeis
  const OPUS = 'claude-opus-5-5'
  const HAIKU = 'claude-haiku-5-5'
  const SONNET = 'claude-sonnet-5-5'
  // Os padrões: PO, plano e fechamento em Opus; triagem em Haiku; techlead e QA em Sonnet (decisões do Jean depois da rodada 0, 28/10).
  igual(modeloDoPapel('po', undefined, undefined, {}), OPUS, 'PO sem argumento: Opus')
  igual(modeloDoPapel('arquiteta', 'plano', undefined, {}), OPUS, 'Arquiteta no plano: Opus')
  igual(modeloDoPapel('arquiteta', 'fechamento', undefined, {}), OPUS, 'Arquiteta no fechamento: Opus')
  igual(modeloDoPapel('arquiteta', 'triagem', undefined, {}), HAIKU, 'Arquiteta na triagem: Haiku')
  igual(modeloDoPapel('arquiteta', undefined, undefined, {}), OPUS, 'Arquiteta sem momento cai no plano: Opus')
  igual(modeloDoPapel('techlead', undefined, undefined, {}), SONNET, 'techlead sem variável: Sonnet (o piso)')
  igual(modeloDoPapel('qa', undefined, undefined, {}), HAIKU, 'QA sem variável e sem plano: Haiku 5.5 (08/11, o desenho do dev)')
  ok(MODELO_PADRAO_TECHLEAD === SONNET && MODELO_PADRAO_QA === HAIKU, 'MODELO_PADRAO_TECHLEAD é Sonnet e MODELO_PADRAO_QA é Haiku 5.5')
  // O capricho do Jean (modeloArg) vale para PO, plano e fechamento — e não para a triagem, nem para techlead e QA.
  igual(modeloDoPapel('arquiteta', 'plano', 'claude-opus-9', {}), 'claude-opus-9', 'plano usa o modelo do argumento (o capricho do Jean)')
  igual(modeloDoPapel('arquiteta', 'fechamento', 'claude-opus-9', {}), 'claude-opus-9', 'fechamento usa o modelo do argumento')
  igual(modeloDoPapel('po', undefined, 'claude-opus-9', { MIKOSHI_ARQUITETA_MODELO_EXECUCAO: 'x' }), 'claude-opus-9', 'a variável da execução não mexe na PO')
  igual(modeloDoPapel('arquiteta', 'triagem', OPUS, {}), HAIKU, 'triagem ignora o argumento (o vigia relança a triagem passando Opus)')
  // PENDENCIAS-V3 1.24 (AY) e 1.31 (BF): a triagem de ambiente/contrato é do modelo forte; formato e escopo ficam no Haiku.
  {
    const forte = (triagem, arg) => escolherModeloDoPapel('arquiteta', 'triagem', arg, {}, { triagem })
    igual(forte({ motivo: 'o campo X falha no teste', bloqueia: false, faseDeAmbiente: false }).modelo, HAIKU, 'triagem de rotina (nada de ambiente, não bloqueia): Haiku')
    ok(forte({ motivo: 'o campo X falha no teste', bloqueia: false }).porque === undefined, 'triagem de rotina: sem "porque"')
    ok(forte(null).modelo === HAIKU && forte(undefined).modelo === HAIKU, 'sem triagem lida (ponte velha, arquivo ilegível): Haiku de sempre')
    for (const motivo of ['git reset --hard no servidor', 'o build do Web não está no plano', 'homologação devolve 502', 'o contrato da rota /api/v1/produtos mudou', 'reload do php-fpm e opcache', 'a tabela cabmov_osn não tem a coluna', 'dist/ velho', 'erro 503 na publicação']) {
      const r = forte({ motivo, bloqueia: false })
      ok(r.modelo === OPUS && /ambiente ou contrato/.test(r.porque ?? ''), `motivo "${motivo}": Opus, com o porquê`)
    }
    ok(forte({ motivo: 'o digital do campo', bloqueia: false }).modelo === OPUS, 'a regex é frouxa de propósito ("digital" casa "git"): erra para o lado do Opus, que custa pouco, e não do Haiku, que errou duas vezes')
    ok(forte({ motivo: 'o campo X precisa de decisão', faseDeAmbiente: true }).modelo === OPUS && /fase citada é de ambiente/.test(forte({ motivo: 'x', faseDeAmbiente: true }).porque ?? ''), 'fase tipo ambiente (motivo neutro): Opus')
    ok(forte({ motivo: 'o campo X precisa de decisão', bloqueia: true }).modelo === OPUS && /bloqueia a execução/.test(forte({ motivo: 'x', bloqueia: true }).porque ?? ''), 'bloqueia: true (motivo neutro): Opus')
    igual(forte({ motivo: 'git', bloqueia: true }, 'claude-opus-9').modelo, 'claude-opus-9', 'o argumento do Jean vale para a triagem forte (como no plano); o Haiku não é herdado')
    igual(escolherModeloDoPapel('arquiteta', 'triagem', undefined, { MIKOSHI_MODELO_ARQUITETA_TRIAGEM: 'modelo-x' }, { triagem: { motivo: 'git', bloqueia: true } }).modelo, 'modelo-x', 'a variável da triagem vence a regra')
    igual(escolherModeloDoPapel('arquiteta', 'plano', undefined, {}, { triagem: { motivo: 'git', bloqueia: true } }).modelo, OPUS, 'a regra é só da triagem: o plano segue no que sempre foi')
    ok(papeis.porqueATriagemPedeOModeloForte({ motivo: 'x', bloqueia: false }) === null && papeis.RE_TRIAGEM_DE_AMBIENTE.test('API/V1') && papeis.RE_TRIAGEM_DE_AMBIENTE.test('erro 500') && !papeis.RE_TRIAGEM_DE_AMBIENTE.test('erro 5000'), 'porqueATriagemPedeOModeloForte e a regex (\\b50[0-9]\\b não casa 5000)')
  }
  igual(modeloDoPapel('techlead', undefined, 'claude-opus-9', {}), SONNET, 'techlead ignora o argumento')
  igual(modeloDoPapel('qa', undefined, 'claude-opus-9', {}), HAIKU, 'QA ignora o argumento')
  // O piso do techlead (decisão do Jean, 28/10): Haiku em MIKOSHI_MODELO_TECHLEAD ou na reserva vale Sonnet, com aviso dizendo qual variável foi ignorada.
  {
    const pelaVariavel = escolherModeloDoPapel('techlead', undefined, undefined, { MIKOSHI_MODELO_TECHLEAD: HAIKU })
    const pelaReserva = escolherModeloDoPapel('techlead', undefined, undefined, { MIKOSHI_ARQUITETA_MODELO_EXECUCAO: 'claude-haiku-5' })
    ok(pelaVariavel.modelo === SONNET && pelaVariavel.aviso?.includes(`MIKOSHI_MODELO_TECHLEAD=${HAIKU}`) && pelaVariavel.aviso.includes('no mínimo Sonnet'), 'MIKOSHI_MODELO_TECHLEAD=Haiku: Sonnet, com aviso que cita a variável')
    ok(pelaReserva.modelo === SONNET && pelaReserva.aviso?.includes('MIKOSHI_ARQUITETA_MODELO_EXECUCAO=claude-haiku-5'), 'MIKOSHI_ARQUITETA_MODELO_EXECUCAO=Haiku (qualquer versão): Sonnet, com aviso')
    ok(escolherModeloDoPapel('techlead', undefined, undefined, { MIKOSHI_MODELO_TECHLEAD: 'claude-opus-5-5' }).aviso === undefined && escolherModeloDoPapel('techlead', undefined, undefined, {}).aviso === undefined, 'sem Haiku, sem aviso')
    ok(ehHaiku('claude-haiku-5-5') && ehHaiku('Claude-Haiku-5') && !ehHaiku('claude-sonnet-5-5') && !ehHaiku(null), 'ehHaiku: qualquer versão de Haiku, e só ela')
  }
  // A QA: a variável manda quando existe; sem ela, o que o plano escolheu (plano.json.qa.modelo); sem os dois, a reserva e depois Sonnet.
  igual(modeloDoPapel('qa', undefined, undefined, {}, { modeloDaQa: HAIKU }), HAIKU, 'QA com o modelo do plano (Haiku, provas simples): Haiku')
  igual(modeloDoPapel('qa', undefined, undefined, { MIKOSHI_MODELO_QA: 'modelo-x' }, { modeloDaQa: HAIKU }), 'modelo-x', 'QA: a variável vence o plano')
  igual(modeloDoPapel('qa', undefined, undefined, { MIKOSHI_ARQUITETA_MODELO_EXECUCAO: 'claude-sonnet-9' }, { modeloDaQa: HAIKU }), HAIKU, 'QA: o plano vence a reserva')
  igual(modeloDoPapel('qa', undefined, undefined, {}, { modeloDaQa: '  ' }), HAIKU, 'QA: plano com modelo vazio cai no padrão')
  igual(modeloDoPapel('techlead', undefined, undefined, {}, { modeloDaQa: HAIKU }), SONNET, 'o modelo da QA do plano não mexe no techlead')
  // A variável de cada perna, na ordem do item 18.
  const porVariavel = [
    ['MIKOSHI_MODELO_PO', 'po', undefined],
    ['MIKOSHI_MODELO_ARQUITETA_PLANO', 'arquiteta', 'plano'],
    ['MIKOSHI_MODELO_ARQUITETA_TRIAGEM', 'arquiteta', 'triagem'],
    ['MIKOSHI_MODELO_ARQUITETA_FECHAMENTO', 'arquiteta', 'fechamento'],
    ['MIKOSHI_MODELO_TECHLEAD', 'techlead', undefined],
    ['MIKOSHI_MODELO_QA', 'qa', undefined]
  ]
  for (const [variavel, papel, momento] of porVariavel) {
    igual(modeloDoPapel(papel, momento, 'claude-opus-9', { [variavel]: 'modelo-x' }), 'modelo-x', variavel + ' muda o modelo da perna (e vence o argumento)')
    // E só ela: as outras cinco pernas seguem no padrão.
    const outras = porVariavel.filter(([v]) => v !== variavel).map(([, p, m]) => modeloDoPapel(p, m, undefined, { [variavel]: 'modelo-x' }))
    ok(outras.every((m) => m !== 'modelo-x'), variavel + ' não mexe nas outras pernas')
  }
  igual(modeloDoPapel('arquiteta', 'triagem', undefined, { MIKOSHI_MODELO_ARQUITETA_TRIAGEM: 'claude-opus-5-5' }), OPUS, 'a variável da triagem devolve a triagem ao Opus')
  igual(modeloDoPapel('po', undefined, undefined, { MIKOSHI_MODELO_PO: '  ' }), OPUS, 'variável só com espaços cai no padrão')
  // MIKOSHI_ARQUITETA_MODELO_EXECUCAO continua valendo como reserva do techlead e da QA (quando a específica não existe).
  igual(modeloDoPapel('techlead', undefined, 'claude-opus-5-5', { MIKOSHI_ARQUITETA_MODELO_EXECUCAO: 'claude-sonnet-9' }), 'claude-sonnet-9', 'techlead com MIKOSHI_ARQUITETA_MODELO_EXECUCAO')
  igual(modeloDoPapel('qa', undefined, 'claude-opus-5-5', { MIKOSHI_ARQUITETA_MODELO_EXECUCAO: 'claude-sonnet-9' }), 'claude-sonnet-9', 'QA com MIKOSHI_ARQUITETA_MODELO_EXECUCAO')
  igual(modeloDoPapel('techlead', undefined, undefined, { MIKOSHI_ARQUITETA_MODELO_EXECUCAO: 'claude-sonnet-9', MIKOSHI_MODELO_TECHLEAD: 'claude-opus-5-5' }), OPUS, 'a específica vence a reserva')
  igual(modeloDoPapel('techlead', undefined, undefined, { MIKOSHI_ARQUITETA_MODELO_EXECUCAO: '' }), SONNET, 'variável de execução vazia cai no padrão (Sonnet)')
  ok(papeis.chaveDeModelo('arquiteta', 'fechamento') === 'arquiteta-fechamento' && papeis.chaveDeModelo('qa') === 'qa' && papeis.chaveDeModelo('arquiteta') === 'arquiteta-plano', 'chaveDeModelo: seis degraus')
}

// =============================================================================
console.log('\n(c1) spec → plano com PO; spec → aguardando-ok sem PO')
// =============================================================================
{
  const { svc } = abrirComPo('com-po')
  let a = svc.obterAtiva()
  ok(a.estado === 'spec' && a.comPo === true, 'iniciar + definirPerfil(desenvolvimento, medio): estado spec, comPo true')
  ok(a.agente === undefined, 'iniciar NÃO grava agente (ele é da ponte)')
  ok(papeis.papelAtual({ estado: a.estado, perfil: a, legado: ehLegada(a) }).papel === 'po', 'e papelAtual dessa atividade é a PO')
  const r = svc.aprovarSpec('pode seguir')
  a = svc.obterAtiva()
  ok(r.ok && a.estado === 'plano', `aprovarSpec com PO leva a "plano" (${r.mensagem})`)
  ok(a.specAprovadaEm && !a.agente, 'o ok fica gravado e aprovarSpec não grava agente')
  ok(svc.impedimentoParaOkSpec()?.includes('já foi aprovada'), `pedir o ok de novo em "plano" diz "já aprovada", não "estado errado" (${svc.impedimentoParaOkSpec()})`)
  ok(papeis.papelAtual({ estado: a.estado, perfil: a }).momento === 'plano', 'em "plano", papelAtual é a Arquiteta no plano')
  planejar(svc)
  a = svc.obterAtiva()
  ok(a.estado === 'aguardando-ok', 'definirFases a partir de "plano" leva a aguardando-ok')
  ok(a.qa?.exigida === true && a.qa.rodada === 0 && a.qa.motivo.includes('tela'), 'a decisão de QA do plano fica em atividade.qa (rodada 0)')
  const checklist = readFileSync(join(a.pasta, 'PLAN.md'), 'utf8')
  ok(!checklist.includes('como provar'), 'sem comoProvar o PLAN.md não ganha linha nova')

  // renomear branch é "antes do ok do plano": plano também vale
  const { svc: s2 } = abrirComPo('renomeia')
  s2.aprovarSpec('')
  ok(s2.renomearBranch('feature/x').ok, 'renomearBranch aceita o estado "plano"')

  // fusão: o ok vem junto do gate do plano, a atividade já está em aguardando-ok — não volta para "plano"
  const { svc: s3 } = novoServico('fusao')
  s3.iniciar('Um critério só', 'Pequeno ajuste de tela.')
  s3.definirPerfil('desenvolvimento', 'medio')
  s3.registrar('SPEC', '### Como saber que ficou certo\n\n- C1: quando abro a tela, vejo o ajuste\n')
  const plano = s3.definirFases([{ nome: 'Ajuste', instrucao: 'ajuste a tela', teste: 'a tela mostra o ajuste', atende: ['C1'] }], 'rodar o teste da tela', 'a tela mostra o ajuste pedido', true, 'testes da área')
  ok(plano.ok && s3.obterAtiva().estado === 'aguardando-ok', `plano com spec_trivial a partir de spec: ${plano.mensagem.slice(0, 60)}…`)
  s3.aprovarSpec('', true)
  ok(s3.obterAtiva().estado === 'aguardando-ok', 'aprovarSpec fundida (gate do plano) não muda o estado')

  // 14/11 (ponto 3, mudança 4): critério revisto em "plano" não derruba mais o ok — fica marcado para o cartão do plano
  const { svc: s4 } = abrirComPo('ok-cai')
  s4.aprovarSpec('')
  ok(s4.obterAtiva().estado === 'plano', 'preparo: em plano')
  const rr = s4.registrar('SPEC — revisão', '### Como saber que ficou certo (revisão)\n\n- C3: quando exporto, o arquivo sai\n')
  const depois = s4.obterAtiva()
  ok(rr.mensagem.includes('cartão do plano') && depois.estado === 'plano' && !!depois.specAprovadaEm && !!depois.criteriosRevistosEm, 'critério novo em "plano" mantém o ok e fica marcado para o cartão do plano')

  // sem PO: estado fica em spec até definirFases, como sempre foi
  for (const [tipo, porte] of [['desenvolvimento', 'pequeno'], ['verificacao', 'medio'], ['documentacao', 'grande'], ['investigacao', 'pequeno']]) {
    const { svc: s } = novoServico(`sem-po-${tipo}`)
    s.iniciar('Coisa', 'Fazer a coisa.')
    ok(s.obterAtiva().comPo === true, `${tipo}/${porte}: antes do perfil o provisório é "com PO"`)
    s.definirPerfil(tipo, porte)
    s.registrar('SPEC', '### Como saber que ficou certo\n\n- C1: quando faço a coisa, ela está feita\n')
    const a0 = s.obterAtiva()
    ok(a0.comPo === false, `${tipo}/${porte}: definirPerfil recalcula comPo = false`)
    ok(papeis.papelAtual({ estado: 'spec', perfil: a0 }).papel === 'arquiteta', `${tipo}/${porte}: papelAtual é a Arquiteta no plano`)
    s.aprovarSpec('')
    ok(s.obterAtiva().estado === 'spec', `${tipo}/${porte}: aprovarSpec sem PO deixa em "spec"`)
    const d = s.definirFases([{ nome: 'Fazer', instrucao: 'faça a coisa', teste: 'a coisa está feita', atende: ['C1'] }], 'rodar o teste da coisa', 'a coisa está feita e verificada', false, 'testes da área')
    ok(d.ok && s.obterAtiva().estado === 'aguardando-ok', `${tipo}/${porte}: definirFases vai direto a aguardando-ok`)
  }
  // consistência de comPo com papelAtual em todas as combinações
  let diverg = null
  for (const tipo of TIPOS_ATIVIDADE) for (const porte of PORTES_ATIVIDADE) {
    const { svc: s } = novoServico('consistencia')
    s.iniciar('Coisa', 'Fazer a coisa.')
    s.definirPerfil(tipo, porte)
    const a1 = s.obterAtiva()
    if ((a1.comPo === true) !== (papeis.papelAtual({ estado: 'spec', perfil: a1 }).papel === 'po')) diverg = `${tipo}/${porte}`
  }
  ok(diverg === null, `comPo gravado == (papelAtual em spec é a PO) em todas as combinações${diverg ? ` (divergiu em ${diverg})` : ''}`)

  // exec-spec: a SPEC é do Jean, sem PO e sem gate
  const { svc: s5 } = novoServico('exec-spec')
  s5.iniciar('Spec pronta', 'A SPEC veio do Jean.', undefined, undefined, 'exec-spec')
  ok(s5.obterAtiva().comPo === false, 'atividade de /exec-spec: comPo false')
  s5.definirPerfil('desenvolvimento', 'grande')
  ok(s5.obterAtiva().comPo === false, 'e definirPerfil não a transforma em atividade com PO')

  // registrada assumida: comPo vem do perfil
  for (const [porte, esperado] of [['medio', true], ['pequeno', false]]) {
    const { svc: s, home: h } = novoServico(`registrada-${porte}`)
    const slug = `registrada-${porte}-2026-10-27-x`
    const pasta = join(h, 'atividades', slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: s.opts.projeto.apelido, slug, titulo: 'Registrada', objetivo: 'achado', estado: 'registrada', fases: [], criadaEm: new Date().toISOString(), custoFasesUsd: 0, pasta, tipo: 'desenvolvimento', porte }), 'utf8')
    const r = s.assumir(slug)
    ok(r.ok && s.obterAtiva().comPo === esperado && s.obterAtiva().estado === 'spec', `assumir registrada de porte ${porte}: comPo ${esperado}`)
  }
}

// =============================================================================
console.log('\n(c2) executando → qa; o trânsito protegido; conclusão recusada com agente')
// =============================================================================
{
  const { svc } = abrirComPo('para-qa')
  svc.aprovarSpec('')
  planejar(svc)
  svc.aprovarPlano()
  const cedo = svc.entregarParaQa()
  ok(!cedo.ok && cedo.mensagem.includes('fase 1'), `entregar com fase pendente: recusado (${cedo.mensagem.slice(0, 70)}…)`)
  fecharFaseOk(svc, 1)
  svc.marcarFaseEmCurso(2, 'em andamento')
  ok(!svc.entregarParaQa().ok && svc.entregarParaQa().mensagem.includes('em curso'), 'entregar com fase em curso: recusado')
  svc.registrarObservacao()
  svc.marcarFase(2, 'ok', 'evidência', 'nada')

  svc.definirAgente('techlead')
  ok(svc.obterAtiva().agente === 'techlead', 'definirAgente grava o papel')
  const imp = svc.impedimentoParaConcluir('nada a commitar')
  ok(imp && imp.includes('entregar_para_qa'), `concluir recusado em "executando" com agente: ${imp?.slice(0, 80)}…`)
  ok(!svc.concluir('r', 'nada a commitar', 'nada').ok, 'concluir() também recusa (não só o impedimento)')

  const e = svc.entregarParaQa()
  const a = svc.obterAtiva()
  ok(e.ok && e.destino === 'qa' && a.estado === 'qa' && a.agente === 'qa' && e.rodada === 1, `entregarParaQa com QA exigida: estado qa, agente qa, rodada 1 (${e.mensagem})`)
  ok(papeis.papelAtual({ estado: a.estado, perfil: a }).papel === 'qa', 'papelAtual em qa é a QA')
  const imp2 = svc.impedimentoParaConcluir('nada a commitar')
  ok(imp2 && imp2.includes('QA ainda não deu'), `concluir recusado em "qa" com agente: ${imp2?.slice(0, 70)}…`)
  ok(!svc.entregarParaQa().ok, 'entregar de novo (já em qa): recusado')
  const errada = svc.acrescentarFases([{ nome: 'X', instrucao: 'x', teste: 'x', atende: ['C1'], origem: 'review' }], 'tentativa de acrescentar por fora do veredito')
  ok(!errada.ok && errada.mensagem.includes('origem "qa"') && svc.obterAtiva().estado === 'qa', 'em qa, acrescentar fase com origem review é recusado (quem devolve da QA é o veredito)')
}
{
  // FLUXO-V3 (30/10): com fase de PUBLICAÇÃO no plano, o review do código vem antes de publicar — executando → revisao (entregarParaRevisao),
  // a correção do review entra sem devolver a bola, liberarPublicacao devolve, e só então entregarParaQa.
  console.log('\n(c-v3) revisão do código antes da publicação: entregarParaRevisao → review final → correção → liberarPublicacao → entregarParaQa')
  const { svc } = abrirComPo('revisao-antes')
  svc.aprovarSpec('ok')
  const fasesComPublicacao = [...FASES, { nome: 'Publicar em homologação', instrucao: 'publicar a build em homologação pela receita da ficha (troca de pastas)', teste: 'o /versao responde a versão nova', atende: ['C1'], tipo: 'ambiente' }]
  const plano = svc.definirFases(fasesComPublicacao, 'rodar os testes da área', 'a lista aparece e a API devolve cinco itens', false, 'testes da área', { exigida: true, motivo: 'C1 e C2 se provam por tela e API' })
  ok(plano.ok, `plano com fase de publicação gravado (${plano.mensagem.slice(0, 60)}…)`)
  svc.aprovarPlano()
  svc.definirAgente('techlead')
  ok(!svc.entregarParaRevisao().ok && svc.entregarParaRevisao().mensagem.includes('fase 1'), 'entregarParaRevisao com fase de código pendente: recusado, cita a fase')
  fecharFaseOk(svc, 1)
  fecharFaseOk(svc, 2)
  const cedo = svc.entregarParaQa()
  ok(!cedo.ok && cedo.mensagem.includes('entregar_para_revisao') && cedo.mensagem.includes('fase de publicação (3)'), `entregarParaQa antes do review, com fase de publicação: recusado e manda à revisão (${cedo.mensagem.slice(0, 80)}…)`)
  const imp = svc.impedimentoParaConcluir('nada')
  ok(imp && imp.includes('fase 3'), 'impedimentoParaConcluir em executando: a fase de ambiente pendente barra antes de qualquer outra régua')
  const er = svc.entregarParaRevisao()
  let a = svc.obterAtiva()
  ok(er.ok && a.estado === 'revisao' && a.agente === 'arquiteta' && !!a.revisaoDoCodigo?.entregueEm && !a.revisaoDoCodigo.liberadaEm && er.mensagem.includes('fase de ambiente 3'), `entregarParaRevisao: executando → revisao, revisaoDoCodigo gravado (${er.mensagem.slice(0, 70)}…)`)
  igual(papeis.papelAtual({ estado: a.estado, revisaoDoCodigoAberta: !!a.revisaoDoCodigo && !a.revisaoDoCodigo.liberadaEm }), { papel: 'arquiteta', momento: 'revisao' }, 'papelAtual: Arquiteta no momento revisao')
  const semReview = svc.liberarPublicacao()
  ok(!semReview.ok && semReview.mensagem.includes('revisar_mudanca'), 'liberarPublicacao sem review final: recusado, pede o review')
  svc.registrarReview('final', undefined, '- [corrige] feature.txt:1 falta o cabeçalho\nComo olhei: git diff.')
  const corr = svc.acrescentarFases([{ nome: 'Corrigir o cabeçalho', instrucao: 'ponha o cabeçalho', teste: 'o cabeçalho existe', atende: ['C1'], origem: 'review' }], 'o review pediu')
  a = svc.obterAtiva()
  ok(corr.ok && a.estado === 'revisao' && a.agente === 'arquiteta' && corr.mensagem.includes('liberar_publicacao'), `correção do review na revisão NÃO devolve a bola: segue em revisao (${corr.mensagem.slice(0, 90)}…)`)
  // BN (AVALIACAO-FECHAMENTO-REIN): a correção vira dependência da publicação — "a 8 e a 6 podem rodar juntas" não acontece mais.
  ok(igualJson(a.fases.find((f) => f.numero === 3)?.depende, [4]) && corr.mensagem.includes('passou a depender de 4'), `(BN) a fase de ambiente 3 passou a depender da correção 4 (${corr.mensagem.slice(-160)})`)
  const lib = svc.liberarPublicacao()
  a = svc.obterAtiva()
  ok(lib.ok && a.estado === 'executando' && a.agente === 'techlead' && !!a.revisaoDoCodigo.liberadaEm && lib.mensagem.includes('fases 4') && lib.mensagem.includes('fase de ambiente 3'), `liberarPublicacao: revisao → executando, cita a correção (4) e a fase de ambiente (3) (${lib.mensagem.slice(0, 90)}…)`)
  ok(!svc.liberarPublicacao().ok, 'liberar de novo: recusado')
  const publicarCedo = svc.podeExecutarFase(3)
  ok(!publicarCedo.ok && publicarCedo.mensagem.includes('depende de 4'), `(BN) a publicação não começa antes da correção: ${publicarCedo.mensagem.slice(0, 80)}`)
  ok(!svc.entregarParaRevisao().ok && svc.entregarParaRevisao().mensagem.includes('um review final por atividade'), 'entregarParaRevisao de novo: recusado (um review final por atividade)')
  fecharFaseOk(svc, 4)
  const aindaPendente = svc.entregarParaQa()
  ok(!aindaPendente.ok && aindaPendente.mensagem.includes('fase 3'), 'entregarParaQa com a fase de ambiente pendente (depois da liberação): recusa de sempre, cita a fase 3')
  fecharFaseOk(svc, 3)
  const eq = svc.entregarParaQa()
  ok(eq.ok && eq.destino === 'qa' && svc.obterAtiva().estado === 'qa', `entregarParaQa depois da publicação: vai à QA (${eq.mensagem.slice(0, 60)}…)`)
  // Sem fase de publicação, nada muda: entregarParaRevisao é recusado e a entrega é direta.
  const semPub = ateAsFasesOk('sem-publicacao')
  const rec = semPub.svc.entregarParaRevisao()
  ok(!rec.ok && rec.mensagem.includes('não tem fase de publicação'), 'plano sem fase de publicação: entregarParaRevisao recusado (a entrega é entregar_para_qa)')
}
{
  // sem QA exigida, a entrega vai direto ao fechamento
  const { svc } = abrirComPo('sem-qa')
  svc.aprovarSpec('')
  planejar(svc, { exigida: false, motivo: 'só código, sem tela nem API' })
  svc.aprovarPlano()
  fecharFaseOk(svc, 1)
  fecharFaseOk(svc, 2)
  const e = svc.entregarParaQa()
  ok(e.ok && e.destino === 'revisao' && svc.obterAtiva().estado === 'revisao' && svc.obterAtiva().agente === 'arquiteta', `qa.exigida false: executando → revisao (${e.mensagem.slice(0, 60)}…)`)
  const semMotivo = abrirComPo('sem-motivo')
  semMotivo.svc.aprovarSpec('')
  const r = semMotivo.svc.definirFases(FASES, 'rodar os testes da área', 'a lista aparece e a API devolve cinco itens', false, 'testes da área', { exigida: false })
  ok(!r.ok && r.mensagem.includes('qa.motivo'), 'definirFases com qa.exigida false e sem motivo: recusado')
}

{
  // BO (AVALIACAO-FECHAMENTO-REIN, 30/10): a QA reprovou C9/C10 porque a OS 17 não tinha linha em temp_osn (dado de ambiente). Só a
  // fase de publicação atendia os critérios, e ela não tem repositório: o veredito não conseguia abrir correção e a QA ficou presa.
  console.log('\n(BO, 14/11) reprovado sem fase de código que atenda o critério, em projeto de vários repositórios: o techlead classifica')
  const home = mkdtempSync(join(dir, 'home-'))
  const pastaProjeto = join(dir, `projeto-bo-${Math.random().toString(36).slice(2, 8)}`)
  mkdirSync(join(pastaProjeto, '.IA'), { recursive: true })
  const repositorios = [
    { nome: 'Api', pasta: join(pastaProjeto, 'Api') },
    { nome: 'Web', pasta: join(pastaProjeto, 'Web') }
  ]
  const svc = new AtividadeService({ home, projeto: { apelido: 'bo', pasta: pastaProjeto, repositorios }, aoMudar: () => {} })
  svc.iniciar('Lista de itens', 'Mostrar a lista de itens na tela e na API.')
  svc.definirPerfil('desenvolvimento', 'medio')
  svc.registrar('SPEC', SPEC_COM_DOIS_CRITERIOS)
  svc.aprovarSpec('ok')
  const fases = [
    { nome: 'API da lista', instrucao: 'exponha a API da lista', teste: 'a API devolve cinco itens', atende: ['C2'], repositorio: 'Api' },
    { nome: 'Publicar em homologação', instrucao: 'publicar pela receita da ficha', teste: 'o /versao responde', atende: ['C1'], tipo: 'ambiente', depende: [1] }
  ]
  const plano = svc.definirFases(fases, 'rodar os testes da área', 'a lista aparece', false, 'testes da área', { exigida: true, motivo: 'C1 por tela' })
  ok(plano.ok, `(BO) plano multi-repo com publicação (${plano.mensagem.slice(0, 60)}…)`)
  svc.aprovarPlano()
  svc.definirAgente('techlead')
  fecharFaseOk(svc, 1)
  svc.entregarParaRevisao()
  svc.registrarReview('final', undefined, 'Nada a apontar.\nComo olhei: git diff.')
  const lib = svc.liberarPublicacao()
  fecharFaseOk(svc, 2)
  const eq = svc.entregarParaQa()
  ok(lib.ok && eq.ok && svc.obterAtiva().estado === 'qa', `(BO) chegou à QA (${eq.mensagem.slice(0, 60)}…)`)
  const r = svc.registrarVereditoQa({
    veredito: 'reprovado',
    criterios: [
      { id: 'C1', resultado: 'falhou', como: 'abri a OS 17', oQueVi: '503 O.S não encontrada', esperava: 'a lista' },
      { id: 'C2', resultado: 'passou', prova: 'provas/qa/c2/' }
    ]
  })
  const a = svc.obterAtiva()
  ok(r.ok && r.aClassificar?.join() === 'C1' && a.estado === 'executando' && a.agente === 'techlead', `(BO) reprovado: volta ao techlead, para classificar (${r.mensagem.slice(0, 90)}…)`)
  ok(a.qa.rodada === 1 && a.qa.ultimoVeredito === 'reprovado' && a.fases.length === 2 && a.qa.aClassificar?.criterios[0]?.oQueVi === '503 O.S não encontrada', '(BO) a rodada fica registrada, nenhuma fase aberta, e o que a QA viu fica para o techlead')
  ok(readFileSync(join(a.pasta, 'historico.md'), 'utf8').includes('O techlead classifica cada falha'), '(BO) o historico.md registra que a causa é do techlead')
  ok(!svc.entregarParaQa().ok, '(BO) sem a classificação, a entrega recusa')
  const semRepo = svc.classificarReprovacao([{ id: 'C1', causa: 'codigo', evidencia: 'a rota devolve 503 porque a OS 17 não existe em temp_osn' }])
  ok(!semRepo.ok && semRepo.mensagem.includes('repositorio'), `(BO) "codigo" sem fase dona e sem repositório: recusado (${semRepo.mensagem.slice(0, 80)}…)`)
  const curta = svc.classificarReprovacao([{ id: 'C1', causa: 'ambiente', evidencia: 'ambiente' }])
  ok(!curta.ok && curta.mensagem.includes('evidência'), '(BO) evidência curta: recusada (sem evidência a causa é palpite)')
  const amb = svc.classificarReprovacao([{ id: 'c1', causa: 'ambiente', evidencia: 'SELECT em temp_osn: a OS 17 não tem linha — o dado do ambiente, não o código' }])
  const b = svc.obterAtiva()
  ok(amb.ok && b.fases.length === 2 && b.qa.rodadasSemDefeito === 1 && !b.qa.aClassificar, `(BO) "ambiente": nenhuma fase, e a rodada não conta no teto das com defeito (${amb.mensagem.slice(0, 80)}…)`)
  ok(b.qa.classificacoes?.[0]?.causa === 'ambiente' && b.qa.classificacoes[0].id === 'C1', '(BO) a classificação fica gravada para a QA da rodada seguinte')
  ok(readFileSync(join(b.pasta, 'historico.md'), 'utf8').includes('classificada pelo techlead'), '(BO) o historico.md registra a classificação')
}

// =============================================================================
console.log('\n(04/11) rodada extra da QA e reload pendente')
// =============================================================================
{
  const { svc } = ateAsFasesOk('rodada-extra')
  svc.definirAgente('techlead')
  ok(!svc.liberarRodadaExtraDaQa('prova de tela que faltou nas duas rodadas').ok, 'rodada extra fora da revisão: recusada')
  svc.entregarParaQa()
  svc.registrarVereditoQa(reprovaC2)
  classificarComoCodigo(svc)
  fecharFaseOk(svc, 3)
  svc.entregarParaQa()
  svc.registrarVereditoQa(reprovaC2)
  classificarComoCodigo(svc)
  fecharFaseOk(svc, 4)
  const semRodada = svc.entregarParaQa()
  ok(semRodada.ok && semRodada.destino === 'revisao' && semRodada.mensagem.includes('pedir_rodada_extra_da_qa'), `gastas as duas: vai à revisão e aponta o caminho (${semRodada.mensagem.slice(0, 90)}…)`)
  const lib = svc.liberarRodadaExtraDaQa('as duas rodadas provaram o código anterior ao reload')
  const a = svc.obterAtiva()
  ok(lib.ok && a.estado === 'qa' && a.agente === 'qa' && a.qa.rodadasExtras === 1, `com o ok do Jean: volta à QA (${lib.mensagem})`)
  ok(!a.qa.ultimoVeredito, 'o veredito anterior não prende a rodada nova')
  const ap = svc.registrarVereditoQa(aprova)
  ok(ap.ok && ap.rodada === 3 && svc.obterAtiva().estado === 'revisao', `a terceira rodada vale (${ap.mensagem.slice(0, 70)}…)`)
  ok(readFileSync(join(a.pasta, 'historico.md'), 'utf8').includes('Rodada extra da QA liberada pelo Jean'), 'o historico.md registra quem liberou e o motivo')

  svc.marcarReloadPendente('homologacao', 'sudo systemctl reload php8.5-fpm')
  ok(svc.obterAtiva().reloadsPendentes?.homologacao === 'sudo systemctl reload php8.5-fpm', 'publicação com reload na receita fica pendente')
  svc.confirmarReload('teste05')
  ok(!!svc.obterAtiva().reloadsPendentes?.homologacao, 'o "Rodei" de outro ambiente não limpa')
  svc.confirmarReload('homologacao')
  ok(!svc.obterAtiva().reloadsPendentes, 'o "Rodei" limpa')
}

// =============================================================================
console.log('\n(c3) qa → executando (fase de correção origem qa) → qa → revisao')
// =============================================================================
let slugDoFluxo
{
  const { svc, home } = ateAsFasesOk('fluxo-qa')
  svc.definirAgente('techlead')
  slugDoFluxo = svc.obterAtiva().slug
  svc.entregarParaQa()

  const mal = svc.registrarVereditoQa({ veredito: 'aprovado', criterios: reprovaC2.criterios })
  ok(!mal.ok && svc.obterAtiva().estado === 'qa', 'aprovado com critério "falhou": recusado, nada muda')
  const mal2 = svc.registrarVereditoQa({ veredito: 'reprovado', criterios: aprova.criterios })
  ok(!mal2.ok, 'reprovado sem critério "falhou": recusado')

  const r = svc.registrarVereditoQa(reprovaC2)
  ok(r.ok && r.rodada === 1 && svc.obterAtiva().estado === 'executando' && svc.obterAtiva().agente === 'techlead', `reprovado: volta a executando com o techlead (${r.mensagem})`)
  ok(svc.obterAtiva().fases.length === 2 && !svc.podeExecutarFase(1).ok && svc.podeExecutarFase(1).mensagem.includes('classificar_reprovacao'), '14/11: nenhuma fase nasce do veredito, e nada roda antes da classificação')
  const cls = classificarComoCodigo(svc)
  const a = svc.obterAtiva()
  const fix = a.fases.find((f) => f.numero === 3)
  ok(fix && fix.origem === 'qa' && igualJson(fix.atende, ['C2']) && fix.estado === 'pendente' && !!fix.acrescentadaEm, 'fase 3 é a correção: origem qa, atende [C2], pendente, marcada como acrescentada')
  ok(fix?.instrucao?.startsWith('Corrigir o critério C2: lista vazia / esperava cinco itens. Causa no código, pelo techlead: o diff da fase'), `instrução da fase de correção: "${fix?.instrucao}"`)
  ok(fix?.comoProvar === 'GET /itens' && fix.teste.includes('cinco itens'), 'comoProvar vem do "como" da QA e o teste diz o esperado')
  ok(a.qa.rodada === 1 && a.qa.ultimoVeredito === 'reprovado' && a.qa.exigida === true, 'qa.rodada = 1, último veredito reprovado, exigida preservada')
  ok(!a.checkpointFases, 'a fase de correção da QA NÃO dispara o checkpoint de replanejamento')
  ok(cls.fasesDeCorrecao.join() === '3', 'o retorno da classificação diz quais fases nasceram')
  ok(readFileSync(join(a.pasta, 'PLAN.md'), 'utf8').includes('origem: qa'), 'o PLAN.md registra a origem da fase acrescentada')
  ok(readFileSync(join(a.pasta, 'historico.md'), 'utf8').includes('QA — rodada 1: reprovada'), 'o historico.md registra a rodada')
  ok(svc.podeExecutarFase(3).ok, 'a fase de correção pode rodar (a atividade está em executando)')

  fecharFaseOk(svc, 3)
  const e2 = svc.entregarParaQa()
  ok(e2.ok && e2.destino === 'qa' && e2.rodada === 2, `entregar de novo depois da correção: volta à QA, rodada 2 (${e2.mensagem.slice(0, 60)}…)`)
  const ap = svc.registrarVereditoQa(aprova)
  const b = svc.obterAtiva()
  ok(ap.ok && b.estado === 'revisao' && b.agente === 'arquiteta' && b.qa.rodada === 2 && b.qa.ultimoVeredito === 'aprovado', `aprovado: qa → revisao, rodada 2 (${ap.mensagem.slice(0, 70)}…)`)
  ok(papeis.papelAtual({ estado: b.estado, perfil: b }).momento === 'fechamento', 'em revisao, papelAtual é a Arquiteta do fechamento')
  ok(!svc.registrarVereditoQa(aprova).ok, 'veredito fora de qa: recusado')
  ok(svc.impedimentoParaConcluir('nada a commitar') === null, 'em revisao a atividade pode concluir')

  // revisao → executando por origem review; a QA já aprovou, então a entrega seguinte vai ao fechamento
  const semOrigemCerta = svc.acrescentarFases([{ nome: 'X', instrucao: 'x', teste: 'x', atende: ['C1'], origem: 'qa' }], 'o review achou algo no mesmo objetivo')
  ok(!semOrigemCerta.ok && semOrigemCerta.mensagem.includes('origem "review"'), 'em revisao, uma fase com origem qa é recusada')
  const rev = svc.acrescentarFases([{ nome: 'Ajuste do review', instrucao: 'ajuste a mensagem', teste: 'a mensagem está clara', atende: ['C1'] }], 'o review final achou uma mensagem confusa no mesmo fluxo')
  const c = svc.obterAtiva()
  const f4 = c.fases.find((f) => f.numero === 4)
  ok(rev.ok && c.estado === 'executando' && c.agente === 'techlead' && f4?.origem === 'review', `revisao + acrescentar_fase: volta a executando, origem review (${rev.mensagem.slice(0, 60)}…)`)
  ok(rev.mensagem.includes('voltou para "executando"'), 'a mensagem diz que a atividade voltou')
  fecharFaseOk(svc, 4)
  const e3 = svc.entregarParaQa()
  ok(e3.ok && e3.destino === 'revisao' && e3.mensagem.includes('já aprovou'), `depois da correção do review a QA não volta: executando → revisao (${e3.mensagem.slice(0, 80)}…)`)

  // o gate do merge
  const m = svc.marcarAguardandoMerge()
  ok(m.ok && svc.obterAtiva().estado === 'aguardando-merge', 'revisao → aguardando-merge')
  ok(svc.marcarAguardandoMerge().ok, 'marcar de novo é idempotente')
  ok(papeis.papelAtual({ estado: 'aguardando-merge' }).momento === 'fechamento', 'aguardando-merge ainda é a Arquiteta do fechamento')
  ok(svc.voltarDoMerge().ok && svc.obterAtiva().estado === 'revisao', 'merge recusado: aguardando-merge → revisao')
  svc.marcarAguardandoMerge()
  const fim = svc.concluir('Entregue.', 'commitado na branch', 'nada')
  ok(fim.ok, `concluir a partir de aguardando-merge: ${fim.mensagem.slice(0, 50)}…`)
  const arquivada = JSON.parse(readFileSync(join(home, 'backlog', slugDoFluxo, 'atividade.json'), 'utf8'))
  ok(arquivada.estado === 'concluida' && arquivada.qa.rodada === 2, 'a atividade arquivada tem estado concluida e a QA registrada')
  ok(!svc.marcarAguardandoMerge().ok, 'sem atividade ativa, nenhuma transição')
}
function igualJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

// =============================================================================
console.log('\n(c4) o teto de duas rodadas de QA; a terceira é recusada')
// =============================================================================
{
  ok(LIMITE_DE_RODADAS_DA_QA === 2, 'o teto é de duas rodadas')
  const { svc } = ateAsFasesOk('teto-qa')
  svc.definirAgente('techlead')
  svc.entregarParaQa()
  const r1 = svc.registrarVereditoQa(reprovaC2)
  classificarComoCodigo(svc)
  fecharFaseOk(svc, 3)
  const e2 = svc.entregarParaQa()
  ok(r1.ok && e2.destino === 'qa', 'rodada 1 reprovada, corrigida, volta à QA')
  // na rodada 2 falham os DOIS critérios: duas fases de correção, ainda sem checkpoint (já havia 1 acrescentada)
  const r2 = svc.registrarVereditoQa({
    veredito: 'reprovado',
    criterios: [
      { id: 'C1', resultado: 'falhou', oQueVi: 'tela em branco', esperava: 'a lista' },
      { id: 'C2', resultado: 'falhou', oQueVi: 'erro 500', esperava: 'cinco itens' }
    ]
  })
  const c2 = classificarComoCodigo(svc)
  const a = svc.obterAtiva()
  ok(r2.ok && r2.rodada === 2 && c2.fasesDeCorrecao.join() === '4,5' && a.estado === 'executando', `rodada 2 reprovada: duas fases de correção (${c2.fasesDeCorrecao}), sem pergunta de checkpoint`)
  ok(!a.checkpointFases?.pendente, 'nenhum checkpoint armado pelas fases da QA')
  fecharFaseOk(svc, 4)
  fecharFaseOk(svc, 5)
  const e3 = svc.entregarParaQa()
  ok(e3.ok && e3.destino === 'revisao' && e3.mensagem.includes('teto'), `depois de duas rodadas a entrega não volta à QA: vai ao fechamento, com o Jean (${e3.mensagem.slice(0, 80)}…)`)
  ok(svc.obterAtiva().estado === 'revisao' && svc.obterAtiva().qa.ultimoVeredito === 'reprovado', 'e o último veredito continua "reprovado" no estado (a Arquiteta lê o qa.json e pergunta)')

  // a terceira chamada de veredito, forçada: atividade em "qa" com rodada 2
  const { svc: s2 } = ateAsFasesOk('terceira-rodada')
  s2.definirAgente('techlead')
  s2.entregarParaQa()
  const caminho = join(s2.obterAtiva().pasta, 'atividade.json')
  const bruto = JSON.parse(readFileSync(caminho, 'utf8'))
  bruto.qa.rodada = 2
  writeFileSync(caminho, JSON.stringify(bruto), 'utf8')
  const t = s2.registrarVereditoQa(reprovaC2)
  const b = s2.obterAtiva()
  ok(!t.ok && t.precisaDoJean === true && t.mensagem.includes('outra só com o Jean') && t.mensagem.includes('pedir_rodada_extra_da_qa'), `terceira rodada recusada (${t.mensagem.slice(0, 80)}…)`)
  ok(b.estado === 'revisao' && b.agente === 'arquiteta' && b.fases.length === 2 && b.qa.rodada === 2, 'e a recusa não deixa a atividade presa: vai a revisao, sem fase nova, rodada intacta')
}

// =============================================================================
console.log('\n(c5) o checkpoint de replanejamento: vale para a triagem, não para a correção do review nem da QA')
// =============================================================================
{
  // Decisão 4 do Jean (27/10): correção dentro do escopo não volta a gate. A fase que o review final pede (`origem: review`) não conta
  // para o limite — o checkpoint é uma pergunta ao Jean e não se empilha sobre o fechamento.
  const { svc } = ateAsFasesOk('checkpoint-review')
  svc.definirAgente('techlead')
  svc.entregarParaQa()
  svc.registrarVereditoQa(aprova)
  // 2 fases aprovadas => cabem 2 acrescentadas; 3 de uma vez passariam do limite, mas são do review: entram, sem pergunta
  const tres = svc.acrescentarFases(
    [1, 2, 3].map((n) => ({ nome: `Ajuste ${n}`, instrucao: `ajuste ${n}`, teste: `ajuste ${n} feito`, atende: ['C1'] })),
    'o review final achou três ajustes no mesmo fluxo'
  )
  ok(tres.ok && !svc.obterAtiva().checkpointFases?.pendente, 'três fases de review de uma vez: aceitas, sem checkpoint')
  ok(svc.obterAtiva().fases.filter((f) => f.origem === 'review').length === 3 && svc.obterAtiva().estado === 'executando', 'as três têm origem review e a atividade volta a executando')
}
{
  // A triagem CONTINUA contando: mudar o escopo no meio da execução é o que o checkpoint vigia.
  const { svc } = ateAsFasesOk('checkpoint-triagem')
  const tres = svc.acrescentarFases(
    [1, 2, 3].map((n) => ({ nome: `Ajuste ${n}`, instrucao: `ajuste ${n}`, teste: `ajuste ${n} feito`, atende: ['C1'], origem: 'triagem' })),
    'a triagem decidiu três fases novas no mesmo fluxo'
  )
  ok(!tres.ok && tres.mensagem.includes('checkpoint de replanejamento'), 'três fases de triagem de uma vez: o checkpoint pergunta (nada foi acrescentado)')
  ok(svc.obterAtiva().estado === 'executando' && svc.obterAtiva().fases.length === 2, 'e a recusa não mexe no estado nem no plano')
}

// =============================================================================
console.log('\n(c6) triagem, sessões, custo por papel, pendências')
// =============================================================================
{
  const { svc } = ateAsFasesOk('triagem-contadores')
  ok(svc.abrirTriagem().ok, 'abrirTriagem em executando')
  let a = svc.obterAtiva()
  ok(a.triagens === 1 && a.agente === 'arquiteta' && a.estado === 'executando', 'abrirTriagem: triagens 1, agente arquiteta, estado segue executando')
  ok(papeis.papelAtual({ estado: a.estado, perfil: a, triagemAberta: true }).momento === 'triagem', 'com triagem aberta, papelAtual é a Arquiteta (triagem)')
  ok(svc.fecharTriagem().ok && svc.obterAtiva().agente === 'techlead' && svc.obterAtiva().triagens === 1, 'fecharTriagem devolve a bola ao techlead sem contar de novo')
  svc.abrirTriagem()
  ok(svc.obterAtiva().triagens === 2, 'a segunda triagem soma')

  svc.gravarSessaoDoPapel('techlead', 'sessao-tl-1')
  svc.gravarSessaoDoPapel('arquiteta', 'sessao-arq-1')
  svc.gravarSessaoDoPapel('techlead', 'sessao-tl-2')
  igual(svc.obterAtiva().sessoes, { techlead: 'sessao-tl-2', arquiteta: 'sessao-arq-1' }, 'uma sessão por papel, a última vale')
  svc.gravarSessaoDoPapel('arquiteta', null)
  igual(svc.obterAtiva().sessoes, { techlead: 'sessao-tl-2' }, 'null apaga a sessão do papel')

  svc.somarCustoDoPapel('techlead', 0.25)
  svc.somarCustoDoPapel('techlead', 0.5)
  svc.somarCustoDoPapel('arquiteta', 1.5)
  svc.somarCustoDoPapel('qa', 0)
  svc.somarCustoDoPapel('qa', -3)
  igual(svc.obterAtiva().custoPorPapelUsd, { techlead: 0.75, arquiteta: 1.5 }, 'o custo por papel soma; zero e negativo são ignorados')

  svc.gravarPendencias([{ id: 'p-1', titulo: 'Paginar', motivo: 'fora da SPEC', achados: ['a-1'], nivel: 'corrige', subAtividade: null }])
  ok(svc.obterAtiva().pendencias?.length === 1 && svc.obterAtiva().pendencias[0].id === 'p-1', 'o espelho das pendências fica no atividade.json')

  // triagem fora de executando
  const { svc: s2 } = abrirComPo('triagem-fora')
  ok(!s2.abrirTriagem().ok && !s2.fecharTriagem().ok, 'triagem em "spec": recusada')
}

// =============================================================================
console.log('\n(d) os arquivos de passagem — estado.ts')
// =============================================================================
{
  const pasta = mkdtempSync(join(dir, 'pasta-'))
  const { escreverSpec, lerSpec, validarSpec, completarProvaPor, escreverPlano, lerPlano, acrescentarFaseNoPlano, marcarPlanoAprovado } = estado
  const spec = {
    tipo: 'desenvolvimento', porte: 'medio', objetivo: 'Mostrar a lista de itens', dentro: ['tela', 'API'], fora: ['paginação'],
    criterios: [{ id: 'C1', texto: 'quando abro a tela, vejo a lista', provaPor: 'tela' }, { id: 'C2', texto: 'quando chamo a API, vêm cinco itens', provaPor: 'api' }, { id: 'C3', texto: 'o contrato não muda sem aviso', provaPor: 'codigo' }],
    contrato: { muda: false }, decidiSozinha: [{ tema: 'ordem', decisao: 'por data', porque: 'é o que o Jean já usa' }], aprovadaEm: '2026-10-27T10:00:00.000Z'
  }

  // --- spec.json
  ok(lerSpec(pasta).ok && lerSpec(pasta).valor === null, 'spec.json ausente: ok com null')
  const w = escreverSpec(pasta, spec)
  ok(w.ok && existsSync(join(pasta, 'spec.json')), 'escreverSpec grava spec.json')
  const l = lerSpec(pasta)
  ok(l.ok && l.valor.criterios.length === 3 && l.valor.criterios[1].provaPor === 'api' && l.valor.contrato.muda === false, 'lerSpec devolve o que foi escrito')
  const antes = readFileSync(join(pasta, 'spec.json'), 'utf8')
  const invalida = escreverSpec(pasta, { ...spec, criterios: [{ id: 'C1', texto: 'quando algo, então outro', provaPor: 'olhometro' }] })
  ok(!invalida.ok && invalida.erro.includes('provaPor'), `provaPor inválido recusado: ${invalida.erro}`)
  ok(readFileSync(join(pasta, 'spec.json'), 'utf8') === antes, 'e o arquivo antigo fica intacto')
  ok(!escreverSpec(pasta, { ...spec, tipo: 'qualquer' }).ok, 'tipo inválido recusado')
  ok(!escreverSpec(pasta, { ...spec, criterios: [{ id: 'x1', texto: 'quando A, então B', provaPor: 'tela' }] }).ok, 'id de critério fora do formato Cn recusado')
  ok(!escreverSpec(pasta, { ...spec, criterios: [spec.criterios[0], spec.criterios[0]] }).ok, 'critério repetido recusado')
  ok(!escreverSpec(pasta, { ...spec, contrato: {} }).ok, 'contrato sem "muda" recusado')
  ok(!escreverSpec(pasta, { ...spec, aprovadaEm: 'ontem' }).ok, 'aprovadaEm que não é data recusado')
  ok(validarSpec({ ...spec, contrato: { muda: true, oQue: 'a paginação', confirmarPelaArquiteta: true } }).ok, 'o contrato aceita oQue e confirmarPelaArquiteta (declaração da SPEC)')
  writeFileSync(join(pasta, 'spec.json'), '{ quebrado', 'utf8')
  const corrompido = lerSpec(pasta)
  ok(!corrompido.ok && corrompido.erro.includes('JSON válido'), 'arquivo corrompido volta como erro legível')
  escreverSpec(pasta, spec)

  const comPo = completarProvaPor([{ id: 'C1', texto: 'a', provaPor: 'tela' }, { id: 'C2', texto: 'b' }], true)
  ok(!comPo.ok && comPo.erro.includes('C2'), 'com PO, critério sem provaPor é recusado')
  const semPo = completarProvaPor([{ id: 'C1', texto: 'a', provaPor: 'tela' }, { id: 'C2', texto: 'b' }], false)
  ok(semPo.ok && semPo.valor.criterios[1].provaPor === 'codigo' && semPo.valor.avisos.length === 1, 'sem PO, a ferramenta infere codigo e avisa')
  ok(!completarProvaPor([{ id: 'C1', texto: 'a', provaPor: 'x' }], false).ok, 'provaPor desconhecido é recusado em qualquer caso')

  // --- plano.json
  const plano = {
    fases: [{ numero: 1, nome: 'Tela', atende: ['C1'], depende: [], teste: 'a lista aparece', origem: 'plano', comoProvar: 'abrir /itens' }],
    escopoDeTeste: 'testes da área', qa: { exigida: true, motivo: 'C1 e C2 se provam por tela e API' }
  }
  ok(lerPlano(pasta).valor === null, 'plano.json ausente: null')
  ok(escreverPlano(pasta, plano).ok, 'escreverPlano grava')
  const pl = lerPlano(pasta)
  ok(pl.ok && pl.valor.fases[0].comoProvar === 'abrir /itens' && pl.valor.aprovadoEm === undefined, 'lerPlano: aprovadoEm ainda ausente (plano aguardando ok)')
  ok(!escreverPlano(pasta, { ...plano, qa: { exigida: false } }).ok, 'qa.exigida false sem motivo: recusado')
  ok(escreverPlano(pasta, { ...plano, qa: { exigida: false, motivo: 'só código' } }).ok, 'qa.exigida false com motivo: aceito')
  escreverPlano(pasta, plano)
  ok(!escreverPlano(pasta, { ...plano, fases: [{ ...plano.fases[0], origem: 'dev' }] }).ok, 'origem de fase inválida recusada')
  ok(!escreverPlano(pasta, { ...plano, fases: [plano.fases[0], plano.fases[0]] }).ok, 'número de fase repetido recusado')
  const mais = acrescentarFaseNoPlano(pasta, { numero: 2, nome: 'Correção C2', atende: ['C2'], depende: [], teste: 'cinco itens', origem: 'qa' })
  ok(mais.ok && lerPlano(pasta).valor.fases.length === 2 && lerPlano(pasta).valor.fases[1].origem === 'qa', 'acrescentarFaseNoPlano soma a fase sem tocar a primeira')
  ok(!acrescentarFaseNoPlano(pasta, { numero: 2, nome: 'repetida', atende: [], depende: [], teste: 't', origem: 'plano' }).ok, 'fase repetida no acréscimo: recusada')
  const ap = marcarPlanoAprovado(pasta, '2026-10-27T11:00:00.000Z')
  ok(ap.ok && ap.valor.aprovadoEm === '2026-10-27T11:00:00.000Z', 'marcarPlanoAprovado carimba')
  ok(marcarPlanoAprovado(pasta, '2030-01-01T00:00:00.000Z').valor.aprovadoEm === '2026-10-27T11:00:00.000Z', 'e é idempotente (a data original fica)')
  ok(!acrescentarFaseNoPlano(mkdtempSync(join(dir, 'vazia-')), plano.fases[0]).ok, 'acrescentar sem plano.json: recusado')

  // --- achados
  const { acrescentarAchado, listarAchados, marcarDestinoDoAchado } = estado
  ok(listarAchados(pasta).length === 0, 'sem achados.jsonl: lista vazia')
  const a1 = acrescentarAchado(pasta, { origem: 'techlead', fase: 1, nivel: 'corrige', oQue: 'o botão não some', onde: 'Tela.tsx:40' }, '2026-10-27T12:00:00.000Z')
  const a2 = acrescentarAchado(pasta, { origem: 'dev', fase: 1, nivel: 'nit', oQue: 'nome de variável ruim', onde: '' })
  // uma linha do formato do revisor de fundo de hoje (sem id): atravessa intacta e não conta como achado da triagem
  const caminhoAchados = join(pasta, 'fases', 'achados.jsonl')
  const legada = JSON.stringify({ fase: 2, arquivo: 'x.ts', linha: 3, texto: 'achado do fundo', gravidade: 'corrige' })
  writeFileSync(caminhoAchados, readFileSync(caminhoAchados, 'utf8') + legada + '\n', 'utf8')
  const a3 = acrescentarAchado(pasta, { origem: 'qa', nivel: 'bloqueia', oQue: 'login quebra', onde: 'POST /login' })
  ok(a1.ok && a2.ok && a3.ok && [a1.valor.id, a2.valor.id, a3.valor.id].join() === 'a-1,a-2,a-3', `ids sequenciais, mesmo com linha legada no meio: ${[a1.valor?.id, a2.valor?.id, a3.valor?.id]}`)
  ok(a3.valor.fase === null && a3.valor.destino === null, 'fase omitida vira null e destino nasce null')
  ok(listarAchados(pasta).length === 3, 'a linha no formato antigo não aparece como achado da triagem')
  const m1 = marcarDestinoDoAchado(pasta, 'a-2', 'fase:9')
  ok(m1.ok && listarAchados(pasta).find((x) => x.id === 'a-2').destino === 'fase:9', 'marcarDestinoDoAchado grava o destino')
  ok(listarAchados(pasta, { soAbertos: true }).map((x) => x.id).join() === 'a-1,a-3', 'soAbertos tira o que já tem destino')
  ok(listarAchados(pasta, { nivel: 'bloqueia' }).length === 1 && listarAchados(pasta, { origem: 'dev' }).length === 1, 'filtros por nível e origem')
  ok(readFileSync(caminhoAchados, 'utf8').includes(legada), 'reescrever a linha de um achado preserva a linha do formato antigo')
  ok(!marcarDestinoDoAchado(pasta, 'a-1', 'amanhã').ok && !marcarDestinoDoAchado(pasta, 'a-99', 'descartado').ok, 'destino inválido e achado inexistente: recusados')
  ok(marcarDestinoDoAchado(pasta, 'a-1', 'pendencia:p-2').ok && marcarDestinoDoAchado(pasta, 'a-3', 'descartado').ok, 'pendencia:p-N e descartado são destinos válidos')
  ok(!acrescentarAchado(pasta, { origem: 'dev', nivel: 'urgente', oQue: 'x y z', onde: '' }).ok && !acrescentarAchado(pasta, { origem: 'dev', nivel: 'nit', oQue: '', onde: '' }).ok, 'nível inválido e achado sem "oQue": recusados')

  // --- triagem
  const { abrirTriagem, responderTriagem, triagemAberta, lerTriagem } = estado
  ok(triagemAberta(pasta) === null && lerTriagem(pasta).valor === null, 'sem triagem.json: não há triagem aberta')
  ok(!abrirTriagem(pasta, { motivo: 'achado grave', bloqueia: true, achados: ['a-77'] }).ok, 'citar achado que não existe: recusado')
  ok(!abrirTriagem(pasta, { motivo: 'x'.repeat(721), bloqueia: true }).ok, 'motivo com mais de 720 caracteres (600 + 20% de folga): recusado')
  const t1 = abrirTriagem(pasta, { motivo: 'o login quebra a C1', fase: 1, bloqueia: true, achados: ['a-3'] }, '2026-10-27T13:00:00.000Z')
  ok(t1.ok && t1.valor.id === 't-1' && triagemAberta(pasta)?.id === 't-1', 'abrirTriagem: t-1, aberta')
  ok(!abrirTriagem(pasta, { motivo: 'outra', bloqueia: false }).ok, 'uma por vez: a segunda é recusada enquanto a primeira está aberta')
  ok(!responderTriagem(pasta, { decisao: 'fase', texto: 'faça a fase' }).ok, 'decisão "fase" sem os números das fases: recusada')
  ok(!responderTriagem(pasta, { decisao: 'pendencia', texto: 'fica para depois' }).ok, 'decisão "pendencia" sem ids: recusada')
  ok(!responderTriagem(pasta, { decisao: 'jean', texto: '   ' }).ok, 'resposta sem texto: recusada')
  const r1 = responderTriagem(pasta, { decisao: 'fase', fases: [9], texto: 'corrija o login na fase 9' }, '2026-10-27T13:10:00.000Z')
  ok(r1.ok && r1.valor.resposta.fases[0] === 9 && triagemAberta(pasta) === null, 'responderTriagem grava no mesmo arquivo e fecha')
  ok(!responderTriagem(pasta, { decisao: 'jean', texto: 'x y' }).ok, 'responder duas vezes: recusado')
  const t2 = abrirTriagem(pasta, { motivo: 'outra dúvida', bloqueia: false })
  ok(t2.ok && t2.valor.id === 't-2', 'a numeração continua (t-2) depois de uma respondida')
  ok(responderTriagem(pasta, { decisao: 'pendencia', pendencias: ['p-1'], texto: 'vira pendência' }).ok, 'decisão "pendencia" com ids')
  ok(!responderTriagem(mkdtempSync(join(dir, 'sem-triagem-')), { decisao: 'jean', texto: 'x y' }).ok, 'responder sem triagem.json: recusado')

  // --- qa.json + QA.md
  const { validarQa, escreverQa, lerQa, gerarQaMd, conferirQaComSpec } = estado
  const qa = {
    rodada: 1, em: '2026-10-27T14:00:00.000Z', veredito: 'reprovado',
    criterios: [
      { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/', como: 'abri /itens e vi a lista' },
      { id: 'C2', resultado: 'falhou', prova: 'provas/qa/c2/', como: 'GET /itens', oQueVi: 'lista vazia', esperava: 'cinco itens', porque: 'o filtro corta tudo' },
      { id: 'C3', resultado: 'nao-testavel-aqui', porque: 'só se prova por código' }
    ],
    notas: [{ nivel: 'corrige', oQue: 'o botão pisca | duas vezes', onde: 'Tela.tsx', prova: 'provas/qa/n1/' }]
  }
  ok(validarQa(qa).ok, 'qa.json válido')
  ok(!validarQa({ ...qa, criterios: [{ id: 'C1', resultado: 'passou' }], veredito: 'aprovado' }).ok, '"passou" sem prova: recusado (nunca ok por omissão)')
  ok(!validarQa({ ...qa, criterios: [{ id: 'C1', resultado: 'falhou', oQueVi: 'x' }] }).ok, '"falhou" sem "esperava": recusado')
  ok(!validarQa({ ...qa, criterios: [{ id: 'C1', resultado: 'nao-testavel-aqui' }], veredito: 'aprovado' }).ok, '"nao-testavel-aqui" sem motivo: recusado')
  ok(!validarQa({ ...qa, veredito: 'aprovado' }).ok, 'aprovado com critério que falhou: recusado (a QA não aprova parcialmente)')
  ok(!validarQa({ ...qa, veredito: 'reprovado', criterios: [qa.criterios[0]] }).ok, 'reprovado sem critério que falhou: recusado')
  ok(!validarQa({ ...qa, rodada: 0 }).ok && !validarQa({ ...qa, criterios: [] }).ok, 'rodada 0 e lista de critérios vazia: recusadas')
  ok(!validarQa({ ...qa, notas: [{ nivel: 'urgente', oQue: 'x', onde: '' }] }).ok, 'nota com nível inválido: recusada')

  const spec2 = { ...spec, criterios: spec.criterios }
  const semC2 = { ...qa, veredito: 'aprovado', criterios: [qa.criterios[0], qa.criterios[2]] }
  ok(conferirQaComSpec(semC2, spec2)?.includes('C2'), 'conferirQaComSpec: critério de tela/API sem resultado é cobrado')
  ok(conferirQaComSpec({ ...qa, criterios: [...qa.criterios, { id: 'C9', resultado: 'nao-testavel-aqui', porque: 'x' }] }, spec2)?.includes('C9'), 'conferirQaComSpec: critério que a SPEC não tem')
  ok(conferirQaComSpec({ ...qa, criterios: qa.criterios.slice(0, 2) }, spec2) === null, 'conferirQaComSpec: critério "codigo" pode ficar de fora')
  const pastaQa = mkdtempSync(join(dir, 'pasta-qa-'))
  const rec = escreverQa(pastaQa, semC2, spec2)
  ok(!rec.ok && !existsSync(join(pastaQa, 'qa.json')) && !existsSync(join(pastaQa, 'QA.md')), 'QA incompleta contra a SPEC: recusada e nenhum dos dois arquivos é criado')
  const wq = escreverQa(pastaQa, qa, spec2)
  ok(wq.ok && existsSync(join(pastaQa, 'qa.json')) && existsSync(join(pastaQa, 'QA.md')), 'escreverQa grava qa.json e QA.md')
  const md = readFileSync(join(pastaQa, 'QA.md'), 'utf8')
  ok(md.startsWith('# QA — rodada 1: reprovado'), 'QA.md abre com a rodada e o veredito')
  // B1 (avaliação de 30/10): o QA.md conta só tela/API; o critério de código (C3) vai na linha-resumo.
  ok(md.includes('critérios de tela/API provados: **1 de 2**') && md.includes('critérios de código (C3): com o review e a conferência da publicação'), 'QA.md conta os provados só de tela/API e cita os de código à parte')
  ok(md.includes('| Critério | Resultado | Prova | O que a QA fez e viu |'), 'QA.md tem a tabela por critério')
  ok(md.includes('**C1** quando abro a tela, vejo a lista') && md.includes('| passou | `provas/qa/c1/` |'), 'a linha de C1 traz o texto da SPEC e a prova')
  ok(md.includes('Viu: lista vazia Esperava: cinco itens'), 'a linha de C2 diz o que viu e o que esperava')
  ok(md.includes('Não testável aqui: só se prova por código'), 'a linha de C3 diz por que não foi testável')
  ok(md.includes('## Notas fora dos critérios') && md.includes('**[corrige]** o botão pisca \\| duas vezes'), 'as notas aparecem, com a barra escapada')
  ok(gerarQaMd({ ...qa, veredito: 'aprovado', criterios: [qa.criterios[0]], notas: [] }).includes('_Nenhuma._'), 'sem notas: "Nenhuma."')
  ok(lerQa(pastaQa).ok && lerQa(pastaQa).valor.criterios.length === 3 && lerQa(mkdtempSync(join(dir, 'x-'))).valor === null, 'lerQa lê e devolve null quando não há')

  // --- a rodada anterior da QA não some quando a seguinte é gravada
  ok(!existsSync(join(pastaQa, 'qa.rodada-1.json')), 'a primeira rodada não deixa arquivo de rodada anterior')
  const rodada2 = {
    rodada: 2, em: '2026-10-27T15:00:00.000Z', veredito: 'aprovado',
    criterios: [
      { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1b/', como: 'abri /itens de novo' },
      { id: 'C2', resultado: 'passou', prova: 'provas/qa/c2b/', como: 'GET /itens devolveu cinco' }
    ],
    notas: []
  }
  const mdRodada1 = readFileSync(join(pastaQa, 'QA.md'), 'utf8')
  const jsonRodada1 = readFileSync(join(pastaQa, 'qa.json'), 'utf8')
  ok(escreverQa(pastaQa, rodada2, spec2).ok, 'a rodada 2 é gravada')
  ok(lerQa(pastaQa).valor.rodada === 2 && readFileSync(join(pastaQa, 'QA.md'), 'utf8').startsWith('# QA — rodada 2: aprovado'), 'qa.json e QA.md passam a mostrar a rodada 2')
  ok(existsSync(join(pastaQa, 'qa.rodada-1.json')) && readFileSync(join(pastaQa, 'qa.rodada-1.json'), 'utf8') === jsonRodada1, 'qa.rodada-1.json guarda o veredito da rodada 1 intacto')
  ok(existsSync(join(pastaQa, 'QA.rodada-1.md')) && readFileSync(join(pastaQa, 'QA.rodada-1.md'), 'utf8') === mdRodada1 && mdRodada1.startsWith('# QA — rodada 1: reprovado'), 'QA.rodada-1.md guarda o relatório da rodada 1 intacto')
  const rodada2Corrigida = { ...rodada2, em: '2026-10-27T15:30:00.000Z' }
  ok(escreverQa(pastaQa, rodada2Corrigida, spec2).ok && readFileSync(join(pastaQa, 'qa.rodada-1.json'), 'utf8') === jsonRodada1 && !existsSync(join(pastaQa, 'qa.rodada-2.json')), 'a MESMA rodada entregue de novo substitui (é correção dela): nada de qa.rodada-2.json, e a 1 segue guardada')
  const recusada3 = escreverQa(pastaQa, { ...rodada2, rodada: 3, criterios: [rodada2.criterios[0]] }, spec2)
  ok(!recusada3.ok && !existsSync(join(pastaQa, 'qa.rodada-2.json')) && lerQa(pastaQa).valor.rodada === 2, 'rodada recusada pela validação não arquiva nem toca a vigente')

  // --- pendências
  const { acrescentarPendencias, lerPendencias, ligarPendenciaASubAtividade } = estado
  ok(lerPendencias(pasta).ok && lerPendencias(pasta).valor.length === 0, 'sem pendencias.json: lista vazia')
  const p = acrescentarPendencias(pasta, [
    { titulo: 'Paginar a lista', motivo: 'fora da SPEC', achados: ['a-1'], nivel: 'corrige' },
    { titulo: 'Renomear variável', motivo: 'polimento', nivel: 'nit' }
  ])
  ok(p.ok && p.valor.map((x) => x.id).join() === 'p-1,p-2' && p.valor[1].achados.length === 0 && p.valor[1].subAtividade === null, 'acrescentarPendencias: ids p-1 e p-2, achados [] e subAtividade null por padrão')
  const p3 = acrescentarPendencias(pasta, [{ titulo: 'Cache do filtro', motivo: 'endurecimento', nivel: 'endurece' }])
  ok(p3.ok && p3.valor[0].id === 'p-3' && lerPendencias(pasta).valor.length === 3, 'o lote seguinte continua a numeração e soma ao que já estava')
  const ruim = acrescentarPendencias(pasta, [{ titulo: 'Boa', motivo: 'tem motivo', nivel: 'corrige' }, { titulo: 'Ruim', motivo: '', nivel: 'corrige' }])
  ok(!ruim.ok && lerPendencias(pasta).valor.length === 3, 'lote com uma entrada inválida: nenhuma é gravada (tudo ou nada)')
  ok(!acrescentarPendencias(pasta, [{ titulo: 'x', motivo: 'sem título curto demais', nivel: 'corrige' }]).ok, 'título curto demais: recusado')
  const lig = ligarPendenciaASubAtividade(pasta, 'p-1', 'lab-2026-10-27-paginar')
  ok(lig.ok && lerPendencias(pasta).valor[0].subAtividade === 'lab-2026-10-27-paginar' && lerPendencias(pasta).valor[1].subAtividade === null, 'ligarPendenciaASubAtividade troca só a pendência pedida')
  ok(!ligarPendenciaASubAtividade(pasta, 'p-9', 'x').ok, 'ligar pendência inexistente: recusado')
  writeFileSync(join(pasta, 'pendencias.json'), JSON.stringify({ pendencias: [{ id: 'p-1' }] }), 'utf8')
  ok(!lerPendencias(pasta).ok, 'pendencias.json fora do esquema volta como erro legível')

  // --- ids
  ok(estado.proximoId('a', []) === 'a-1' && estado.proximoId('p', ['p-1', 'p-7', 'a-9', 'p-x']) === 'p-8', 'proximoId: o maior mais um, ignorando outros prefixos')

  // --- escrita atômica: nada de temporário sobrando
  const sobras = []
  const varrer = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) varrer(join(d, e.name))
      else if (e.name.endsWith('.tmp')) sobras.push(join(d, e.name))
    }
  }
  varrer(pasta)
  varrer(pastaQa)
  ok(sobras.length === 0, `nenhum .tmp sobra depois das escritas${sobras.length ? ` (sobrou ${sobras})` : ''}`)
}

// =============================================================================
console.log('\n(e) atividade de antes do G.29 — nenhum campo novo, o fluxo de hoje intacto')
// =============================================================================
{
  /** Escreve à mão um atividade.json "de antes": sem comPo, agente, sessoes, qa, triagens, pendencias, custoPorPapelUsd. */
  function atividadeAntiga(apelido, estadoInicial, extra = {}) {
    const { svc, home } = novoServico(apelido)
    const slug = `${apelido}-2026-10-01-antiga`
    const pasta = join(home, 'atividades', slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'SPEC.md'), '# Antiga\n\n## Objetivo\n\nSó para o teste.\n', 'utf8')
    writeFileSync(
      join(pasta, 'atividade.json'),
      JSON.stringify({ apelido, slug, titulo: 'Antiga', objetivo: 'Só para o teste.', estado: estadoInicial, fases: [], criadaEm: '2026-10-01T10:00:00.000Z', custoFasesUsd: 0.5, pasta, exigeOkSpec: true, ...extra }),
      'utf8'
    )
    return { svc, home, slug }
  }

  const { svc, slug, home } = atividadeAntiga('antiga', 'spec')
  const a0 = svc.obterAtiva()
  ok(a0.comPo === undefined && a0.agente === undefined && a0.qa === undefined && a0.sessoes === undefined, 'lê o atividade.json antigo sem inventar campos')
  ok(ehLegada(a0), 'ehLegada(atividade antiga) é verdadeiro')
  igual(papeis.papelAtual({ estado: a0.estado, perfil: a0, legado: ehLegada(a0) }), { papel: 'arquiteta' }, 'papelAtual da atividade antiga em spec: Arquiteta')
  svc.registrar('SPEC', SPEC_COM_DOIS_CRITERIOS)
  const ok1 = svc.aprovarSpec('pode')
  ok(ok1.ok && svc.obterAtiva().estado === 'spec', 'aprovarSpec na antiga: continua em "spec" (só com PO vai a plano)')
  const d = svc.definirFases(FASES, 'rodar os testes da área', 'a lista aparece e a API devolve cinco itens')
  ok(d.ok && svc.obterAtiva().estado === 'aguardando-ok', 'definirFases na antiga: aguardando-ok (sem o argumento de QA)')
  ok(svc.obterAtiva().qa === undefined, 'e não inventa qa')
  ok(svc.aprovarPlano().ok && svc.obterAtiva().estado === 'executando', 'aprovarPlano: executando')
  igual(papeis.papelAtual({ estado: 'executando', legado: ehLegada(svc.obterAtiva()) }), { papel: 'arquiteta' }, 'e a antiga executando continua com a Arquiteta, não com o techlead')
  fecharFaseOk(svc, 1)
  fecharFaseOk(svc, 2)
  ok(svc.impedimentoParaConcluir('commitado') === null, 'sem agente, concluir a partir de executando não é recusado')
  const ac = svc.acrescentarFases([{ nome: 'Extra', instrucao: 'extra', teste: 'extra ok', atende: ['C1'] }], 'o review achou algo no mesmo objetivo da lista')
  const ex = svc.obterAtiva().fases.find((f) => f.numero === 3)
  ok(ac.ok && svc.obterAtiva().estado === 'executando' && ex.origem === undefined && ex.comoProvar === undefined, 'acrescentarFases em executando sem origem: nada de campo novo na fase')
  fecharFaseOk(svc, 3)
  ok(svc.marcarAguardandoMerge().ok && svc.obterAtiva().estado === 'aguardando-merge', 'o gate do merge da antiga (executando, sem agente) grava aguardando-merge')
  const fim = svc.concluir('Entregue.', 'commitado na branch', 'nada')
  ok(fim.ok, 'concluir da antiga: ok')
  const arq = JSON.parse(readFileSync(join(home, 'backlog', slug, 'atividade.json'), 'utf8'))
  ok(arq.estado === 'concluida' && arq.comPo === undefined && arq.agente === undefined, 'e o arquivo fechado continua sem os campos novos')
  ok(svc.entregarParaQa().ok === false && svc.abrirTriagem().ok === false, 'sem atividade ativa, as transições novas recusam')

  // a antiga em executando com fases ok, direto
  const { svc: s2 } = atividadeAntiga('antiga2', 'executando', {
    fases: [{ numero: 1, nome: 'F1', instrucao: 'i', teste: 't', depende: [], estado: 'ok', tentativa: 1 }]
  })
  ok(s2.concluir('Entregue.', 'sem o que commitar', 'nada').ok, 'antiga em executando com tudo ok: concluir() funciona como sempre')
  const { svc: s3 } = atividadeAntiga('antiga3', 'executando', {
    fases: [{ numero: 1, nome: 'F1', instrucao: 'i', teste: 't', depende: [], estado: 'ok', tentativa: 1 }]
  })
  const eq = s3.entregarParaQa()
  ok(eq.ok && eq.destino === 'revisao' && s3.obterAtiva().estado === 'revisao', 'a antiga que entrega (sem plano de QA) vai direto a revisao')
}

// =============================================================================
console.log('\n(f) historico.md: a evidência cai sob o cabeçalho da PRÓPRIA fase, mesmo julgada fora de ordem')
// =============================================================================
{
  const { svc, home } = abrirComPo('historico-fora-de-ordem')
  svc.aprovarSpec('')
  planejar(svc)
  svc.aprovarPlano()
  const a = svc.obterAtiva()
  const arq = join(a.pasta, 'historico.md')
  // As duas fases abertas juntas (execução em paralelo): a 2 é a última a ter cabeçalho, mas a 1 é julgada DEPOIS.
  svc.marcarFaseEmCurso(1, 'faça a fase 1')
  svc.marcarFaseEmCurso(2, 'faça a fase 2')
  svc.registrarObservacao()
  ok(svc.marcarFase(2, 'falhou', 'EVIDENCIA-DA-2-TENTATIVA-1\n```\n## linha com cerquilha dentro da saída\n```', 'nada').ok, 'a fase 2 falha na tentativa 1')
  svc.marcarFaseEmCurso(2, 'faça a fase 2 de novo')
  svc.registrarObservacao()
  ok(svc.marcarFase(1, 'ok', 'EVIDENCIA-DA-1', 'nada').ok, 'a fase 1 é julgada depois de a 2 já ter cabeçalho')
  ok(svc.marcarFase(2, 'ok', 'EVIDENCIA-DA-2-TENTATIVA-2', 'achado-qualquer').ok, 'a fase 2 passa na tentativa 2')
  const secoes = readFileSync(arq, 'utf8').split(/^### /m).slice(1)
  const da = (cab) => secoes.find((s) => s.startsWith(cab)) ?? ''
  ok(da('Fase 1 · tentativa 1').includes('EVIDENCIA-DA-1') && da('Fase 1 · tentativa 1').includes('✅ passou'), 'a evidência da fase 1 está sob "Fase 1 · tentativa 1"')
  ok(!da('Fase 2 · tentativa 1').includes('EVIDENCIA-DA-1') && !da('Fase 2 · tentativa 2').includes('EVIDENCIA-DA-1'), 'e NÃO sob os cabeçalhos da fase 2')
  ok(da('Fase 2 · tentativa 1').includes('EVIDENCIA-DA-2-TENTATIVA-1') && da('Fase 2 · tentativa 1').includes('falhou — nova tentativa (v2)') && da('Fase 2 · tentativa 1').includes('## linha com cerquilha dentro da saída'), 'a falha da fase 2 fica sob a tentativa 1, inteira (o "##" dentro da cerca de código não corta a seção)')
  ok(da('Fase 2 · tentativa 2').includes('EVIDENCIA-DA-2-TENTATIVA-2') && da('Fase 2 · tentativa 2').includes('Revelou além do veredito:** achado-qualquer'), 'a passagem da fase 2 fica sob a tentativa 2, com o que revelou')
  // Fase fechada como "já existia" sem nunca ter rodado: não há cabeçalho, e ele nasce — não cai na seção de outra fase.
  const { svc: s2 } = abrirComPo('historico-ja-existia')
  s2.aprovarSpec('')
  planejar(s2)
  s2.aprovarPlano()
  s2.registrarObservacao()
  ok(s2.marcarFase(1, 'ok', 'EVIDENCIA-JA-EXISTIA', 'nada', true).ok, 'fase "já existia" fechada sem ter rodado')
  ok(readFileSync(join(s2.obterAtiva().pasta, 'historico.md'), 'utf8').split(/^### /m).some((s) => s.startsWith('Fase 1 · tentativa 1') && s.includes('EVIDENCIA-JA-EXISTIA')), 'o cabeçalho da fase nasce e leva a evidência')
}

// =============================================================================
console.log('\n(g) terceira falha: a fase espera a triagem e é liberada por QUALQUER resposta')
// =============================================================================
{
  const { svc } = abrirComPo('espera-triagem')
  svc.aprovarSpec('')
  planejar(svc)
  svc.aprovarPlano()
  const pasta = svc.obterAtiva().pasta
  svc.marcarFaseEmCurso(1, 'faça a fase 1')
  ok(svc.aguardarTriagem(1).ok, 'aguardarTriagem marca a fase')
  svc.marcarFaseEmCurso(1, 'faça a fase 1')
  ok(svc.obterAtiva().fases[0].aguardaTriagem === undefined && svc.obterAtiva().fases[0].aguardaTriagemDesde === undefined, 'rodar a fase de novo (marcarFaseEmCurso) apaga a marca')
  svc.marcarFase(1, 'falhou', 'continua falhando', 'nada')
  svc.aguardarTriagem(1)
  const f = () => svc.obterAtiva().fases[0]
  ok(f().estado === 'pendente' && f().aguardaTriagem === true && !!f().aguardaTriagemDesde, 'a fase fica pendente, com aguardaTriagem e aguardaTriagemDesde')
  const recusa = svc.podeExecutarFase(1)
  ok(!recusa.ok && recusa.mensagem.includes('aguarda triagem') && recusa.mensagem.includes('pedir_triagem'), `podeExecutarFase recusa a fase marcada (${recusa.mensagem.slice(0, 60)}…)`)
  ok(!svc.fasesProntas().prontas.some((p) => p.numero === 1) && svc.fasesProntas().motivoDeQuemNao.some((m) => m.includes('1 aguarda triagem')), 'fasesProntas não oferece a fase marcada')
  // Uma triagem respondida ANTES da marca não libera (a comparação é com aguardaTriagemDesde).
  writeFileSync(join(pasta, 'triagem.json'), JSON.stringify({ id: 't-0', em: '2020-01-01T00:00:00.000Z', motivo: 'antiga', fase: 1, bloqueia: true, achados: [], resposta: { em: '2020-01-02T00:00:00.000Z', decisao: 'jean', texto: 'antiga' } }), 'utf8')
  ok(!svc.podeExecutarFase(1).ok, 'resposta de uma triagem ANTIGA (anterior à marca) não libera a fase')
  // Uma resposta posterior libera, mesmo que o fecharTriagem não tenha limpado a marca.
  writeFileSync(join(pasta, 'triagem.json'), JSON.stringify({ id: 't-1', em: new Date().toISOString(), motivo: 'terceira falha', fase: 1, bloqueia: true, achados: [], resposta: { em: new Date(Date.now() + 5000).toISOString(), decisao: 'fase', fases: [3], texto: 'crie a fase 3' } }), 'utf8')
  ok(svc.podeExecutarFase(1).ok, 'resposta POSTERIOR à marca libera a fase (comparação de triagem.resposta.em com aguardaTriagemDesde)')
  svc.aguardarTriagem(1)
  svc.fecharTriagem()
  ok(f().aguardaTriagem === false && !!f().aguardaTriagemDesde, 'fecharTriagem limpa aguardaTriagem e mantém a âncora aguardaTriagemDesde')
}


// =============================================================================
console.log('\n(h) avaliação de 30/10 (Frente C): fase de medição, teste da fase gravado, suíte do review, a olhada da PO')
// =============================================================================
{
  const { svc } = ateAsFasesOk('medicao')
  // Depois da entrega ao fechamento, o review final e uma fase de MEDIÇÃO (C2) — sem código, aceita no estado revisao.
  svc.definirAgente('techlead')
  const eq = svc.entregarParaQa()
  ok(eq.ok && eq.destino === 'qa', 'setup: entregue à QA')
  svc.registrarVereditoQa(aprova)
  let a = svc.obterAtiva()
  ok(a.estado === 'revisao', `setup: QA aprovada, atividade em revisao (${a.estado})`)
  svc.registrarReview('final', undefined, '- [nit] x\nComo olhei: git diff.\nSuíte: não rodada (docker recusado)')
  svc.registrarSuiteDoReview({ estado: 'nao-rodada', texto: 'não rodada (docker recusado)' })
  a = svc.obterAtiva()
  ok(a.suiteDoReview?.estado === 'nao-rodada' && a.suiteDoReview.texto.includes('docker') && !!a.suiteDoReview.em, 'registrarSuiteDoReview grava estado, texto e hora no atividade.json')
  const semCrases = svc.acrescentarFases([{ nome: 'Medir a suíte', instrucao: 'rode só o comando e relate', teste: 'rodar a suíte inteira', depende: [], medicao: true }], 'o review não rodou a suíte')
  ok(!semCrases.ok && semCrases.mensagem.includes('ENTRE CRASES'), `(C2) medição sem o comando entre crases no teste: recusada (${semCrases.mensagem.slice(0, 70)}…)`)
  const misturada = svc.acrescentarFases([{ nome: 'Medir', instrucao: 'rode só o comando e relate', teste: 'rodar `php artisan test`', depende: [], medicao: true, tipo: 'ambiente' }], 'x')
  ok(!misturada.ok && misturada.mensagem.includes('não combina'), '(C2) medição com tipo ambiente: recusada')
  const med = svc.acrescentarFases([{ nome: 'Medir a suíte', instrucao: 'rode só o comando e relate a contagem; não altere arquivo', teste: 'rodar `php artisan test`: 0 vermelhos', depende: [], medicao: true }], 'o review não rodou a suíte')
  a = svc.obterAtiva()
  const fm = a.fases.find((f) => f.numero === 3)
  ok(med.ok && fm?.medicao === true && fm.origem === 'review' && fm.atende === undefined && a.estado === 'executando' && a.agente === 'techlead', `(C2) acrescentarFases medicao: true em revisao: aceita SEM atende (a SPEC tem critérios), origem review, bola ao techlead (${med.mensagem.slice(0, 60)}…)`)
  // O teste da fase gravado pelo harness (C3) sobrevive à verificação de depois; `semTeste` marca o teste que não iniciou.
  svc.marcarFaseEmCurso(3, 'rode só o comando')
  svc.gravarTesteDaFase(3, { comando: 'php artisan test', codigo: 255, ms: 300, saida: 'PHP Fatal error' }, true)
  a = svc.obterAtiva()
  ok(a.fases[2].testeDaFase?.semTeste === true && a.fases[2].testeDaFase.codigo === 255 && a.fases[2].verificacao === undefined, '(C3) gravarTesteDaFase grava testeDaFase com semTeste true, sem inventar verificacao')
  svc.gravarVerificacaoDaFase(3, { nova_falha: false, resumo: '`npm run lint` → 0 (antes 0)' })
  a = svc.obterAtiva()
  ok(a.fases[2].testeDaFase?.codigo === 255 && a.fases[2].testeDaFase.semTeste === true && a.fases[2].verificacao.resumo.includes('lint'), '(C3) gravarVerificacaoDaFase depois NÃO apaga o testeDaFase')
  svc.gravarTesteDaFase(3, { comando: 'php artisan test', codigo: 0, ms: 90000 }, false)
  a = svc.obterAtiva()
  ok(a.fases[2].testeDaFase.codigo === 0 && a.fases[2].testeDaFase.semTeste === undefined, '(C3) o teste que rodou de verdade limpa semTeste')
  svc.marcarFaseEmCurso(3, 'rode só o comando')
  ok(svc.obterAtiva().fases[2].verificacao === undefined && svc.obterAtiva().fases[2].testeDaFase === undefined, 'uma tentativa nova zera a verificação e o teste da anterior')
  svc.gravarTesteDaFase(3, { comando: 'php artisan test', codigo: 0, ms: 90000 }, false)
  svc.registrarObservacao()
  const okMed = svc.marcarFase(3, 'ok', 'php artisan test: 1302 testes, 0 vermelhos', 'nada')
  a = svc.obterAtiva()
  ok(okMed.ok && a.fases[2].estado === 'ok' && !!a.fases[2].concluidaEm && !!a.fases[2].concluidaEmIso, '(06/11) a medição fecha ok COM concluidaEmIso: sem ele a conferência do merge nunca a via (6.2 da REIN)')
  ok(!!a.fases[0].concluidaEmIso, '...a fase de código 1 tem concluidaEmIso')
  // A olhada da PO (C4).
  const { svc: po } = abrirComPo('olhada')
  ok(po.obterAtiva().experienciaOlhada === undefined, '(C4) nasce sem experienciaOlhada')
  po.registrarOlhadaNaExperiencia('verTela')
  po.registrarOlhadaNaExperiencia('chamarApi')
  po.registrarOlhadaNaExperiencia('verTela')
  igual(po.obterAtiva().experienciaOlhada, { verTela: 2, chamarApi: 1 }, '(C4) registrarOlhadaNaExperiencia conta ver_tela e chamar_api')
}

// =============================================================================
try {
  rmSync(dir, { recursive: true, force: true })
} catch {
  /* a pasta temporária fica em dist-teste, que é descartável */
}
console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} verificação(ões) falharam.`)
process.exit(falhas === 0 ? 0 : 1)
