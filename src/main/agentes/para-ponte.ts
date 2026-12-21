/**
 * G.29 (PLANO-G29 §1, passo 1d) — a ENTRADA do bundle `ponte/agentes.bundle.mjs`: o que `ponte-arquiteta.mjs` precisa para
 * decidir a perna da sessão (quem está com a bola) sem importar o `arquiteta.bundle.mjs` inteiro.
 *
 * Por que um bundle à parte, e não um `export *` no `arquiteta.ts`: a ponte decide a perna ANTES de qualquer ferramenta
 * existir (o `criar()` das ferramentas é injetável nos testes e a ponte não pode depender do servidor MCP para saber o
 * papel), e `arquiteta.ts` é território de outra frente. O custo é a classe `AtividadeService` duplicada nos dois bundles —
 * ela não tem estado em processo (cada método lê e grava o `atividade.json`), então duas cópias convivem sem se atrapalhar.
 *
 * Só reexporta; nada de lógica aqui. A tabela de papéis continua UMA (`papeis.ts`).
 */
export * from './papeis'
// PENDENCIAS-V3 1.36 (BK): a linha de tetos de texto que fecha a abertura de cada perna (os números são os das ferramentas).
export { linhaDosTetosDeTexto, TETOS_DOS_AGENTES } from './descricoes'
export { blocoDosDadosCriados, lerTriagem, triagemAberta } from './estado'
export { AtividadeService, cardDaAtividade, ehLegada, gateUnico } from '../atividades'
// A QA sem tela (`qa:sem-tela`) depende de a ficha declarar host de tela; quem lê a ficha é o mesmo código da ferramenta `testar_na_tela`.
export { lerConfigNavegador } from '../navegador'
// 20/11 (SPEC de passagem): o leitor do `/exec-spec` que a ponte usa ANTES de abrir a PO — o mesmo lugar onde a perna é decidida.
export { ARQUIVO_QUE_DESLIGA_A_PASSAGEM, BLOCO_DA_SPEC_JA_GRAVADA, blocoParaAPo, chamadasDaPassagem, lerSpecPronta, passagemLigada, pedidoDeExecSpec, registrosDaSpecSemPo, VARIAVEL_DA_PASSAGEM } from './passagem-da-spec'
export { ARQUIVO_DA_PASSAGEM, gravarMarcaDaPassagem } from './ferramentas-spec'
