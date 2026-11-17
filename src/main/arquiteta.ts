import { tool } from '@anthropic-ai/claude-agent-sdk'
import { execFile, execFileSync, spawn } from 'child_process'
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { createHash } from 'crypto'
import { createInterface } from 'readline'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { iaVersionada, PARTES_LOCAIS_DA_IA, pastaIA } from './pastaIA'
import { conferirRepositorioDaFase, ehMultiRepo, mergePelaPlataforma, RAIZ_DO_PROJETO, repositorioPorNome, resumoRepositorios, type RepositorioDoProjeto } from './repositorios'
import { tmpdir } from 'os'
import { z } from 'zod'
import {
  ARQUIVO_PLANO,
  ARQUIVO_SPEC,
  AtividadeService,
  blocoDosComentariosDoJean,
  
  comentariosEmAberto,
  ehMarcadorDeIndefinicao,
  ehSecaoDeDiscovery,
  ehSecaoHistoriaDaAtividade,
  ehSecaoSpec,
  
  extrairCriteriosDoRegistro,
  extrairObjetivoDaSpec,
  
  TIPOS_ATIVIDADE,
  PORTES_ATIVIDADE,
  gateUnico,
  ehPerguntaDoCheckpointDeFases,
  TETO_DA_NOTA_DO_CADERNO,
  TETO_DO_CADERNO,
  limiteDeRodadasDaQa,
  proximaRodadaDaQa,
  rodadasQueContam,
  tetoTotalDeRodadas,
  limiteDeReviewsFinais,
  listaDosAchadosAbertos,
  ondeDoAchado,
  pareceCheckpointDeFases,
  OPCOES_CHECKPOINT_FASES,
  branchPadraoDaAtividade,
  type Atividade,
  type Criterio,
  type Fase,
  type ProjetoDaArquiteta
} from './atividades'
import { lerAmbientes, mascararSegredosNaSaida } from './ambientes'
import { rodarMergeDeEnsaio, type EntradaDoEnsaio, type RelatorioDoEnsaio, type RepoParaEnsaio } from './mergeDeEnsaio'
import { dataBrasilia, horaBrasilia } from './horaBrasilia'
// Bloco 4 do checklist (2026-10-26): de onde vem cada ambiente, o índice das próprias chamadas ao ambiente e o estado
// (só leitura) da VPN do projeto.
import { criarSuiteDaArvore } from './suiteDaArvore'
import { areaCortadaNoRegistro, lembrarMedidasDaVerificacao, medidasDoProjeto } from './medidasDaVerificacao'
import { ambientesComOrigem, recusaDoMundoDaRodada, rodadasEscondidas, textoDeAmbientesQueExistem } from './contextoDoProjeto'
import { entradasDaAtividade, registrarNoIndiceDoAmbiente, type EntradaDoIndice, type TipoDeChamada } from './indiceDoAmbiente'
import { ambienteDeTesteEmDia, contaComoPublicacao, digitaisDosEnvios, digitaisNoAr, enviosSemNovidade, horaLocal, linhasForaDoCommit, planoTrocaCodigoDoServidor, publicacaoDefasada, RE_ARTISAN_QUE_CACHEIA } from './publicacaoNoAr'
import { diffSoDaFase, listaDosRastros, massaNoDiff, rastrosNoDiff, recusaDeMassaNoDiff, recusaDeMensagemComRastro, termosDaMassa } from './rastros'
import { leitorDeComandoReal, lerEstadoDaVpn, textoDoEstadoDaVpn, type LeitorDeComando } from './estadoDaVpn'
import {
  MAXIMO_OCORRENCIAS_POR_TERMO,
  MAXIMO_TERMOS_DA_PROCURA,
  MINIMO_CARACTERES_DO_TERMO,
  
  procurarConsumidores,
  textoDaProcura,
  textoDoContrato,
  TITULO_DA_SECAO_DO_CONTRATO,
  validarContrato,
  validarTermos,
  type ContratoDaSpec,
  type ModoDaDeclaracao
} from './consumidores'
import { aguardarAmbienteDaUrl, apagarSessoesDeTela, ARQUIVO_PREVIEW_ATIVO, avaliarLimiteDeProvas, blocoDeProvasDeTela, carimboDaPasta, decidirLoginDaChamada, executarNaTela, fichaComPreview, gravarHistoricoDeProvas, lerConfigNavegador, lerHistoricoDeProvas, lerPreviewAtivo, LOGIN_DO_PREVIEW, somarProvaAoHistorico, TEXTO_DE_ENTRADA_DO_PREVIEW, type ConfigNavegador, type PreviewAtivo, type ResultadoDeTela } from './navegador'
import { prepararEnvDeTesteDosClones } from './envDeTeste'
import { paragrafoDasProvasDeTeste, provasDaSessao, rotuloDaFase, type ProvasDaSessao } from './provasDeTeste'
import { apagarCacheDaAtividade, derrubarPreview, faseTocaInterface, lerConfigPreview, previewDePe, previewEmDiaComAArvore, subirPreview, subirPreviewDaArvore, urlDoPreviewParaOCartao, varrerPreviews, type OpcoesDaDerrubada, type RepoParaOPreview } from './preview'
import { COMANDO_DO_ENSAIO, rodarEnsaioDaFase, type ResultadoDoEnsaio } from './ensaioDaFase'
import { esquecerSessaoDoPreview, obterSessaoDoPreview } from './sessaoDaApiDoPreview'
import { publicacoesDispensadasDoMerge, type RepositorioMergeado, ambienteTemQuemUse, ESPERA_DO_AMBIENTE_MS, motivoDaQueda, faseComOsArquivosDaFaseInteira, textoDaVoltaDoTeste, blocoDoCartaoDoMergeComAPublicacao, criarAmbienteDaAtividade, esperarAmbiente, faseDisparaAmbiente, faseTocaRepositorioCoberto, fasesForaDoAmbiente, motivoDeNaoDispararAmbiente, hostsDoAmbienteDePe, ambienteJaFicouDePe, lerRegistroDoAmbiente, origemDaAutorizacaoDaPublicacao, planoDePublicarDepoisDoMerge, provasInvalidadasPelaMudanca, publicarDepoisDoMerge, publicacoesDepoisDoMerge, recusaDePublicacaoDeRepositorioCoberto, situacaoDoAmbienteNaEntrega, type AmbienteDaAtividade, type CoberturaDoAmbiente, type PublicacaoDaHomologacao, type RelatoDoFechamento, type ResultadoDaSubida, type SituacaoDoAmbienteNaEntrega } from './ambienteDaAtividade'
import { criarServidorEstrito, LIMITE_FRASE_PARA_O_JEAN } from './ferramentaEstrita'
import { avisoDeValoresAusentes, blocoDosCasosDaInstrucao, casosDaInstrucao, valoresAusentesDoDiff, valoresParaConferir } from './valoresDoTeste'
import { classificar } from './risco'
import { colunaDesconhecida, consultaDeColunas, paragrafoDasColunas, tabelasDaConsultaSql } from './sqlSchema'
import { planoParaRepublicar, backupQueOComandoApaga, backupsDoPlano, buildQueFaltaNoPlano, buildDaFichaQueFaltaNaPublicacao, recusaDoBuildDaFichaNaPublicacao, recusaDeCheckoutForaDaPublicacao, recusaDePublicacaoAntesDoReview, ehGitDeEscrita, MAX_ESCRITAS_SOLTAS_POR_FASE, recusaDeBuildQueFaltaNoPlano, perguntaSobreEstadoDoServidor, perguntaPedeAcaoNaTela, recusaDePerguntaDeAcaoNaTela, type PublicacaoDaFicha, recusaDeBackupApagado, recusaDeEscritaSolta, recusaDePerguntaSobreOServidor, textoDaReceita } from './receitaDePublicacao'
// Item 5 da reavaliação (2026-10-26): `simular_guarda` chama a MESMA função de decisão que o envelope da sessão chama (`decidir`).
import { decidir } from './envelope'
import { juntarSaidaCrua, motivoDeRecusaDoCru } from './agentes/observar-cru'
import { comandoDeTesteParaRodar, comandosDeclarados, comandosDoRevisor, ehComandoDeTeste, linhaDoComandoDaMaquina, paragrafoDasVerificacoes } from './comandosDeTeste'
import { dockerfilesParaImagem, imagensDockerDoTexto, imagensFaltando } from './dockerImagens'
import { estimarCustoUsd, PRECOS_USD_POR_MILHAO } from './custos'
import { REGRA_DE_IDIOMA } from './metodologia'
// G.29 (PLANO-G29 §0.4): o código novo dos agentes nasce em módulos próprios e entra aqui por fiação mínima — handlers
// (`ferramentas-*.ts`), descrições (`descricoes.ts`) e o estado em arquivos (`estado.ts`). Nada deles importa este arquivo.
import type { Momento, Papel } from './agentes/papeis'
import { blocoDosDadosCriados, escreverSpec, lerPendencias, lerQa, lerSpec, listarAchados, marcarDestinoDoAchado, triagemAberta, type TesteJson } from './agentes/estado'
import {
  ACRESCIMO_ACRESCENTAR_FASE,
  ACRESCIMO_APROVAR_SPEC,
  ACRESCIMO_APROVAR_SPEC_DA_PO,
  ACRESCIMO_OBSERVAR_PROJETO_DA_PO,
  ACRESCIMO_CONCLUIR_ATIVIDADE,
  DESCRICAO_CONFERIR_CORRECAO,
  ACRESCIMO_DEFINIR_FASES,
  ACRESCIMO_EXECUTAR_FASE,
  ACRESCIMO_EXECUTAR_FASES,
  ACRESCIMO_INICIAR_ATIVIDADE_SEM_PO,
  ACRESCIMO_MARCAR_FASE,
  ACRESCIMO_PERGUNTAR_AO_JEAN,
  ACRESCIMO_REABRIR_FASE,
  ACRESCIMO_REVISAR_MUDANCA,
  ACRESCIMO_SUBIR_PREVIEW,
  ACRESCIMO_TESTAR_NA_TELA,
  DESCRICAO_CHAMAR_API,
  DESCRICAO_DADOS_DE_TESTE,
  DESCRICAO_DECIDIR_TESTE,
  DESCRICAO_LER_DIFF_DA_FASE,
  DESCRICAO_VER_TELA,
  DESCRICAO_DOCUMENTAR,
  DESCRICAO_CLASSIFICAR_REPROVACAO,
  DESCRICAO_ENTREGAR_PARA_QA,
  DESCRICAO_ENTREGAR_PARA_REVISAO,
  DESCRICAO_LIBERAR_PUBLICACAO,
  DESCRICAO_ENTREGAR_VEREDITO_QA,
  DESCRICAO_JULGAR_FASE,
  DESCRICAO_PEDIR_TRIAGEM,
  DESCRICAO_REGISTRAR_ACHADO,
  DESCRICAO_REGISTRAR_PENDENCIAS,
  DESCRICAO_RESPONDER_TRIAGEM,
  TETOS_DOS_AGENTES
} from './agentes/descricoes'
import { ehDocumentacao as ehDocumentacaoDoAgente, ehDocumentacaoDeFase, modeloDaDocumentacao, mudancaDeCodigoDesdeOFinal, recusaDeFasesSoDeDocumentacao, type BaseDaDocumentacao } from './agentes/documentacao'
import { blocoDoAvisoDaDocumentacaoDaVerdade, executarSemLancar, linhaDaDocumentacaoDaVerdade, registrarPendenciaSeAUltimaPassadaFalhou, rodarDocumentacaoDaVerdade, type RepositorioParaAVerdade } from './agentes/documentacaoDaVerdade'
import {
  BLOCO_DE_IMPASSE_DO_DEV,
  criarVigiaDeImpasse,
  FRASE_DO_REVISOR_SOBRE_BLOQUEIO,
  intervaloDoImpasseMs,
  relatoDeImpasse,
  relatoDeDuvida,
  ehDuvidaDoDev,
  textoDaRespostaAoDev,
  respostaDispensaOTeste,
  tetoDeImpasseDaFaseMs,
  textoDoImpasse,
  type ImpassePersistido
} from './agentes/impasse'
import {
  arquivosTocadosPelaAtividade,
  fasesQueTocaramOsMesmosArquivos,
  mesmoArquivoDaFase,
  problemaDaCorrecaoDoTechlead,
  TETO_DE_CORRECOES_DO_TECHLEAD
} from './agentes/correcao-do-techlead'
import {
  arquivosTocadosNaFase,
  blocoDePadroesEVerificacaoParaODev,
  checagensEstaticasRapidas,
  testesRapidosDaFase,
  blocoDePadroesParaOTechlead,
  blocoDoPacoteDoDev,
  blocoDaEvidenciaDaProvaParaODev,
  blocoDaTentativaAnterior,
  blocoDoRepositorioParaODev,
  blocoDosTrechosCitados,
  blocoDoTesteDecididoParaODev,
  blocoJaDecididoParaODev,
  blocosTocadosEntreSnapshots,
  comandoDeFumaca,
  // Regra do teste (decisão do Jean, 28/10): o techlead decide o teste da fase antes de `executar_fase`.
  comandoDoTesteDecidido,
  decidirTeste,
  ESQUEMA_DECIDIR_TESTE,
  ESQUEMA_LER_DIFF_DA_FASE,
  lerDiffDaFase,
  faseExigeTesteDecidido,
  recusaSemTesteDecidido,
  sugestaoDeDecisaoDoPlano,
  testesExistentesDaArea,
  gravarPromptDoDev,
  verificacaoReaproveitavel,
  contarPacoteComoObservacao,
  entregarParaQa as entregarParaQaDoTechlead,
  entregarParaRevisao as entregarParaRevisaoDoTechlead,
  classificarReprovacao,
  ESQUEMA_CLASSIFICAR_REPROVACAO,
  ESQUEMA_ENTREGAR_PARA_QA,
  ESQUEMA_JULGAR_FASE,
  ESQUEMA_PEDIR_TRIAGEM,
  ESQUEMA_REGISTRAR_ACHADO,
  fecharVerificacao,
  falhasQueVoltamAoDev,
  pedidoDaVoltaDaVerificacao,
  TETO_DE_VOLTAS_DA_VERIFICACAO,
  gravarBaseDaVerificacao,
  lerBaseDaVerificacao,
  conferirRespostaAoDev,
  fasesDeAmbienteComLogin,
  gravarRascunhoDoPlano,
  lerRascunhoDoPlano,
  aplicarAjustesAoRascunho,
  DICA_DO_RASCUNHO,
  gravarPacoteDaFase,
  gruposEntreRepositorios,
  julgarFase,
  snapshotAnterior,
  pedirTriagem,
  problemaDosPadroes,
  registrarAchado,
  rodarVerificacoes,
  textoDoComandoCortado,
  areasDaFaseParaRodar,
  arquivosMudadosEntreFotos,
  resumirRelatoDoDev,
  statDoDiff,
  statusParaODev,
  type ContextoDeAgentes,
  type AreaParaRodar,
  type FotoDaArvore,
  type GanchosDoJulgamento,
  type ResultadoDeVerificacao
} from './agentes/ferramentas-techlead'
import { quantosFalharam, soTempoEsgotado, vermelhosAceitos, vermelhosDaSaida, vermelhosJaConhecidos } from './vermelhosDaSuite'
import { avisoDosAmbientesForaDaBase } from './ambientesForaDaBase'
import { chamarApi, dadosDeTeste, DESCRICAO_LER_TELA_NO_CODIGO, ESQUEMA_CHAMAR_API, ESQUEMA_DADOS_DE_TESTE, ESQUEMA_ENTREGAR_VEREDITO_QA, ESQUEMA_LER_TELA_NO_CODIGO, ESQUEMA_VER_TELA, entregarVereditoQa, lerTelaNoCodigo, linhaDaFichaDeQa, linhasDosCriteriosParaAQa, mascararSegredosConhecidos, problemaDeProvaPeloJean, segredosDoProjeto, verTela } from './agentes/ferramentas-qa'
// G.29 melhorias por agente, bloco 4 (itens 14 a 17): as travas da PO no `aprovar_spec` e o discovery dela sem código (`observar_projeto`).
import {
  primeiroComandoQueLeCodigo,
  // PENDENCIAS-V2 H (rodada 0): regravar UMA seção da SPEC por vez.
  secaoDaSpecNomeada,
  SUGESTAO_DE_REGRAVAR_UMA_SECAO
} from './agentes/ferramentas-po'
// 15/11 (avaliação de 14/11, foco 1.1): a SPEC inteira numa chamada estruturada (escrever_spec) e a conferência do aprovar_spec pelo spec.json.
import { aprovarPlano, avisoDaFaseDeAmbienteQueAbreCaminho, definirFases, esquemaAprovarPlano, esquemaDefinirFases, linhaDeAgoraComAmbienteEmCurso, recusaDeFaseDeCodigoComAmbienteEmCurso } from './agentes/ferramentas-plano'
import { blocoDosCriteriosSemProvaExecutada } from './agentes/prova-executada'
import { aprovarSpec, DESCRICAO_ESCREVER_SPEC, ESQUEMA_ESCREVER_SPEC, escreverSpecEstruturada, esquemaAprovarSpec } from './agentes/ferramentas-spec'
import type { CamposDosGates, GanchosDosGates } from './agentes/contexto-dos-gates'
import {
  acrescentarAoPlanoJson,
  
  
  
  
  
  
  
  ESQUEMA_RESPONDER_TRIAGEM,
  
  
  
  montarSpecJson,
  paralelizavelDoPlano,
  avisosDePadroesExigidosPeloClaudeMd,
  // PENDENCIAS-V2 D1 e K (rodada 0, 28/10): o aviso do login da ficha numa atividade com preview, e o critério de documentação fora do "sem fase".
  ajustarAvisoDeCriteriosSemFase,
  avisosDeLoginDaFichaNoPreview,
  criteriosDeDocumentacao,
  
  
  
  
  
  problemasDeComoProvar,
  problemasDeLinhaDepois,
  problemasDoPlano,
  recusaDeFaseSoDeSuite,
  fasesNovasDeApiSemEnsaio,
  rotasDoEnsaioDaFase,
  responderTriagem,
  textoDosGrupos
} from './agentes/ferramentas-triagem'
import {
  achadosDaFilaSemDestino,
  areasDoMapaParaArquivos,
  blocoDaDocumentacaoNoCartao,
  blocoParaDocumentarNoCartao,
  blocoDaQaNoReview,
  conferirCorrecao,
  liberarPublicacao,
  ESQUEMA_CONFERIR_CORRECAO,
  ESQUEMA_DOCUMENTAR,
  ESQUEMA_REGISTRAR_PENDENCIAS,
  // PENDENCIAS-V2 Q (rodada 0): o pedido ao revisor fica em prompts/revisor-N.md, como o do dev.
  gravarPromptDoRevisor,
  paragrafoDasVerificacoesDaCasa,
  pedidoDeTestesPorArea,
  pedidoDaDocumentacao,
  documentacaoDitadaNoPedido,
  registrarPendencias,
  textoDasPendencias,
  validarDocumentar,
  // FLUXO-V3 F4: o que o fechamento deixa para o documentador de fundo (`observacoes/para-documentar.md`).
  ARQUIVO_PARA_DOCUMENTAR,
  TETO_PARA_DOCUMENTAR,
  textoParaDocumentar,
  // Avaliação de 30/10 (C1, C6): a suíte do review e a prova da impressão digital.
  PEDIDO_DA_LINHA_DA_SUITE,
  recusaDeConferenciaSemProva,
  suiteDoReviewPendente,
  suiteDaPlataformaCobre,
  suiteVelhaNoMerge,
  reposComSuiteVelha,
  suiteJaMedida,
  contratoNovoNoDiff,
  notaDasSuitesInteiras,
  paragrafoDaVerificacaoJaRodada,
  verificacoesQueFaltam,
  type VerificacaoJaRodada,
  respostaQueAceitaVermelho,
  suiteDoVeredito,
  type RepositorioParaDocumentar
} from './agentes/ferramentas-fechamento'
import { criarClienteVercel, type ClienteVercel } from './vercel'
import type { PoliticaDeAcessos } from './acessos'
// G.17 §A: só o tipo (apaga na compilação) — as opções que `perguntar_ao_jean`
// oferece ao Jean, mesma forma que a tela e `trabalho.ts` usam.
import type { Boletim, OpcaoDaArquiteta } from '../shared/types'

// Reexportado para o bundle da ponte carregar junto (`arquiteta.bundle.mjs`
// é o único `import()` dinâmico que `ponte-arquiteta.mjs` já faz — ver o
// comentário lá) e para `scripts/testar-custo.mjs` importar do mesmo lugar
// que a VPS usa de verdade, e não de um segundo caminho de carregamento.
export { estimarCustoUsd, PRECOS_USD_POR_MILHAO, ehMarcadorDeIndefinicao, extrairObjetivoDaSpec }
// G.22 (fase 4/5, docs/G22-INTEGRACOES-E-ACESSOS.md): reexportado pelo MESMO
// motivo — `ponte-arquiteta.mjs` importa `lerFicha`/`planoDeIntegracoes` do
// bundle `arquiteta.bundle.mjs`, sem precisar de uma entrada de build própria
// para `acessos.ts`.
export * from './acessos'
// docs/PLANO-MULTI-REPO.md (fase 1): `ponte-arquiteta.mjs` valida a lista de
// repositórios do pedido e monta o bloco do prompt com estas funções.
export * from './repositorios'
// 2026-10-22: o bloco "Contexto do projeto" (regras, decisões em vigor, últimas
// atividades) que a ponte põe no prompt de sistema de toda sessão.
export * from './contextoDoProjeto'
// Bloco 4 (2026-10-26): reexportados para os testes importarem do MESMO bundle que a VPS carrega.
export * from './indiceDoAmbiente'
export * from './estadoDaVpn'

/**
 * As ferramentas da ARQUITETA — o ciclo de atividade rodando DENTRO da VPS
 * (etapa 8.4b, docs/G8-MIKOSHI-SERVIDOR.md §0.6.3).
 *
 * Por que este arquivo existe separado do `ferramentas.ts`: a 8.4 destacou a
 * *fase*, mas quem chama a fase seguinte é o `executar_fase` — uma ferramenta
 * que a arquiteta invoca, e a arquiteta era a conversa no Windows. Fechar o
 * notebook no meio de uma atividade de cinco fases deixava a fase 2 terminar
 * sozinha e o trabalho parar ali. Aqui o ciclo inteiro (colher evidência,
 * julgar, disparar a próxima) mora na mesma máquina que a execução, e sobrevive
 * ao app fechar exatamente como a sessão da 8.4 sobrevive.
 *
 * O que NÃO vem junto, de propósito: `listar_projetos`, `onboarding_projeto`,
 * `discovery_projeto`. O registro de projetos continua local — a arquiteta
 * recebe os dados do projeto no hand-off (`ProjetoDaArquiteta`).
 *
 * E o encanamento remoto some: rodando na VPS, o `host !== 'local'` da 8.1b
 * (SSH para escrever, ramo remoto do `caminhoIA`) colapsa para `fs` e
 * `child_process` comuns. Recriar SSH dentro da VPS seria um segundo caminho
 * para a mesma coisa.
 */

/**
 * Modelo padrão do REVISOR — um degrau acima do executor (item 8 da
 * metodologia): sessão nova com o mesmo modelo repete o mesmo ponto cego, e
 * "olhos frescos" (item 5) inclui o modelo, não só a sessão.
 */
const MODELO_REVISOR = 'claude-opus-5-5'

/**
 * G.27 §3 (item 1, "Contrato do revisor") — a MESMA frase nos dois pedidos de
 * review (`criarRevisorDeFundo`, abaixo, e `revisar_mudanca`): cada achado
 * começa com um dos QUATRO marcadores, e `extrairAchados`/`classificarGravidadeAchado`
 * leem exatamente isto para gravar `gravidade`. Uma frase só, repetida —
 * nunca reescrita diferente num lugar e no outro, para o revisor nunca ver
 * duas versões da mesma régua.
 *
 * Decisão do Jean (2026-10-24): a régua ganhou o `[endurece]` e o "Risco:". Em 24/10 a busca de cliente gerou
 * sete atividades encadeadas numa tarde, cada review final achando mais um caso raro da mesma família (corridas
 * improváveis) e promovendo-o a `corrige`/`bloqueia`. Sem um nível para "caso raro", todo achado competia pela
 * mesma fila de atividades novas. O revisor julga o diff contra a SPEC; o que acha fora do pedido, ou em código
 * que a atividade não tocou, vai SEM marcador (`nota`) — contexto, nunca decisão pendente.
 */
const FRASE_NIVEIS_DE_ACHADO =
  'Cada achado começa com "[bloqueia]", "[corrige]", "[endurece]" ou "[nit]". ' +
  '[bloqueia]: quebra o objetivo da SPEC ou um fluxo comum de uso, perde ou troca dado, é inseguro, ou contradiz a SPEC/.IA. ' +
  '[corrige]: está certo, mas abaixo do padrão da casa, no que esta atividade tocou. ' +
  '[endurece]: caso raro — janela curta, combinação improvável de ações, robustez além do pedido; não quebra o objetivo nem um fluxo comum. ' +
  '[nit]: polimento. ' +
  'Todo [bloqueia], [corrige] e [endurece] termina com "Risco: <com que frequência acontece>; <qual o dano>; <quanto dura a janela, se houver>". ' +
  // PENDENCIAS-V3 1.33 (BH): o [bloqueia] "corrija a fórmula" sem a correção custou 53 min e US$ 7,42 do dev na quinta atividade da REIN.
  `${FRASE_DO_REVISOR_SOBRE_BLOQUEIO} ` +
  'Você julga o diff contra a SPEC: o que achar em código que esta atividade NÃO tocou, ou fora do pedido, escreva SEM marcador (vira nota, não achado). ' +
  // 06/11 (terceira atividade teste): a nota "prazo/adiar não movem o dia-alvo é consequência da decisão do Jean" virou regra no
  // README como se ele tivesse decidido; ele só decidiu o mês curto.
  'Comportamento que o usuário vê e que a SPEC não decide (outro comando agindo sobre o que a atividade criou) você aponta como "a SPEC não decide", nunca como consequência de uma decisão do Jean.'

/**
 * Caminho da ponte dos ambientes do DKT (docs/G8.8-AMBIENTE-DKT.md, Fase 3 do
 * G.8.8a) — mora numa variável e não num literal dentro do `import()` de
 * propósito: ver o comentário em `consultar_ambiente`.
 */
const CAMINHO_AMBIENTE_MJS = './ambiente.mjs'
/** O único botão que faz `executar_no_ambiente` rodar o comando (o texto da resposta começa por ele). */
const ROTULO_EXECUTAR_NO_AMBIENTE = 'Executar'
/**
 * PENDENCIAS-V3 1.28 (BC, prova da P2b, 29/10): o reload do php8.5-fpm exige sudo, que a guarda recusa sempre, e o techlead não
 * tinha como pedir ao Jean — foi triagem (Haiku, sessão nova, US$ 0,53, duas trocas de perna) para um `perguntar_ao_jean` cujo
 * cartão dizia "Faça o reload": um clique que não roda nada e que a Arquiteta tomou como feito. Comando que é do Jean (sudo,
 * systemctl, service) vira o cartão "faça você", de CONFIRMAÇÃO no passado — "Rodei" / "Ainda não" —, e a atividade só segue
 * com o "Rodei", que é relato dele: quem chamou mede em seguida (`ps -o pid,lstart,comm -C …`).
 */
const ROTULO_RODEI = 'Rodei'
const COMANDO_DO_JEAN = /^(?:sudo|doas|systemctl|service|reboot|shutdown)\b/i
/**
 * 09/11 (prova do preview ctrle): o techlead mandou `mysql -e "UPDATE …"` por executar_no_ambiente, o Jean clicou "Executar" e o
 * servidor negou (ERROR 1698: a plataforma não tem credencial de banco, e não deve ter). Foram 2 cartões e 1 triagem até o cartão
 * "rode você". Escrita no banco pelo cliente do MySQL/MariaDB é do Jean desde o primeiro cartão: o mesmo "faça você" do sudo.
 */
const SQL_DO_JEAN = /^(?:mysql|mariadb)\b/i
/**
 * Uma opção no imperativo, pedindo ao Jean uma ação fora da plataforma — o botão que não roda nada e passa por feito.
 * Sem "publicar"/"subir" (6.3, 07/11): publicar e subir preview são da própria atividade (`publicar_no_ambiente`,
 * `subir_preview`); a guarda recusou "Publicar a branch; QA antes do merge", uma decisão de plano, e a Arquiteta
 * desistiu da pergunta e planejou o contrário da própria recomendação.
 */
const OPCAO_NO_IMPERATIVO = /^(?:fa[çc]a|fazer|rode|rodar|execute|executar|reinicie|reiniciar|recarregue|recarregar|aplique|aplicar)\b/i
const PERGUNTA_DE_ACAO_NO_SERVIDOR = /\b(?:sudo|reload|recarreg\w*|reinici\w*|restart|systemctl|service|opcache|php-?fpm|no servidor)\b/i
/**
 * A pergunta que manda o Jean ligar a VPN ou desligar o timer dela (09/11, atividade do preview ctrle: "VPN religada e sem
 * timer", "Religuei sem timer", "Desliguei o timer"). Exportada para o teste seco.
 */
export function pedeAoJeanParaLigarAVpn(pergunta: string, opcoes?: { rotulo: string }[]): boolean {
  const texto = `${pergunta}\n${(opcoes ?? []).map((o) => o.rotulo).join('\n')}`
  // Sem \b antes: "ReinVPN" é uma palavra só.
  if (!/VPN\b/i.test(texto)) return false
  // A pergunta que a recusa manda fazer (outra máquina com o mesmo login derrubando esta) passa.
  if (/\boutr[ao] (?:m[aá]quina|computador|dispositivo|conex[aã]o)\b|\bmesmo login\b/i.test(texto)) return false
  return /\b(?:ligue|liguei|ligar|religue|religuei|religar|desativ\w* o (?:timer|limite)|deslig\w* o (?:timer|limite)|sem timer|sem o limite)\b/i.test(texto)
}

/** O único botão que faz `publicar_no_ambiente` rodar o plano (o texto da resposta começa por ele). Diferente de 'Executar' de propósito: um clique num comando avulso nunca vale para um plano. */
const ROTULO_EXECUTAR_O_PLANO = 'Executar o plano'
/** Comando de evidência é leitura: se demora mais que isso, não é leitura. */
const OBSERVAR_TIMEOUT_MS = 60_000
/**
 * Quantas chamadas do `observar_projeto` sem atividade aberta antes de
 * recusar. Cada chamada é um observador com até 10 comandos e 10 leituras de
 * pista; a orientação (CLAUDE.md, ambientes.json, .IA) cabe em uma ou duas —
 * o bastante para título e objetivo. O discovery acontece dentro da atividade.
 */
const LIMITE_OBSERVACOES_SEM_ATIVIDADE = 3
/** 08/11: a suíte inteira que a plataforma roda no fechamento (a do Ctrle7Web: 2115 testes em ~2,6 min na VPS). */
const TEMPO_DA_SUITE_NO_FECHAMENTO_MS = 20 * 60_000

/** Comando de TESTE do projeto (G23 §2) tem tempo maior — suíte real demora. */
const OBSERVAR_TESTE_TIMEOUT_MS = 5 * 60_000

// Sem o Fable: quem usa MODELOS é executor e revisor, e nenhum dos dois
// decide desenho (item 8). O Fable da arquiteta entra por outro caminho
// (`entregar_a_arquiteta`, pedido do Jean), não pela escolha de uma fase.
// 08/11 (6.4 da REIN): o degrau de baixo é o Haiku 5.5 — o dev de fase, com o contrato de quem só executa (ver modeloSugeridoParaFase).
const MODELOS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'] as const
type ModeloDeFase = (typeof MODELOS)[number]

/**
 * Caminhos de arquivo citados numa instrução de fase — entre crases
 * (`` `src/formatar.js` ``, o jeito que o padrão pede para instrução e teste
 * escreverem arquivo) OU soltos, com extensão reconhecível (1 a 8
 * caracteres depois do último `.`). Deduplicado — "toca `a.md` duas vezes"
 * é UM arquivo, não dois.
 */
const RE_ARQUIVO_NA_INSTRUCAO = /`?([\w./-]+\.[A-Za-z0-9]{1,8})`?/g

/** Um trecho inteiro entre crases — para separar EXEMPLO DE COMANDO (`` `node bin/x.js` ``) de citação de arquivo (`` `README.md` ``) dentro da mesma instrução. */
const RE_TRECHO_ENTRE_CRASES = /`([^`]*)`/g

/** G.25 §11 (rodada 4e, achado sem defeito virado defeito): um trecho entre crases que COMEÇA com um destes verbos é um exemplo de comando (`` `node bin/tarefa.js renomear 1 x` ``, `` `npm test` ``, `` `git diff --stat` ``, `` `grep -c foo README.md` ``) — o arquivo citado ali dentro é argumento do comando, não um arquivo que a fase vai TOCAR. */
const RE_COMANDO_DE_EXEMPLO = /^(node|npm|git|grep)\s/

/**
 * Neutraliza (apaga o conteúdo, preserva o tamanho) todo trecho entre
 * crases que é um exemplo de comando — antes de `arquivosCitados` procurar
 * arquivo, para um caminho citado só como ARGUMENTO de `node`/`npm`/`git`/
 * `grep` não contar como "arquivo tocado" pela fase (era o que fazia a
 * heurística de Haiku ver dois arquivos numa instrução que só toca um —
 * `README.md` fora de crase de comando, `bin/tarefa.js` só dentro do
 * exemplo `` `node bin/tarefa.js renomear 1 "..."` ``).
 */
/** O trecho "Documentação" do pedido do Jean (`historico.md` da atividade), para o subagente de `documentar`; `null` sem ele. */
function documentacaoDitada(pasta: string): string | null {
  try {
    return documentacaoDitadaNoPedido(readFileSync(join(pasta, 'historico.md'), 'utf8'))
  } catch {
    return null
  }
}

function neutralizarExemplosDeComando(instrucao: string): string {
  return instrucao.replace(RE_TRECHO_ENTRE_CRASES, (trechoCompleto, conteudo) =>
    RE_COMANDO_DE_EXEMPLO.test(conteudo.trim()) ? ' '.repeat(trechoCompleto.length) : trechoCompleto
  )
}

/**
 * 14/11 (ponto 5 da avaliação da semana, docs/AVALIACAO-PONTO-5-FERRAMENTAS.md): completa a fase acrescentada com o que o plano já sabe —
 * sem `comoProvar`, o da fase existente que atende o mesmo critério; sem `repositorio` (projeto com vários), o da fase que atende o mesmo
 * critério ou, sem ela, o único repositório onde existem todos os arquivos citados na instrução. Nada é inventado: sem fonte única, a fase
 * segue como veio (e a validação de sempre recusa). `notas` diz o que foi herdado, para a resposta.
 */
export function completarFasesDeCorrecao<F extends { instrucao: string; atende?: string | string[]; comoProvar?: string; repositorio?: string }>(
  fases: readonly F[],
  ativa: Pick<Atividade, 'fases'> | null | undefined,
  repositorios: ReadonlyArray<{ nome: string; pasta: string }>,
  existe: (caminho: string) => boolean = existsSync
): { fases: F[]; notas: string[] } {
  const notas: string[] = []
  const existentes = ativa?.fases ?? []
  const ids = (atende: string | readonly string[] | undefined): string[] =>
    (Array.isArray(atende) ? atende : typeof atende === 'string' ? atende.split(/[,;\s]+/) : []).map((x) => String(x).trim().toUpperCase()).filter(Boolean)
  const saida = fases.map((f, i) => {
    const meus = ids(f.atende)
    const irmas = meus.length ? existentes.filter((x) => ids(x.atende).some((id) => meus.includes(id))) : []
    let nova: F = f
    if (!f.comoProvar?.trim()) {
      const fonte = [...irmas].reverse().find((x) => x.comoProvar?.trim())
      if (fonte) {
        nova = { ...nova, comoProvar: fonte.comoProvar }
        notas.push(`a fase nova ${i + 1} herdou o comoProvar da fase ${fonte.numero}`)
      }
    }
    if (!f.repositorio && repositorios.length > 1) {
      const daIrma = [...new Set(irmas.map((x) => x.repositorio).filter((r): r is string => !!r))]
      let repo: string | undefined = daIrma.length === 1 ? daIrma[0] : undefined
      let como = repo ? `da fase que atende o mesmo critério` : ''
      if (!repo) {
        const citados = arquivosCitados(f.instrucao).filter((c) => !c.startsWith('/'))
        const onde = citados.length ? repositorios.filter((r) => citados.every((c) => existe(join(r.pasta, c)))) : []
        if (onde.length === 1) {
          repo = onde[0]!.nome
          como = `pelos arquivos citados (${citados.slice(0, 3).join(', ')})`
        }
      }
      if (repo) {
        nova = { ...nova, repositorio: repo }
        notas.push(`a fase nova ${i + 1} ficou no repositório ${repo}, ${como}`)
      }
    }
    return nova
  })
  return { fases: saida, notas }
}

export function arquivosCitados(instrucao: string): string[] {
  const semExemplosDeComando = neutralizarExemplosDeComando(instrucao)
  const vistos = new Set<string>()
  RE_ARQUIVO_NA_INSTRUCAO.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = RE_ARQUIVO_NA_INSTRUCAO.exec(semExemplosDeComando))) vistos.add(m[1])
  return [...vistos]
}

/**
 * G.28 §3 E9 (docs/G28-EVOLUCAO-DO-FLUXO-DA-ARQUITETA.md §3, "modelo por
 * fase mecânico"): a régua do item 8 da metodologia deixa de ser prosa e
 * vira FUNÇÃO PURA — mesma entrada, mesma saída, testável sem sessão nenhuma
 * (`scripts/testar-modelo-por-fase.mjs`).
 *
 * A régua:
 *  - Haiku 4.5 só quando a instrução tem até 400 caracteres E cita um
 *    ÚNICO arquivo (fase mecânica de 1-2 passos, item 8 "haiku só para o
 *    trivial") — INDEPENDENTE da extensão do arquivo e de a fase ter teste a rodar
 *    (G29 melhorias, item 21: quem roda o teste da fase é o harness, não o modelo — na atividade de 27/10 a fase 12, prosa de
 *    README, e a 13, dois casos de teste, rodaram em Sonnet só porque tinham `teste`).
 *  - Sonnet 5 no resto — o padrão de sempre, documentação longa incluída.
 *  - Opus NUNCA sai daqui como sugestão de 1ª tentativa: é o degrau que só a
 *    Arquiteta pede (decisão de abordagem que o plano não fechou) ou que a
 *    2ª tentativa force subindo.
 *
 * G.25 §15 item 1 (rodada 4i, item d1) — ANTES desta rodada, "só cita
 * arquivo(s) `.md`/`.txt`" bastava sozinho para Haiku, sem olhar o tamanho
 * da instrução. A fase 6 do §15 (README, 640 caracteres) caiu nesse ramo e
 * escreveu o CONTRÁRIO da instrução — um README codifica regra de
 * comportamento, e Haiku errou numa fase de 37s que custou um ciclo de
 * review inteiro. Documentação deixa de ser motivo sozinho: só CURTA (<400)
 * e de um arquivo só continua indo para Haiku (edição mecânica, tipo
 * acrescentar uma linha a uma lista); documentação longa vai em Sonnet como
 * qualquer fase.
 *
 * A 2ª tentativa (ou mais — `tentativa >= 2`, `Fase.tentativa`) sobe UM
 * degrau na escada `MODELOS` em relação ao que a régua acima sugeriria: a
 * primeira tentativa falhou, e repetir o modelo que errou é repetir o erro
 * (item 8, "a segunda tentativa sobe um degrau"). Sonnet já no topo (opus)
 * fica em opus — não há degrau acima dele.
 *
 * `fase` pede só `instrucao` (não a `Fase` inteira) para o teste seco não
 * precisar montar um objeto completo — é o único campo que a régua lê.
 */
export function modeloSugeridoParaFase(
  fase: { instrucao: string },
  tentativa: number
): { modelo: ModeloDeFase; motivo: string } {
  // 08/11 (6.4 da REIN; decisão do Jean: o que importa é tempo, com a mesma qualidade): TODA fase começa no Haiku 5.5, com esforço baixo
  // e o contrato do dev que só executa. Medido na VPS repetindo os pedidos reais: DEV 9 (caso comum) 46-61 s contra 85-118 s do Sonnet
  // e 2 min 19 s na atividade; DEV 7 (instrução contraditória) 22 s até a DÚVIDA certa, contra 21 min na atividade e 320 s do Sonnet;
  // DEV 3 (formulário novo) 28 s até a DÚVIDA de desenho que o Sonnet decidiu sozinho em 353 s. O Haiku 4.5, na DEV 9, levou 155 s.
  // A régua antiga ("curta e de um arquivo" no Haiku 4.5) saiu com ele. O degrau da 2ª tentativa continua: teste vermelho sobe ao Sonnet.
  const base: ModeloDeFase = 'claude-haiku-5-5'
  const motivoBase = 'sugerido (padrão do dev: Haiku 5.5, que executa e pergunta)'
  void fase

  if (tentativa < 2) return { modelo: base, motivo: motivoBase }
  const indiceBase = MODELOS.indexOf(base)
  const subiu = MODELOS[Math.min(indiceBase + 1, MODELOS.length - 1)]
  return {
    modelo: subiu,
    motivo: `${motivoBase} — ${tentativa}ª tentativa, subiu um degrau para ${subiu}`
  }
}

/**
 * G.28 §3 E9 — aplica `modeloSugeridoParaFase` contra um `modelo` que a
 * Arquiteta pediu explicitamente: ela pode SUBIR em relação ao sugerido,
 * nunca descer (item 8: "você pode subir, nunca descer"). Pedir um degrau
 * abaixo é IGNORADO — mantém o sugerido — e o retorno carrega o aviso para
 * ela ver que foi ignorado (mesma régua do review final ignorando um modelo
 * pedido abaixo de Opus, `avisoModeloIgnorado` em `revisar_mudanca`).
 */
/**
 * A tentativa que conta para a régua do modelo. 04/11: só o teste vermelho sobe o degrau. Nas fases 4 e 5 do serviço, da 2ª à 5ª tentativa foram
 * em Opus para trocar comentário, e US$ 12 foram embora nisso. Fora do teste vermelho, quem pede um modelo maior é o techlead (`modelo`).
 */
export function tentativaParaOModelo(fase: { tentativa: number; impasse?: unknown; testeAnteriorFalhou?: boolean }): number {
  if (!fase.testeAnteriorFalhou) return 1
  return fase.impasse ? Math.max(1, fase.tentativa - 1) : fase.tentativa
}

export function resolverModeloDaFase(
  instrucao: string,
  tentativa: number,
  pedido: string | undefined
): { modelo: ModeloDeFase; motivo: string; aviso: string } {
  const sugestao = modeloSugeridoParaFase({ instrucao }, tentativa)
  if (!pedido) return { ...sugestao, aviso: '' }
  const indicePedido = MODELOS.indexOf(pedido as ModeloDeFase)
  const indiceSugerido = MODELOS.indexOf(sugestao.modelo)
  if (indicePedido >= indiceSugerido) {
    return {
      modelo: pedido as ModeloDeFase,
      motivo: indicePedido > indiceSugerido ? `pedido pela Arquiteta, acima do sugerido (${sugestao.modelo})` : sugestao.motivo,
      aviso: ''
    }
  }
  return {
    ...sugestao,
    motivo: sugestao.motivo,
    aviso: `\n\n[Você pediu o modelo "${pedido}" para esta fase, mas a régua mecânica sugere "${sugestao.modelo}" — descer do sugerido não é permitido (item 8 da metodologia, G.28 §3 E9); mantive "${sugestao.modelo}".]`
  }
}

/**
 * Pistas de que uma atividade nasce de um problema visto em HOMOLOG/PRODUÇÃO
 * (2026-09-10, item 18 do PONTOS-FRACOS-ARQUITETA.md — liga `arquiteta:homolog`).
 *
 * Heurística de texto, não certeza — o sinal certo é o campo `ambiente` de
 * `iniciar_atividade` (quem preenche é a própria arquiteta, de propósito).
 * Este regex é o reforço para o caso em que ela ainda NÃO preencheu: é
 * exatamente esse caso que a seção situacional existe para evitar ("colha
 * evidência com consultar_ambiente antes do SPEC, e abra com `ambiente`").
 * "produto"/"reproduzir" não casam — falta o "ção"/"çao" depois de "produ".
 */
const RE_HOMOLOG = /homolog|produ[cç][aã]o|\bprod\b/i

/**
 * G.15 (d), docs/G15-VELOCIDADE-DA-COMUNICACAO.md §5: a descrição do campo
 * `fraseParaOJean`, IGUAL nas quatro ferramentas que param a arquiteta
 * esperando o Jean ou o avisam (`aprovar_plano`, `perguntar_ao_jean`,
 * `concluir_atividade`, `cancelar_atividade`) — texto único, de propósito
 * (§0.3.2: dois textos quase iguais é o segundo lugar que desatualiza).
 *
 * Decisão do Jean (2026-09-11): "sempre que ela for entrar numa fase que
 * precisa de ação minha, ela já gera a frase que precisa ser passada para
 * mim" — em vez de a Mikoshi gastar um turno de modelo só para parafrasear
 * um aviso de template (o achado do §3(d) do documento: ~2,3-2,7s medianos
 * por notificação, o maior número medido nele). Quem escreve a frase agora é
 * a PRÓPRIA arquiteta, no mesmo instante em que decide parar — ela é quem
 * tem o contexto fresco, não um segundo modelo lendo o resumo depois.
 */
const DESCRICAO_FRASE_PARA_O_JEAN =
  'A frase que a Mikoshi vai FALAR ao Jean, em voz alta, no instante em que você parar — uma ou duas frases, na primeira pessoa como se fosse a Mikoshi falando dele para ele (\'A arquiteta do <apelido DESTE projeto> terminou o plano e quer o seu ok: são cinco fases, sem nada decidido por conta própria.\' — o apelido do projeto em que você está; 02/11: um cartão da REIN saiu "do DKT", copiado do exemplo), sem markdown, sem jargão de ferramenta, com o essencial que ele precisa saber ANTES de abrir o plano.'

/**
 * G.24 A3: o teto de cada bloco (Consolidação, Resultado, Motivo do
 * cancelamento) do TEXTO do aviso de conclusão/cancelamento — o que
 * `opts.avisar` grava e a Mikoshi mostra ao Jean. Antes desta etapa era 500
 * (concluir) fixo, cortado com `.slice` cru — no meio da palavra, sem marca
 * nenhuma. 1600 por bloco (dois blocos em `concluir_atividade`: ~3200, mais
 * a deriva e o custo, que são curtos) fica dentro dos ~4000 no total que a
 * análise recomendou, e cobre por completo o que a arquiteta costuma
 * escrever nesses campos — cortar deixa de ser o caminho comum.
 */
const LIMITE_BLOCO_AVISO = 1600

/**
 * G.25 §8 (docs/G25-LENTIDAO-DA-ARQUITETA.md §3 alavanca 1, "escrever para
 * máquina, não para leitor"): os TETOS de cada campo de ESCRITA da arquiteta
 * nas ferramentas do ciclo — a alavanca 1 da lentidão medida em 2026-09-13.
 *
 * O ACHADO que pediu isto: numa atividade de 32,7 minutos, a Arquiteta gerou
 * 126 mil caracteres de saída — `acrescentar_fase.motivo` até 6.600
 * caracteres (10 chamadas), `marcar_fase` (veredito em prosa) até 2.100 (13
 * chamadas), `registrar_atividade` até 6.800 (4 chamadas, a história e o
 * review escritas em prosa longa), `concluir_atividade` 3.800 × 3 (as duas
 * primeiras FALHARAM — ver o comentário de `concluir_atividade`, mais
 * abaixo, sobre por quê). A velocidade de geração do modelo (50-70
 * tokens/s) explica sozinha 9 a 12 dos ~15 minutos de condução.
 *
 * Cada limite abaixo virou o `.max()` do campo correspondente — não uma
 * recomendação na descrição, porque prosa se esquece e campo não (a mesma
 * lei que já vale para `teste`/`achados`/`consolidacao` nesta arquiteta). A
 * mensagem de recusa é sempre "campo + quantos caracteres vieram + o limite
 * + o que fazer" (`recusaDeLimite`, abaixo) — nunca "refaça", porque o que
 * já foi escrito continua valendo, só precisa ser dividido ou movido para um
 * arquivo.
 */
const LIMITE_VEREDITO_FASE = 200
const LIMITE_MOTIVO_FASE = TETOS_DOS_AGENTES.motivoDaFase
const LIMITE_INSTRUCAO_FASE = TETOS_DOS_AGENTES.instrucaoDaFase
const LIMITE_TESTE_FASE = TETOS_DOS_AGENTES.testeDaFase
// 1.500 custava de 4 a 5 tentativas por SPEC na REIN (21 e 22/10): a SPEC real fica entre 1.500 e 1.900.
const LIMITE_SECAO_REGISTRO = TETOS_DOS_AGENTES.secaoDoRegistro
/**
 * 25/10, primeira prova de tela da REIN: a seção "Discovery — o que existe hoje" estourou o teto comum duas vezes seguidas
 * (2.249 e 2.050 caracteres) e foi regravada até caber em 1.933 — cada regravação gera o texto todo de novo. O teto comum
 * existe pela VELOCIDADE (50-70 tokens/s: prosa longa a cada chamada é minutos de condução, ver o comentário de G.25 §8 acima), e
 * o alvo dele é prosa — veredito, motivo, história. O discovery é o contrário: medida (caminho:linha, contagem, SQL e o que ela
 * devolveu), escrita uma vez por assunto e a única coisa que a atividade seguinte (ou a retomada) reaproveita. Cortá-lo perde o
 * dado, não a prosa. 3.000 = o mesmo teto da "História da atividade" (o maior que a seção comum tem), com 33% de folga sobre
 * o maior caso medido; custa ~1.000 tokens (uns 15 s) e só quando o discovery é de fato grande. A SPEC não muda: vai ao cartão do Jean.
 */
const LIMITE_SECAO_DISCOVERY = TETOS_DOS_AGENTES.secaoDeDiscovery
const LIMITE_HISTORIA_ATIVIDADE = TETOS_DOS_AGENTES.historiaDaAtividade
// 1200 → 1600 em 28/10 (PENDENCIAS-V3 2.2): o resumo honesto de uma atividade de 2 h veio com 1529 e foi recusado.
const LIMITE_RESULTADO_CONCLUSAO = TETOS_DOS_AGENTES.resultadoDaConclusao
/** O nome exato de seção que a recusa por tamanho da SPEC sugere para o detalhe: `ehSecaoDeDiscovery` a reconhece, teto `LIMITE_SECAO_DISCOVERY`. */
const SECAO_DISCOVERY_SUGERIDA = 'Discovery — o que existe hoje'
/**
 * G.25 §10 item 2 (rodada 4d, 2026-09-14): a SPEC de uma atividade nascida de
 * `/exec-spec`/`/exec-plan` é o documento do Jean, LITERAL (`PREFIXO_EXEC` em
 * `ponte-arquiteta.mjs` manda registrar "o corpo LITERAL") — não é prosa da
 * arquiteta, que é o que `LIMITE_SECAO_REGISTRO` existe para conter. Uma SPEC
 * de verdade (docs/G21, padrão `padrao-spec-plan`) passa fácil de 1.500
 * caracteres; na medição de 09:29 uma SPEC de 2.164 caracteres estourou o
 * teto comum e obrigou a Arquiteta a dividir a chamada em duas. Usado só
 * quando a seção é a SPEC E a atividade tem `modo` (`registrar_atividade`,
 * abaixo) — seção comum de atividade exec continua em `LIMITE_SECAO_REGISTRO`.
 */
const LIMITE_SPEC_EXEC_PRONTA = 6000

/**
 * A FOLGA dos tetos de texto das ferramentas da Arquiteta: até 10% ACIMA do teto o texto é aceito (gravado/seguido como
 * sempre) e a resposta traz um aviso curto; acima disso, a recusa de sempre.
 *
 * Por que 10% (caso real, 25/10 à noite, REIN): recusa por tamanho virava de 3 a 6 voltas, e a Arquiteta aparava aos poucos
 * mesmo com a mensagem mandando "corte de uma vez" — SPEC 2.938 → 2.284 → 2.228 → 2.115 contra 2.000; instrução de fase 1.152
 * → 915 contra 800; `resultado` 1.398 contra 1.200; `fraseParaOJean` 338/349 contra 300. As que ficaram a menos de 10% do teto
 * (2.115, 2.198, 2.066 na SPEC; 915 na fase; 1.267 no resultado) eram texto bom, e cada volta regenerava o texto inteiro (de
 * 15 s a minutos de condução). O teto existe pela VELOCIDADE e não por segurança, então 10% a mais custa quase nada e uma
 * volta custa muito. Mais que isso volta a ser prosa longa, e aí a recusa vale.
 */
// 02/11 (B1 da REIN): ainda 4 recusas por tamanho, de 17% a 30% acima (SPEC 2.353, registro 2.502 e 2.343 contra 2.000; resultado 2.074
// contra 1.600), cada uma regerando o texto inteiro. A folga sobe para 20% (e 30% na segunda tentativa): metade delas teria passado.
const FOLGA_DE_TAMANHO = 0.2
/** O maior tamanho aceito para um teto: o teto + 20%, arredondado para baixo. */
export const tetoComFolga = (limite: number): number => Math.floor(limite * (1 + FOLGA_DE_TAMANHO))

/**
 * BT (AVALIACAO-FECHAMENTO-REIN, 30/10): a SEGUNDA tentativa do mesmo campo, logo depois de uma recusa por tamanho, ganha folga de
 * 15% (as duas reais passaram 10,8% e 11,8%; mais que isso volta a ser prosa longa, e a recusa vale). No fechamento da sexta atividade da REIN foram 4 recusas assim (instrução do documentar 1.769 → 1.330 contra 1.200; o texto do
 * registro 2.236 contra 2.000): a Arquiteta já tinha cortado o grosso e cada volta regenera o texto inteiro. Uma terceira tentativa
 * longa demais é recusada como sempre.
 */
const FOLGA_DA_SEGUNDA_TENTATIVA = 0.3
const JANELA_DA_SEGUNDA_TENTATIVA_MS = 10 * 60_000
const recusasRecentesDeTamanho = new Map<string, number>()
function tetoDaVez(campo: string, limite: number): number {
  const ultima = recusasRecentesDeTamanho.get(campo)
  return ultima !== undefined && Date.now() - ultima < JANELA_DA_SEGUNDA_TENTATIVA_MS ? Math.floor(limite * (1 + FOLGA_DA_SEGUNDA_TENTATIVA)) : tetoComFolga(limite)
}
function lembrarRecusaDeTamanho(campo: string): void {
  recusasRecentesDeTamanho.set(campo, Date.now())
}
/**
 * Os avisos de "passou do teto, mas coube na folga" da chamada em curso. Quem os produz (`validarTetos` e os pontos que medem
 * à mão) empurra aqui; quem os entrega é `entregar`, o ponto único de saída das ferramentas — assim nenhum handler precisa
 * lembrar de repassar o aviso, e uma chamada recusada por OUTRO motivo descarta o aviso (não gravou nada, nada a avisar).
 */
let avisosDeTamanhoPendentes: string[] = []
export function avisarTamanho(campo: string, n: number, limite: number): void {
  avisosDeTamanhoPendentes.push(
    `"${campo}" passou ${n - limite} caracteres do teto de ${limite} (veio com ${n}) — aceito desta vez, dentro da folga de 10%; da próxima vez mire em ${Math.floor(limite * 0.85)}.`
  )
}

/**
 * A recusa REPARADORA de um limite de escrita (G.25 §8 alavanca 5, "a
 * ferramenta que recusa deve dizer exatamente o que corrigir"): uma frase
 * só, com o CAMPO, quantos caracteres vieram (lido do próprio valor que
 * falhou, não um número fixo no texto), o LIMITE e a AÇÃO — nunca "refaça
 * tudo".
 *
 * Vira o segundo argumento de `.max()` no schema zod do campo — o SDK MCP
 * (`@modelcontextprotocol/sdk`, `validateToolInput`) formata cada issue como
 * `"<mensagem> at <campo>"` e devolve isso à arquiteta ANTES de a chamada
 * chegar ao handler da ferramenta (medido lendo
 * `node_modules/@modelcontextprotocol/sdk/dist/cjs/server/{mcp,zod-compat}.js`
 * — é esta camada, não o handler, que hoje recusa em silêncio genérico
 * "String must contain at most N character(s)" sem dizer o que fazer, e é a
 * causa mais provável das duas recusas seguidas de `concluir_atividade` em
 * 2026-09-13, ver o comentário lá).
 */
function recusaDeLimite(
  campo: string,
  limite: number,
  comoConsertar: string
): { error: (issue: { input?: unknown }) => string } {
  return {
    error: (issue) => {
      const n = typeof issue.input === 'string' ? issue.input.length : '?'
      // Quanto cortar, e para onde mirar: cortar "um pouco" a cada vez custou 5 tentativas seguidas (1.1 da REIN).
      const corte = typeof n === 'number' ? ` Corte pelo menos ${n - limite} caracteres — mire em ${Math.floor(limite * 0.85)}.` : ''
      return `"${campo}" com ${n} caracteres; o limite é ${limite} — ${comoConsertar}${corte}`
    }
  }
}

/** Irmã de `recusaDeLimite`, para o `.min()` — mesmo formato, mesma razão. */
function recusaDeMinimo(
  campo: string,
  minimo: number,
  comoConsertar: string
): { error: (issue: { input?: unknown }) => string } {
  return {
    error: (issue) => {
      const n = typeof issue.input === 'string' ? issue.input.length : 0
      return `"${campo}" com ${n} caracteres; o mínimo é ${minimo} — ${comoConsertar}`
    }
  }
}

/**
 * G.25 §12 item 3 (rodada 4f, docs/G25-LENTIDAO-DA-ARQUITETA.md §12) — a
 * amostra do "teste complexo" provou que `cancelar_atividade` com
 * `fraseParaOJean` acima de 240 caracteres AINDA devolvia o JSON cru do
 * validador do SDK MCP (`"code": "too_big", "maximum": 240`), apesar de a
 * rodada 4d já ter plantado `mensagemCampo` em todo check `.max()`/`.min()`
 * (`ferramentaEstrita.ts`, `aplicarChecksDeLimite`) — aquela correção
 * funcionou na medição de 09:29 e falhou de novo às 21:23, no mesmo campo.
 * A causa exata (qual camada ignora o `.error()` do check, e quando) deixou
 * de importar: nenhuma validação ANTES do handler é confiável para entregar
 * a mensagem reparadora ao modelo, porque pelo menos uma camada entre o
 * modelo e o handler (o `@modelcontextprotocol/sdk` do lado de quem chama)
 * pode formatar o erro sozinha, sem ler `issue.message`.
 *
 * A ÚNICA validação garantida de chegar ao modelo como TEXTO LEGÍVEL é a que
 * roda DENTRO do handler, depois que o parse (com um teto folgado, só de
 * segurança) já passou — porque aí a resposta é um `erro(...)` normal desta
 * ferramenta, não uma falha de schema. `validarTetos` é o jeito de fazer
 * isto sem repetir a checagem em cada handler: um objeto `{ campo: [minimo,
 * maximo] }` (com mensagens PRÓPRIAS opcionais nas duas pontas, quando o
 * genérico não basta), chamado no topo do handler, devolvendo a MESMA
 * mensagem que `recusaDeLimite`/`recusaDeMinimo` já formatam — só que como
 * texto normal, não como erro de schema.
 */
export function validarTetos(
  input: Record<string, unknown>,
  tetos: Record<string, readonly [minimo: number, maximo: number, comoConsertarMin?: string, comoConsertarMax?: string]>
): string | null {
  const avisos: Array<[string, number, number]> = []
  for (const [campo, config] of Object.entries(tetos)) {
    const [minimo, maximo, comoConsertarMin, comoConsertarMax] = config
    const valor = input[campo]
    // Campo ausente/opcional não preenchido, ou de outro tipo (o zod já
    // barrou tipo errado antes de chegar aqui) — nada para medir.
    if (typeof valor !== 'string') continue
    if (valor.length < minimo) {
      return recusaDeMinimo(
        campo,
        minimo,
        comoConsertarMin ?? 'complete esse campo e chame de novo com os outros iguais.'
      ).error({ input: valor })
    }
    // `maximo: Infinity` é "sem teto" — só o piso importa para este campo.
    if (Number.isFinite(maximo) && valor.length > tetoDaVez(campo, maximo)) {
      lembrarRecusaDeTamanho(campo)
      return recusaDeLimite(
        campo,
        maximo,
        comoConsertarMax ?? 'encurte esse campo e chame de novo com os outros iguais.'
      ).error({ input: valor })
    }
    // Dentro da folga de 10% (ver `FOLGA_DE_TAMANHO`): passa, com aviso — mas só se NENHUM outro campo recusar.
    if (Number.isFinite(maximo) && valor.length > maximo) avisos.push([campo, valor.length, maximo])
  }
  for (const [campo, n, maximo] of avisos) avisarTamanho(campo, n, maximo)
  return null
}

/**
 * O campo `fraseParaOJean`, repetido IGUAL em quatro ferramentas
 * (`aprovar_plano`, `perguntar_ao_jean`, `concluir_atividade`,
 * `cancelar_atividade`) — mesmo texto único de sempre (ver
 * `DESCRICAO_FRASE_PARA_O_JEAN`). G.25 §12 item 3: o schema NÃO valida mais
 * min/max (ver o comentário de `validarTetos`, acima) — só um teto MUITO
 * alto, de segurança (nunca deveria disparar num uso normal; se disparar, a
 * mensagem genérica do SDK é um mal menor aceito). O min(15)/max(`LIMITE_
 * FRASE_PARA_O_JEAN`) de verdade agora é `problemaFraseParaOJean`, chamado
 * no topo de cada handler.
 */
const campoFraseParaOJean = z
  .string()
  .max(20_000, recusaDeLimite('fraseParaOJean', 20_000, 'isso é grande demais até para um teto de segurança — releia o que você quis mandar.'))
  .describe(DESCRICAO_FRASE_PARA_O_JEAN)

/** 14/11 (ponto 3, mudança 1): a resposta do emissor aos pontos da conferência do chat — só na chamada depois da devolução dele. */
const campoConferencia = z
  .string()
  .max(20_000)
  .optional()
  .describe(
    'Só depois que o CHAT devolveu este cartão na conferência (a resposta anterior desta ferramenta diz isso): o que você fez com cada ponto — corrigido (e onde) ou mantido (e por quê). Vai ao Jean junto com os pontos. Fora disso, não mande.'
  )

/**
 * `branch` de `definir_fases` e `aprovar_plano` (bloco 6, 2026-10-24): troca o NOME da branch da atividade, só antes do ok do
 * plano. É parâmetro e não ferramenta própria porque a lista de ferramentas liberadas da Arquiteta (`ponte-arquiteta.mjs`) é
 * fechada por nome. Ver `renomearBranchDaAtividade`.
 */
const campoRenomearBranch = z
  .string()
  .min(1)
  .optional()
  .describe(
    'Só para TROCAR o nome da branch da atividade (o que foi dado em iniciar_atividade, ou o padrão feat/<slug>) — vale ANTES do ok do plano e recusa depois dele. Use quando o Jean pede outro nome ao ver a SPEC ou o plano: NÃO cancele a atividade para isso. O nome completo, pronto para "git checkout -B", com a mesma regra de iniciar_atividade (minúsculas, dígitos, "/", ".", "_", "-"). Sem este campo, o nome não muda.'
  )

/**
 * `contrato` de `aprovar_spec` e `aprovar_plano` (item 4 da reavaliação, 2026-10-25): a declaração de contrato que o gate exige em
 * atividade de desenvolvimento num projeto com vários repositórios. Opcional NO SCHEMA de propósito: a recusa de quem esqueceu
 * é do handler (`validarContrato`), que diz o que declarar — o erro genérico de schema não ensinaria nada. Em projeto de uma
 * pasta só, ou em atividade que não é de desenvolvimento, o campo é ignorado.
 */
const campoContrato = z
  .object({
    muda: z.boolean().describe('`true` se a atividade muda rota, campo, retorno, componente ou tipo exportado que OUTRO repositório do projeto usa; `false` se nada do que ela altera é consumido fora do repositório onde nasce.'),
    o_que: z.string().optional().describe('Com `muda: true`, obrigatório: o que muda no contrato, de qual para qual, em uma frase (ex.: "a busca leve de clientes deixa de devolver `id` e devolve `codcadgeral`"). Com `false`, opcional.'),
    nasce_em: z.string().optional().describe('O repositório onde a mudança nasce (nome da ficha). É o único dispensado de aparecer em `consumidores`. Sem isto, vale o `repositorio` que você passou ao procurar_consumidores; sem nenhum dos dois, todos precisam aparecer.'),
    consumidores: z
      .array(
        z.object({
          repositorio: z.string().describe('Nome do repositório, como na ficha do projeto (ver "Repositórios deste projeto").'),
          onde: z.string().describe('Onde ele usa o contrato que muda: arquivo:linha (o que a procura achou), ou "nenhum".'),
          como_procurei: z.string().describe('Como você chegou nisso: os termos do procurar_consumidores e o que leu. Obrigatório mesmo com "nenhum" — é o que diferencia "não usa" de "não olhei".')
        })
      )
      .optional()
      .describe('Com `muda: true`, UMA entrada para CADA outro repositório do projeto (os só leitura também).'),
    // REIN 27/10 23:57: a PO não tem procurar_consumidores; sem este campo ela só tinha o formato da Arquiteta e declarou `muda: false` sem olhar.
    confirmar_pela_arquiteta: z
      .boolean()
      .optional()
      .describe('SÓ A PO: `true` deixa a procura de consumidores para a Arquiteta (você não tem procurar_consumidores). Com ele você diz `muda` e `o_que` e NÃO lista `consumidores`; o contrato fica pendente e a Arquiteta o completa em aprovar_plano. A Arquiteta não usa este campo.')
  })
  .optional()
  .describe(
    'Só em atividade de DESENVOLVIMENTO num projeto com vários repositórios — obrigatório lá, ignorado nos outros casos. A declaração de contrato: `{ muda: false }`, ou `{ muda: true, o_que, nasce_em, consumidores: [{ repositorio, onde, como_procurei }] }` com uma entrada por outro repositório, e só depois de rodar procurar_consumidores. PO: `{ muda, o_que, confirmar_pela_arquiteta: true }`, sem consumidores — a Arquiteta procura e completa no plano. Vai para o SPEC.md, para o cartão do Jean e para o pedido do revisor final.'
  )

/** Esta atividade precisa da declaração de contrato? Desenvolvimento, num projeto com vários repositórios (`ehMultiRepo`). */
export function exigeContrato(opts: { projeto: Parameters<typeof ehMultiRepo>[0] }, a: Pick<Atividade, 'tipo'>): boolean {
  return a.tipo === 'desenvolvimento' && ehMultiRepo(opts.projeto)
}

/**
 * O trecho do pedido do review FINAL quando a SPEC declarou `muda: true`: os consumidores que a Arquiteta listou, e a ordem de
 * conferir cada um. Consumidor quebrado é `[bloqueia]` (a régua de `FRASE_NIVEIS_DE_ACHADO`: quebra um fluxo comum). Os "nenhum"
 * vão à parte — o revisor só os reabre se o diff der motivo, e a dúvida dele não some em silêncio.
 */
export function blocoDosConsumidoresNoReview(c: ContratoDaSpec): string {
  const nenhum = (onde: string) => /^(nenhum|nenhuma|nada)\b/i.test(onde.trim())
  const comUso = c.consumidores.filter((x) => !nenhum(x.onde))
  const semUso = c.consumidores.filter((x) => nenhum(x.onde))
  return [
    `**Esta atividade MUDA contrato que outros repositórios usam** (declarado na SPEC): ${c.oQue ?? '(sem descrição)'}${c.nasceEm ? ` — a mudança nasce em ${c.nasceEm}` : ''}.`,
    comUso.length
      ? `A Arquiteta procurou os consumidores com \`git grep\` nos vizinhos e declarou estes:\n${comUso.map((x) => `- ${x.repositorio}: ${x.onde} (como procurou: ${x.comoProcurei})`).join('\n')}`
      : 'A Arquiteta declarou que nenhum outro repositório consome o que muda.',
    'Confira CADA consumidor lendo o código dele, não o relato: ou ele foi ajustado NESTA atividade (cite o arquivo:linha do diff) ou continua compatível com o contrato novo (cite o trecho que mostra isso). **Consumidor quebrado é `[bloqueia]`.** Consumidor que você não pôde ler vai em "não consegui verificar", nunca em silêncio. ' +
      'Se achar um consumidor que a lista NÃO tem (procure o nome do que mudou nos outros repositórios), é achado — a lista pode estar incompleta.',
    ...(semUso.length ? [`Declarados SEM consumidor: ${semUso.map((x) => `${x.repositorio} (${x.comoProcurei})`).join('; ')}. Reabra só se o diff der motivo para duvidar.`] : [])
  ].join('\n\n')
}

/**
 * G.29: o que muda no destino dos achados do review final quando a atividade é conduzida por agentes (`agente` gravado). O texto
 * de sempre (acima, nas respostas de `revisar_mudanca`) é o do fluxo antigo — "UMA pergunta, atividade nova" — e continua
 * saindo igual para quem não tem agentes; aqui ele ganha a correção, em vez de ser reescrito: dois textos lado a lado
 * discordando seria onde a Arquiteta escolhe o errado, então a nota diz QUAL deles vale.
 */
function notaDoFluxoComAgentes(a: Pick<Atividade, 'agente'>): string {
  if (!a.agente) return ''
  return (
    '\n\n[Fluxo com agentes (G.29) — vale ESTE parágrafo, não a pergunta "Atacar agora / Deixar para depois" acima: o que está no ESCOPO da SPEC e o review apontou vira ' +
    'fase de correção (acrescentar_fase com origem review; o techlead corrige e entrega de novo, a QA não volta, e você roda o review final outra vez); o que está FORA do escopo ' +
    'vira PENDÊNCIA (registrar_pendencias, em lote, com o motivo; registrar: true só quando vale uma atividade própria). Achado de DOCUMENTAÇÃO (README, docs/, .IA) vira nota em `para_documentar`: ' +
    'o agente de documentação o trata no `concluir_atividade`, sem fase e sem novo review. Pergunte ao Jean só se uma pendência de nível bloqueia pede a decisão dele, e então faça UMA pergunta.]'
  )
}

/**
 * O gate da declaração: valida o `contrato` contra a ficha (`validarContrato`), contra as procuras que rodaram NESTA atividade,
 * e — passando — grava no estado e no `SPEC.md`. Recusado, nada é gravado.
 */
export function declararContrato(
  opts: { projeto: { repositorios?: RepositorioDoProjeto[] } },
  atividades: AtividadeService,
  bruto: unknown,
  modo: ModoDaDeclaracao = {}
): { ok: true; contrato: ContratoDaSpec } | { ok: false; mensagem: string } {
  const r = validarContrato(bruto, opts.projeto.repositorios ?? [], atividades.obterAtiva()?.procurasDeConsumidores ?? [], modo)
  if (r.ok) atividades.gravarContratoDaSpec(r.contrato)
  return r
}

/**
 * O contrato como vai ao `spec.json`. Só o que nasceu na PO e ficou a confirmar (`confirmarPelaArquiteta`) leva as marcas, `nasceEm` e os
 * consumidores: o fluxo sem PO continua gravando `{ muda, oQue }` como sempre.
 */
export function contratoParaOSpecJson(c: ContratoDaSpec): NonNullable<Parameters<typeof montarSpecJson>[1]['contrato']> {
  return {
    muda: c.muda,
    ...(c.oQue ? { oQue: c.oQue } : {}),
    ...(c.confirmarPelaArquiteta
      ? {
          confirmarPelaArquiteta: true,
          ...(c.pendenteDeConsumidores ? { pendenteDeConsumidores: true } : {}),
          ...(c.nasceEm ? { nasceEm: c.nasceEm } : {}),
          ...(c.consumidores.length ? { consumidores: c.consumidores } : {})
        }
      : {})
  }
}

/**
 * A Arquiteta completou o contrato que a PO deixou a confirmar: o `spec.json` (a passagem para o techlead e a QA) deixa de dizer
 * `pendenteDeConsumidores` e ganha `nasceEm` e `consumidores`. Atividade sem `spec.json` (anterior ao G.29): nada a atualizar.
 */
export function completarContratoNoSpecJson(pasta: string, c: ContratoDaSpec): string {
  const atual = lerSpec(pasta)
  if (!atual.ok) return ''
  const r = escreverSpec(pasta, { ...atual.valor, contrato: contratoParaOSpecJson(c) })
  return r.ok ? '' : `\n\n⚠ spec.json NÃO foi atualizado com os consumidores: ${r.erro}`
}

/**
 * `partir_de` de `iniciar_atividade` e `assumir_atividade` (bloco 6, 2026-10-24): repositório → branch do remoto de onde a
 * branch da atividade nasce, em vez de `origin/<base>`. Só em projeto com vários repositórios. Ver `validarPartirDe`.
 */
const partirDeSchema = z
  .record(z.string(), z.string())
  .optional()
  .describe(
    'Só em projeto com VÁRIOS repositórios: { "<repositório>": "<branch no remoto>" } — a branch da atividade nasce de origin/<essa branch> naquele repositório, em vez de origin/<base>, e o clone fica nela durante o discovery. Use para CONTINUAR o trabalho de uma atividade anterior cuja branch ainda não está na base (ex.: a anterior publicou `mikoshi/…` no Ctrle e o Jean ainda não mergeou; esta precisa mexer no mesmo arquivo): { "Ctrle": "mikoshi/rein-…" }. A ref precisa existir no remoto, senão a chamada é recusada e nada é aberto. O merge e a publicação do fim continuam indo para a base de sempre — mas as alterações da branch de origem vão junto, então só use quando a continuidade é real. Os repositórios que não aparecem aqui nascem da base, como sempre.'
  )

/**
 * O min(15)/max(`LIMITE_FRASE_PARA_O_JEAN`) de `fraseParaOJean`, de verdade
 * — chamado no topo das quatro ferramentas que a usam (ver o comentário de
 * `campoFraseParaOJean`). Função própria, e não uma chamada direta a
 * `validarTetos` em cada handler, para as QUATRO chamadas nunca divergirem
 * na mensagem (a mesma razão de `DESCRICAO_FRASE_PARA_O_JEAN` ser um texto
 * único).
 */
export function problemaFraseParaOJean(fraseParaOJean: string): string | null {
  return validarTetos(
    { fraseParaOJean },
    {
      fraseParaOJean: [
        15,
        LIMITE_FRASE_PARA_O_JEAN,
        'curta demais para o Jean entender o que está acontecendo — escreva uma frase completa.',
        'é a frase FALADA em voz alta, não o resumo — encurte para uma ou duas frases.'
      ]
    }
  )
}

/**
 * AK: o que entrou no `SPEC.md` depois do ok, sem a seção do contrato (`## <TITULO_DA_SECAO_DO_CONTRATO> (hh:mm)`), que o
 * gate do plano mostra à parte. `tinhaContrato` diz se havia uma; `resto` é o que sobra para o bloco "a SPEC mudou".
 */
export function semASecaoDoContrato(mudou: string): { resto: string; tinhaContrato: boolean } {
  const titulo = `## ${TITULO_DA_SECAO_DO_CONTRATO}`
  if (!mudou.includes(titulo)) return { resto: mudou, tinhaContrato: false }
  const blocos = mudou.split(/^(?=## )/m)
  return { resto: blocos.filter((b) => !b.startsWith(titulo)).join('').trim(), tinhaContrato: true }
}

/** Um repositório no ok do merge (docs/PLANO-MERGE-MULTI-REPO.md §2.3): o que entra na base, commit a commit. */
export type RepositorioDoMerge = { nome: string; branch: string; base: string; commits: { sha: string; assunto: string }[] }

/**
 * A SPEC no ok do Jean (docs/PLANO-GATE-SPEC.md §2.3). `objetivo` e
 * `criterios` vêm do disco; o resto, a Arquiteta preenche em `aprovar_spec`.
 * No gate do plano fundido (D1(b)) vêm só `objetivo` e `criterios`, com as
 * listas vazias.
 */
export type SpecDoGate = {
  objetivo: string
  dentro: string[]
  fora: string[]
  /** `provaPor` (G.29) só quando a Arquiteta o declarou em `aprovar_spec`: a plataforma põe o selo tela/API/código ao lado do critério. */
  criterios: { id: string; texto: string; provaPor?: 'tela' | 'api' | 'codigo' }[]
  decisoes: string[]
  lido: string[]
  naoVerificado: string[]
  /** Item 4 da reavaliação (2026-10-25): a declaração de contrato, só em desenvolvimento num projeto com vários repositórios. */
  contrato?: ContratoDaSpec
  /** Item 15 da PENDENCIAS-V2: as perguntas da PO que não travam a SPEC (até 3), respondidas no mesmo clique do gate. */
  perguntas?: PerguntaDaSpecNoGate[]
}


/**
 * A SPEC do gate em prosa — o `texto` da pergunta, para quem lê por outro
 * canal que não o cartão (o app v1, o log). O cartão da plataforma usa o
 * campo `spec`, estruturado.
 */
export function textoDaSpecNoGate(spec: SpecDoGate): string {
  const lista = (itens: string[], vazio: string) => (itens.length ? itens.map((s) => `- ${s}`).join('\n') : vazio)
  return [
    `**Objetivo:** ${spec.objetivo}`,
    `**Dentro do escopo:**\n${lista(spec.dentro, '- (nada)')}`,
    `**Fora do escopo:**\n${lista(spec.fora, '- nada')}`,
    `**Como saber que ficou certo:**\n${spec.criterios.map((c) => `- ${c.id}: ${c.texto}`).join('\n')}`,
    ...(spec.contrato ? [`**Contrato e consumidores nos outros repositórios:**\n${textoDoContrato(spec.contrato)}`] : []),
    '---',
    `**O que eu decidi por conta própria:**\n${lista(spec.decisoes, 'nada')}`,
    // Item 15 da PENDENCIAS-V2: a prosa também leva as perguntas do gate (quem lê pelo log, sem o cartão, sabe o que foi perguntado).
    ...(spec.perguntas?.length
      ? [`**Perguntas que não travam a SPEC (responda no cartão):**\n${spec.perguntas.map((p) => `- ${p.id}: ${p.texto} — ${p.opcoes.map((o) => o.rotulo).join(' | ')}${p.recomendacao ? ` (recomendo: ${p.recomendacao})` : ''}`).join('\n')}`]
      : []),
    '---',
    `**Discovery — o que li:**\n${lista(spec.lido, '- (nada)')}`,
    `**O que não consegui verificar:**\n${lista(spec.naoVerificado, '- nada')}`
  ].join('\n\n')
}

export type Pergunta = {
  /**
   * `gate-spec` é o ok do Jean sobre o `SPEC.md`, antes do plano
   * (docs/PLANO-GATE-SPEC.md); `gate-plano` é o ok sobre o `PLAN.md`;
   * `gate-merge` é o ok para o merge na base ao concluir
   * (docs/PLANO-MERGE-MULTI-REPO.md); `gate-conclusao` é o ok para fechar uma
   * atividade que não tem nada a mergear (2026-10-22: até então ela fechava
   * sozinha, sem o Jean ver o veredito); `pergunta` é qualquer outra dúvida.
   */
  tipo: 'gate-spec' | 'gate-plano' | 'gate-merge' | 'gate-conclusao' | 'pergunta'
  /** Só no `gate-merge`: os repositórios que serão mergeados, com os commits que entram. */
  repositorios?: RepositorioDoMerge[]
  /** No `gate-spec`, e no `gate-plano` fundido com a SPEC (D1(b)): a SPEC estruturada para o cartão. */
  spec?: SpecDoGate
  texto: string
  /**
   * G.15 (d): a frase que a Mikoshi FALA na hora, sem passar pelo modelo —
   * redigida pela arquiteta junto com `aprovar_plano`/`perguntar_ao_jean`
   * (campo `fraseParaOJean`, ver os schemas mais abaixo). Opcional porque uma
   * sessão em curso no bundle ANTERIOR a esta mudança não a manda — ver o
   * comentário de `aoPerguntar` em index.ts sobre o banco de frases que cobre
   * essa ausência.
   */
  frase?: string
  /**
   * G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A) — só em `perguntar_ao_jean`:
   * as 2 a 5 opções que ela escreveu para o Jean ver como botões no cartão de
   * decisão, cada uma com o `rotulo` curto e o `porque`. Opcional: nem toda
   * pergunta tem caminhos claros o bastante para virar opção — sem elas, o
   * cartão mostra só o texto em prosa e o campo livre.
   */
  opcoes?: OpcaoDaArquiteta[]
  /**
   * G.17 §A: o `rotulo` da opção que ela recomenda, quando recomenda uma —
   * validado contra `opcoes` na própria ferramenta (`perguntar_ao_jean`)
   * antes de chegar aqui, então este campo nunca aponta para um rótulo que
   * não exista.
   */
  recomendacao?: string
  /**
   * 30/10 (pedido do Jean, cartão refinado): a NATUREZA do pedido, declarada por quem pergunta — aprovação (gates), permissão
   * (comando/envio/plano no servidor), confirmação (comando que só ele roda), pergunta, replanejamento (checkpoint de fases).
   * A web deduzia pela forma do cartão; declarada aqui, vale para cartão novo que a tela ainda não conhece. `rotulo` é o texto
   * curto do cabeçalho ("Permissão · comando no servidor"). Opcionais: um bundle anterior não os manda, e a web deduz.
   */
  natureza?: 'aprovacao' | 'permissao' | 'confirmacao' | 'pergunta' | 'replanejamento'
  rotulo?: string
  /**
   * G.24 §3.D (docs/G24-ANALISE-DE-USO-E-UX.md §3.D, "o gate como
   * checklist") — só em `tipo: 'gate-plano'`: as fases do plano, uma por
   * linha, para o cartão do gate mostrar o checklist em vez de só a prosa de
   * `texto`. Vem de `aprovar_plano`, direto do `atividade.json` (ver
   * `Atividade.fases`, atividades.ts).
   */
  fases?: Array<{ numero: number; nome: string; teste: string }>
  /**
   * G.24 §3.D — só em `tipo: 'gate-plano'`: o campo `decisoes` de
   * `aprovar_plano`, estruturado (hoje também embutido em `texto`, em prosa,
   * para quem lê pelo canal antigo — ver `aprovar_plano` abaixo). O cartão do
   * gate destaca isto num bloco laranja próprio em vez de deixá-lo enterrado
   * no meio do resumo.
   */
  decisoes?: string
  /**
   * 14/11 (ponto 3, mudança 1): só nos oks da SPEC, do plano e do merge. `pedir`: o cartão ainda não foi conferido — a web o segura até o
   * chat da atividade recomendar e, se ele recomendar "Devolver com comentário", devolve ao emissor sem o Jean ver (`Resposta.porChat`).
   * `feita`: a conferência já houve (este é o cartão de depois); a web só o segura como sempre.
   */
  conferencia?: 'pedir' | 'feita'
  /** 14/11 (mudança 1): no cartão `feita`, os pontos que o chat devolveu e o que o emissor (`quem`: "a PO", "a Arquiteta") fez com eles. */
  conferenciaDoChat?: { em: string; pontos: string; quem: string; resposta: string }
}

export type Resposta = {
  texto: string
  /** Só nos gates (`gate-spec`, `gate-plano`, `gate-merge`): o Jean aprovou ou não. */
  aprovado?: boolean
  /**
   * PENDENCIAS-V2 item 15 — só no `gate-spec` com `spec.perguntas`: a resposta do Jean a cada pergunta que foi junto no cartão,
   * por `id` (`{ "p1": "Manter o filtro" }`), como a web a grava no `.resposta.json`. Ausente numa ponte anterior a isto.
   */
  respostas?: Record<string, string>
  /**
   * 14/11 (ponto 3, mudança 1): quem devolveu foi o CHAT, na conferência antes do Jean (cartão com `conferencia: 'pedir'`). Não é
   * devolução do Jean: nada vai ao SPEC.md como "Devolução do Jean", nem ao caderno, nem conta como merge recusado.
   */
  porChat?: boolean
  /** 14/11 (ponto 3, mudança 3): o id (`cj-N`) do comentário do Jean que esta resposta registrou, quando ele escreveu algo além do botão. */
  comentarioId?: string
}

/**
 * PENDENCIAS-V2 item 15 (28/10, "menos cartões em série"): uma pergunta da PO que NÃO trava a SPEC vai junto no cartão do gate
 * (`SpecDoGate.perguntas`) em vez de um cartão próprio antes dele. Mesmo molde de botão de `perguntar_ao_jean` (`OpcaoDaArquiteta`).
 */
export type PerguntaDaSpecNoGate = { id: string; texto: string; opcoes: OpcaoDaArquiteta[]; recomendacao?: string }

/**
 * O AVISO — irmão da pergunta, e o que faltava do outro lado do ciclo
 * (item 2 de docs/PONTOS-FRACOS-ARQUITETA.md).
 *
 * Quando ela PERGUNTA, o registro sobrevive ao app fechado: a ponte grava um
 * `<chave>.pergunta.json`, e é por isso que a pergunta aparece quando o Jean
 * volta. Quando ela CONCLUI, nada equivalente era escrito — a pasta migrava
 * para `~/backlog/`, o vigia deixava de olhar (atividade concluída é ignorada)
 * e a atividade fechava com a branch commitada esperando alguém reparar.
 *
 * O desenho é o *transactional outbox* (Wolverine, Redis/DEV — ver
 * docs/SOLUCOES-PONTOS-FRACOS.md §2): o registro durável é escrito JUNTO com a
 * mudança de estado, não por um observador depois; um despachante separado
 * entrega; se o processo cai, o registro permanece e é entregue uma vez só.
 * Por isso o `avisar` é chamado aqui dentro da ferramenta, logo depois de a
 * conclusão dar certo — e não por alguém varrendo `~/backlog/` mais tarde.
 */
export type Aviso = {
  /**
   * `parada` não nasce aqui: é o vigia que a escreve, no mesmo arquivo, quando
   * uma sessão viva passa N tiques sem progresso (item 5). Está no tipo porque
   * o canal é um só — dois canais para "o Jean precisa saber disto" seria o
   * segundo caminho que diverge.
   */
  tipo: 'concluida' | 'cancelada' | 'parada' | 'conflito'
  /** Título para o Jean reconhecer, slug para achar a pasta. */
  atividade: { titulo: string; slug: string }
  /** Curto e legível por ele — é isto que a Mikoshi lhe mostra. */
  texto: string
  /**
   * G.15 (d): a mesma ideia da `Pergunta.frase` acima, para o lado do AVISO —
   * `concluir_atividade`/`cancelar_atividade` mandam a delas (campo
   * `fraseParaOJean`); `parada` (o vigia) e `conflito` (`executar_fases`)
   * nunca mandam, porque não há modelo redigindo naquele instante — o banco
   * de frases de `aoAvisar` cobre os dois.
   */
  frase?: string
  /**
   * G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C, "o boletim de
   * entrega") — só em `tipo: 'concluida'`: as quatro linhas fixas que
   * `concluir_atividade` monta a partir do que `AtividadeService.concluir()`
   * devolveu. `texto` continua existindo do jeito que sempre foi — quem não
   * conhece `boletim` (uma ponte anterior a esta etapa) continua lendo só
   * `texto`, como sempre leu.
   */
  boletim?: Boletim
  /** G.29: só em `tipo: 'concluida'` — quantas pendências o fechamento registrou (`pendencias.json`). A plataforma mostra o número na linha de conclusão. */
  pendencias?: number
}

/** Um evento para o JSONL da sessão — o mesmo fluxo que a Mikoshi já segue por `tail -F`. */
export type EmitirEvento = (evt: Record<string, unknown>) => void

export type OpcoesArquiteta = {
  /** `/home/jean` — onde moram `atividades/`, `backlog/` e `mikoshi-ponte/`. */
  home: string
  /** `~/mikoshi-ponte` — onde estão a ponte do executor e o envelope compilado. */
  base: string
  /**
   * O docker desta máquina conhece a imagem? Só o teste troca (o padrão é `docker image inspect`): a checagem das imagens
   * do hook antes do merge não pode depender de docker instalado na máquina de quem roda a suíte.
   */
  imagemDockerExiste?: (imagem: string) => boolean
  /**
   * Como o `estado_da_atividade` lê o estado da VPN do projeto (`estadoDaVpn.ts`: só leitura, nunca sobe nem derruba).
   * Só o teste troca; o padrão roda `openvpn3 sessions-list`, `ip -o link show` e `systemctl list-timers`.
   */
  leitorDeVpn?: LeitorDeComando
  projeto: ProjetoDaArquiteta
  /**
   * O contrato do executor — a metade do `/home/jean/metodologia.md` mais o
   * `claude-especialista.md`, lidos pela `ponte-arquiteta.mjs` aqui na VPS
   * (8.6). Não vem mais no hand-off: o Windows não guarda cópia.
   */
  contratoExecutor: string
  /**
   * O contrato do REVISOR (etapa 8.7a), a terceira seção da `metodologia.md`.
   *
   * Separado do executor porque o que se pede aos dois é oposto: o executor
   * faz o que foi pedido e não expande escopo; o revisor não faz nada e existe
   * para apontar o que ninguém pediu.
   */
  contratoRevisor: string
  /**
   * As seções que valem só numa SITUAÇÃO, entregues a quem está nela
   * (2026-09-04). Chaves: `executor:paralela` e `revisor:git-cego`.
   *
   * Elas saíram do contrato base para não gastar orçamento de instrução em toda
   * sessão: o que degrada a obediência é o NÚMERO de instruções, e a degradação
   * é uniforme — regra situacional parada no contrato enfraquece as que valem
   * sempre (docs/PESQUISA-METODOLOGIA-2026-09.md, ponto 2).
   *
   * O texto continua morando no `metodologia.md`; aqui só se escolhe qual
   * anexar, e a escolha é mecânica. Opcional para não quebrar chamador antigo:
   * ausente, o pedido sai sem o bloco.
   */
  situacionais?: Record<string, string>
  /**
   * Emite no JSONL. É por aqui que o espelho da Mikoshi enxerga o que o
   * EXECUTOR está fazendo: os eventos da sessão-filha são repassados tal e
   * qual, então a dock não sabe (nem precisa saber) que houve uma camada nova.
   */
  emitir: EmitirEvento
  /** O canal de pergunta (§C): emite o pedido e espera o arquivo de resposta. */
  perguntar: (p: Pergunta) => Promise<Resposta>
  /**
   * O canal de AVISO (item 2), irmão do `perguntar`: emite o evento no JSONL E
   * grava o `<chave>.aviso.json`. Não espera nada — avisar não é perguntar.
   */
  avisar: (a: Aviso) => void
  /**
   * O RECADO do Jean para uma atividade EM CURSO (item 4).
   *
   * Devolve o texto do recado e o CONSOME (apaga o arquivo) — quem consumiu é
   * quem sabe que consumiu, mesma regra do `.resposta.json`. `null` quando não
   * há nada esperando, que é o caso quase sempre.
   *
   * Opcional porque o bundle e a ponte são dois arquivos que viajam separados
   * até a VPS: uma ponte anterior a esta etapa não passa a função, e a única
   * consequência é não haver recado — nada quebra.
   */
  recadoPendente?: () => string | null
  /**
   * A ESTIMATIVA ao vivo do custo da condução deste turno (item 9 do
   * contrato — ver `custos.ts` para o porquê). `ponte-arquiteta.mjs` acumula
   * o `usage` de cada mensagem `assistant` do turno e devolve, aqui, o custo
   * estimado até AGORA — o `total_cost_usd` real só existe no fim do turno.
   *
   * Opcional, no mesmo espírito de `situacionais`: uma ponte anterior a esta
   * etapa não passa a função, e a única consequência é `estado_da_atividade`
   * mostrar só o custo das fases, como sempre mostrou — nada quebra.
   */
  custoDaConducaoUsd?: () => number
  /**
   * Decisão do Jean (2026-10-25): a condução é do que a atividade gastou, não da sessão. O processo da
   * Arquiteta vive por várias atividades seguidas (em 24/10 a condução gravada subiu 4,6 → 7,1 → 10,1 → 13,2 →
   * 16,6 → 17,7 porque cada atividade levava o ACUMULADO do processo). `custoDaConducaoUsd` já devolve só o que
   * foi gasto desde o último fechamento; esta função é chamada quando uma atividade FECHA (concluir/cancelar
   * deu certo) para a ponte zerar a conta e a próxima atividade começar do zero. Opcional como o resto: ponte
   * antiga não passa e o número volta a ser o do processo inteiro.
   */
  fecharContaDaConducao?: () => void
  /**
   * O contexto desta sessão foi compactado e RESUMIU TUDO — item 3 do pedido
   * de 2026-09-10 (docs/PONTOS-FRACOS-ARQUITETA.md item 19).
   *
   * POR QUE ISTO NÃO É A DEFESA PRINCIPAL. A defesa já existe e é estrutural,
   * não depende desta função nem de a arquiteta "lembrar" de nada: toda
   * ferramenta que muda ou lê o ciclo (`marcarFase`, `aprovarPlano`,
   * `obterAtiva`...) grava/relê `atividade.json`/`PLAN.md`/`historico.md` NO
   * DISCO a cada chamada (atividades.ts — `salvar()`/`lerEstado()` fazem
   * `writeFileSync`/`JSON.parse(readFileSync(...))` sem cache em memória
   * nenhum). `estado_da_atividade` já termina toda resposta com "Leia a
   * pasta antes de agir: o que você decidiu antes está escrito lá, não
   * aqui" — com compactação ou sem. Uma compactação que vira resumo não
   * apaga uma linha do disco: o plano aprovado e a evidência de cada fase
   * sobrevivem intactos, porque nunca dependeram da conversa para existir.
   *
   * O QUE ESTA FUNÇÃO REFORÇA. O resumo pode, mesmo assim, ser convincente o
   * bastante para a arquiteta ACREDITAR que já sabe o estado e pular a
   * releitura — um resumo bem escrito é exatamente o tipo de atalho que
   * substitui checar de novo por lembrar errado. `ponte-arquiteta.mjs`
   * chama esta função depois de registrar um `compact_boundary` sem
   * `preserved_segment`/`preserved_messages` (a doc do SDK: "Unset when
   * compaction summarizes everything") — `true` UMA VEZ, consumida pela
   * PRÓXIMA chamada de QUALQUER ferramenta, não só `estado_da_atividade`:
   * o ponto de injeção é `entregar()`, o mesmo canal do `recadoPendente`
   * (item 4) — "um ponto único de propósito: espalhar a checagem por
   * dezesseis ferramentas é garantir que a décima sétima nasça sem ela"
   * (comentário de `entregar()`, logo abaixo). Sem isto, o aviso só
   * apareceria SE a próxima chamada fosse por acaso `estado_da_atividade` —
   * e depois de um resumo convincente é justamente quando ela pode pular
   * essa chamada e ir direto para `marcar_fase`.
   *
   * Opcional, mesmo espírito de `recadoPendente`/`custoDaConducaoUsd`: uma
   * ponte anterior a esta etapa não passa a função, e a única consequência
   * é nunca aparecer o aviso extra — a defesa estrutural (disco) continua
   * de pé sem ele.
   */
  contextoFoiPodado?: () => boolean
  /**
   * G.24 A5 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A): copia o jsonl da SESSÃO
   * (`~/mikoshi-ponte/sessoes/arq-<apelido>.jsonl`) para dentro da pasta da
   * atividade, chamada com a pasta um instante ANTES dela virar backlog
   * (`arquivarPasta`, em `atividades.ts`). O jsonl mora numa chave por
   * PROJETO, não por atividade — quando a atividade seguinte deste projeto
   * começa, o rastro evento a evento da que acabou de fechar se perde; a
   * cópia sobrevive porque passa a morar noutro lugar.
   *
   * Opcional, mesmo espírito de `custoDaConducaoUsd`: uma ponte anterior a
   * esta etapa não passa a função, e a única consequência é a atividade
   * fechar sem `sessao.jsonl` — como sempre fechou.
   */
  copiarSessaoParaAtividade?: (pastaAtividade: string) => void
  /**
   * Quem lê o projeto pelo `observar_projeto` (2026-10-19). Sem isto, a sessão
   * Sonnet de verdade (`observadorPadrao`); os testes passam um falso.
   */
  observador?: ObservadorFn
  /** Só os testes: quem roda cada comando do modo `cru` do `observar_projeto` (no Windows não há `/bin/sh`). Sem isto, `executarBruto`. */
  executorCru?: (pasta: string, comando: string) => Promise<{ saida: string; codigo: number }>
  /**
   * Quem lê o servidor do ambiente para a evidência do review final (2026-10-25). Sem isto, a mesma ponte do
   * `consultar_ambiente` (`ambiente.mjs`: SSH só leitura, com a VPN do projeto); os testes passam um falso.
   */
  medidorDeAmbiente?: MedidorDeAmbienteFn
  /**
   * G.22 (fase 4/5, docs/G22-INTEGRACOES-E-ACESSOS.md §2.5): as ferramentas
   * de conta (Vercel aqui dentro; GitHub/Railway são servidores MCP à parte,
   * montados por `ponte-arquiteta.mjs`) só nascem quando a ficha de acessos
   * do projeto libera. Opcional de propósito — quem não passa este campo
   * (DKT, laboratório, todo teste anterior a esta etapa) continua com
   * exatamente as 17 ferramentas de sempre, sem nenhuma diferença: "ferramenta
   * nova nasce negada" vale também para a existência dela no servidor, não só
   * para `allowedTools`.
   */
  integracoes?: {
    /** A política já interpretada (`interpretarFicha`/`lerFicha`, `src/main/acessos.ts`). */
    politica: PoliticaDeAcessos
    /** Nomes CURTOS das ferramentas Vercel liberadas para este nível (`PlanoDeIntegracoes.ferramentasVercel`). */
    ferramentasVercel: string[]
    /** `PlanoDeIntegracoes.publicarBranch` — se `publicar_branch` nasce neste servidor. */
    publicarBranch: boolean
    /** Injetável para teste — produção usa `criarClienteVercel` de verdade. */
    clienteVercel?: ClienteVercel
    /** `~/acessos/_contas/<conta>.env` — só o CAMINHO; o valor do token é lido na hora, dentro de `vercel.ts`. */
    caminhoContaEnv: string
  }
  /**
   * G.25 §10 item 2 (rodada 4d) — quando a sessão nasceu de `/exec-spec`/
   * `/exec-plan` (G.21), `main()` de `ponte-arquiteta.mjs` repassa o MESMO
   * `modo`/`documento` que já usou para montar `blocoExecSpec`/`blocoExecPlan`
   * no `systemPrompt`. Duas coisas dependem disto, e as duas em CÓDIGO, não
   * em o modelo lembrar/reescrever: `iniciar_atividade` grava `Atividade.modo`
   * (a SPEC ganha `LIMITE_SPEC_EXEC_PRONTA` em vez de `LIMITE_SECAO_REGISTRO`)
   * e, se `documento.criterios` veio estruturado do Jean, `Atividade.criterios`
   * nasce direto dali — sem depender de `extrairCriterios` reler o texto que
   * a própria arquiteta acabou de transcrever. Opcional: hand-off de sempre e
   * relançamento de sessão morta não passam nada, e nada muda para eles.
   */
  modo?: 'exec-spec' | 'exec-plan'
  documento?: { criterios?: Criterio[] } | null
  /**
   * G.29 (PLANO-G29 §1): quem está com a bola NESTA perna da sessão — a ponte (`decidirPerna`) deriva o papel do estado em
   * disco e o entrega aqui. Duas coisas dependem dele: o `ator` de todo evento que esta camada emitia como "arquiteta" (agora
   * `po | arquiteta | techlead | qa`, para a linha do tempo mostrar quem agiu) e o comportamento de `executar_fase` (o pacote
   * do dev e a observação por pacote só valem para o techlead). Opcional como o resto: ponte antiga não passa, e o papel
   * é a Arquiteta de sempre — nada muda para ela.
   */
  papelAtual?: () => { papel: Papel; momento?: Momento }
  /**
   * Item A da rodada 0 da REIN (PENDENCIAS-V2, 28/10): o TETO de `observar_projeto` por perna, consultado pela própria ferramenta.
   * Medido em 28/10: o plano fez 12 observações com teto 6 e nenhuma recusa (perna nascida por troca PO → plano num processo que
   * começou na PO), e dois `observar_projeto` em paralelo no mesmo turno geraram UM `hook-observacao` — o gancho `PreToolUse` da ponte
   * e o `canUseTool` (as duas primeiras barreiras) não são chamados para toda chamada. Esta é a terceira barreira, dentro do handler:
   * a ponte implementa a função (ela é quem conta por perna, por `tool_use_id`, zera em `aplicarPerna` e carrega do jsonl na retomada);
   * uma chamada que não passou pelo gancho entra na contagem aqui. `null` = a perna não tem teto (ou ponte antiga, sem a função).
   */
  tetoDeObservacao?: () => { teto: number | null; n: number; mensagem: string } | null
  /** 16/11 (rodada 7 da REIN, achado 1): o handler chama quando recusa a observação SEM rodar nada — a ponte desce a contagem da perna. */
  devolverObservacao?: () => void
  /**
   * G30 (docs/G30-MODO-TESTE.md §3): a MARCA DE TESTE desta sessão, quando o `pedido.json` trouxe `teste` — a ponte a completa
   * (`rodada` = o próximo número livre em `~/regua/<referencia>/`, `regua` = a pasta da rodada) e a entrega aqui para
   * `iniciar_atividade`/`assumir_atividade` a copiarem para o `atividade.json` (`AtividadeService.marcarTeste`): as
   * ferramentas nunca veem o `pedido.json`, só a ponte. Com a marca na atividade, o merge é SEMPRE recusado
   * (`mergeComOkDoJean`), mesmo com "aprovado" no cartão. Ausente é o caso comum: atividade de verdade.
   */
  teste?: TesteJson
}

function blocoTexto(t: string): { content: Array<{ type: 'text'; text: string }> } {
  return { content: [{ type: 'text' as const, text: t }] }
}

/**
 * Anexa uma seção situacional do contrato, quando a situação é o caso.
 *
 * Devolve string vazia — nunca lança, nunca avisa — se a chave não existir. Uma
 * seção apagada do arquivo vivo deixa a sessão sem aquele bloco, e é preferível
 * a derrubar o ciclo: o contrato é editável pelo Jean sem passar por deploy, e
 * o preço de um erro de digitação lá não pode ser uma atividade morta.
 */
function anexarSituacional(opts: OpcoesArquiteta, chave: string): string {
  const bloco = opts.situacionais?.[chave]?.trim()
  return bloco ? `\n\n${bloco}` : ''
}

function blocoErro(t: string): {
  content: Array<{ type: 'text'; text: string }>
  isError: true
} {
  return { content: [{ type: 'text' as const, text: t }], isError: true }
}

/**
 * G.24 A3 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A): corta um texto perto de
 * `limite` caracteres SEM cortar no meio da palavra — na fronteira de frase
 * mais próxima (`. `, `! `, `? ` ou quebra de linha) dentro da janela, ou,
 * na falta de uma fronteira de frase que não descarte quase tudo, na
 * fronteira de PALAVRA mais próxima. Marca com "…" sempre que corta — nunca
 * em silêncio, que era o defeito medido (o aviso de conclusão saindo cortado
 * no meio da palavra, sem nenhum sinal de que faltava o resto).
 *
 * Devolve o texto inteiro, sem marca, quando já cabe — a maioria dos casos.
 */
function truncarNaFrase(t: string, limite: number): string {
  const texto = t.trim()
  if (texto.length <= limite) return texto
  const janela = texto.slice(0, limite)
  const corte = Math.max(
    janela.lastIndexOf('. '),
    janela.lastIndexOf('! '),
    janela.lastIndexOf('? '),
    janela.lastIndexOf('\n')
  )
  // Fronteira de frase só conta se não descartar quase toda a janela (abaixo
  // de 60% do limite, a primeira frase sozinha já estoura o orçamento) —
  // nesse caso cai para a fronteira de PALAVRA, que nunca corta no meio dela.
  if (corte >= limite * 0.6) return `${texto.slice(0, corte + 1).trimEnd()}…`
  const corteDePalavra = janela.lastIndexOf(' ')
  return `${(corteDePalavra > 0 ? janela.slice(0, corteDePalavra) : janela).trimEnd()}…`
}

/**
 * G.24 A4 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A, "uma decisão por
 * pergunta"): normaliza texto para comparar duas perguntas — minúsculas,
 * sem acento, pontuação virando espaço, espaços colapsados. É a mesma forma
 * usada para GRAVAR o resumo (`registrarPerguntaRespondida`) e para
 * COMPARAR contra ele depois, então as duas pontas sempre falam a mesma
 * língua.
 *
 * Exportada (junto com as funções abaixo) para o teste seco importar do
 * bundle sem abrir sessão nenhuma — são funções PURAS de propósito: dado o
 * mesmo texto, sempre a mesma resposta, nada de relógio nem de disco.
 */
export function normalizar(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Conta os "?" do texto, IGNORANDO os que estão dentro de crases (`` `…` ``)
 * ou de aspas duplas (`"…"`) — um "?" citado (um comando, um trecho que o
 * próprio Jean escreveu) não é uma segunda pergunta sendo feita a ele.
 */
export function contarPerguntas(texto: string): number {
  const semCrases = texto.replace(/`[^`]*`/g, '')
  const semAspas = semCrases.replace(/"[^"]*"/g, '')
  return (semAspas.match(/\?/g) ?? []).length
}

/** As primeiras `n` palavras normalizadas — para "mesmo começo de frase" na repetição. */
function primeirasPalavras(t: string, n = 12): string {
  return normalizar(t).split(' ').filter(Boolean).slice(0, n).join(' ')
}

/** Similaridade de Jaccard entre os CONJUNTOS de palavras de dois textos (0 a 1). */
export function jaccardDePalavras(a: string, b: string): number {
  const A = new Set(normalizar(a).split(' ').filter(Boolean))
  const B = new Set(normalizar(b).split(' ').filter(Boolean))
  if (!A.size && !B.size) return 1
  let intersecao = 0
  for (const palavra of A) if (B.has(palavra)) intersecao++
  const uniao = A.size + B.size - intersecao
  return uniao === 0 ? 0 : intersecao / uniao
}

/**
 * A pergunta nova bate com alguma já respondida nesta atividade? Duas
 * formas de "bater", qualquer uma basta (ver a análise): as mesmas 12
 * primeiras palavras (a arquiteta reabriu a mesma dúvida com outras
 * palavras no meio), ou Jaccard de palavras ≥ 0,7 (o texto mudou mas é
 * essencialmente o mesmo pedido). Devolve a entrada batida (para citar a
 * resposta na recusa) ou `null`.
 */
export function perguntaRepetida(
  pergunta: string,
  respondidas: readonly { resumo: string; resposta: string }[]
): { resumo: string; resposta: string } | null {
  const primeiras = primeirasPalavras(pergunta)
  for (const r of respondidas) {
    const mesmoComeco = primeiras.length > 0 && primeirasPalavras(r.resumo) === primeiras
    if (mesmoComeco || jaccardDePalavras(pergunta, r.resumo) >= 0.7) return r
  }
  return null
}

/**
 * Roda uma fase abrindo a ponte do executor como processo FILHO, aqui mesmo.
 *
 * Não há SSH nem tmux para esta sessão: ela já está na máquina certa, e ser
 * filha da arquiteta é o que se quer — a arquiteta é que está sob tmux, então
 * a fase morre com ela e só com ela. Os eventos do executor são repassados
 * para o JSONL da arquiteta sem tradução, para o espelho continuar mostrando
 * a mesma coisa de antes.
 */
/**
 * Custo ao vivo (2026-10-19): por sessão da arquiteta, a estimativa de cada
 * execução em curso (fase, revisor) e quem grava o total no `atividade.json`.
 * Antes, a tela ficava em US$ 0 até cada sessão terminar: o custo de uma fase
 * só chega no fim dela, e o da condução só no concluir.
 */
const CUSTO_AO_VIVO = new WeakMap<OpcoesArquiteta, { emCurso: Map<number, number>; atualizar: () => void }>()
let contadorDeExecucoes = 0

function rodarExecutor(
  opts: OpcoesArquiteta,
  pedido: string,
  systemPrompt: string,
  modelo: string,
  sessaoAnterior: string | null,
  /** Envelope somente leitura — o papel de revisor (etapa 8.7a, §6.7). */
  somenteLeitura = false,
  /**
   * Onde o executor roda, e de qual fase ele é (etapa 8.7c).
   *
   * `cwd` deixa de ser sempre a pasta do projeto porque uma fase paralela roda
   * na worktree dela. E `fase` etiqueta CADA evento repassado: sem isso, duas
   * fases simultâneas viram uma sopa no mesmo JSONL — o espelho fica ilegível e,
   * pior, a arquiteta julgaria evidência misturada.
   *
   * `revisorFundo` (G.25 §9, R4d): o REVISOR DE FUNDO (`criarRevisorDeFundo`,
   * abaixo) também chama `rodarExecutor` sem `fase` — não é uma fase do
   * plano — e o `fase-fim` dele chegaria em `ponte-arquiteta.mjs` idêntico
   * ao do review FINAL (os dois sem `fase`), que é justamente o sinal que o
   * historiador usa para saber que o review final terminou. Sem esta
   * etiqueta, um parcial de fundo acabando ENQUANTO o final está em curso
   * fecharia o marco errado.
   */
  extra: {
    cwd?: string
    fase?: number
    revisorFundo?: boolean
    /** Fase de documentação: a `.IA` fica liberada (docs/PLANO-IA-ENXUTA.md). */
    liberarIA?: boolean
    /**
     * Com `liberarIA`: a base da verdade (`docs/`) fica liberada, mas a base de conhecimento (`docs/.IA`, `.IA`, `CLAUDE.md`, `AGENTS.md`) fica
     * PROTEGIDA. É o caminho do agente de documentação da verdade (concluir_atividade). Não dá para soltar `liberarIA`: onde o repositório
     * tem as duas bases, `caminhosDaIA` protege o `docs/` inteiro, e a escrita da própria verdade seria recusada.
     */
    protegerSoAIA?: boolean
    /**
     * G.29 melhorias por agente, bloco 1b (decisão 9 do Jean): a sessão do `documentar` da Arquiteta. Vai à ponte como `papel:
     * 'documentacao'` (o envelope só deixa escrever documento e recusa commit/push), os eventos saem marcados `documentacao: true` e o
     * fim dela NÃO vira `fase-fim` — sem `fase`, seria lido como o fim do review final, como o do observador. Sempre junto de `liberarIA`.
     */
    documentacao?: boolean
    /** Com `liberarIA`: pasta -> base de cada repositório (e do projeto), para a ponte saber que ADR já está na base (`basesDasAdrs`). */
    basesDasAdrs?: Record<string, string>
    /**
     * O observador do `observar_projeto` (2026-10-19): os eventos dele vão ao
     * JSONL etiquetados, e o fim dele NÃO vira `fase-fim` — sem fase, seria
     * lido como o fim do review final.
     */
    observador?: boolean
    /**
     * G.29 melhorias por agente, bloco 4 (item 16): o observador da PO. Vai à ponte como `papel: 'observador-po'`, e o envelope só deixa ler o
     * que `leitura-da-po.ts` aceita (README, docs, .IA sem environment/, textos de interface, templates de tela). Sempre junto de `observador`.
     */
    observadorPo?: boolean
    /** Pastas fora da raiz que esta sessão pode LER (o observador: as atividades e o backlog, 2026-10-23). */
    raizesExtras?: string[]
    /** Teto de ferramentas da sessão (o observador: lista + pista). */
    limiteDeFerramentas?: number
    /** 06/11: os valores que o teste da fase cita (`valoresCitadosNoTeste`); o gancho de parada do dev confere se o diff os tem. */
    valoresDoTeste?: string[]
    /** Cada evento do executor, antes de ir ao JSONL — o rastro cru do observador. */
    aoEvento?: (msg: Record<string, unknown>) => void
    /** 2026-10-25: onde a PONTE guarda a saída dos testes e de que imagens docker ela limpa os contêineres ao fim (ponte/provas-e-conteineres.mjs). */
    provas?: ProvasDaSessao
    /**
     * Item J da rodada 0 (28/10): a pasta da atividade desta sessão, para o envelope recusar escrita em QUALQUER outra pasta de
     * `~/atividades` (o dev da fase 3 criou `~/atividades/pendencia-ctrle-no-cabecalho-da-os/provas/`, solta na raiz). Vai à ponte como
     * `pastaDaAtividade`; `ponte-trabalho.mjs` a repassa ao `ctx` de `decidir` (envelope.ts, `pastaDaAtividade`/`pastaDasAtividades`).
     */
    pastaDaAtividade?: string
    /** 15/11: aborta a sessão (mata o filho e rejeita) — o teto de tempo da decisão de documentação da base da verdade. */
    sinal?: AbortSignal
    /** 15/11 (rodada 6, achado 7): a volta da verificação com 2+ vermelhos ganha os tetos maiores do impasse por teste vermelho. */
    folgaDoVermelho?: boolean
    /** 16/11 (rodada 10): fase de MEDIÇÃO — nunca escreve, então o relógio sem escrita usa o teto próprio (`impasseDaMedicaoMs`). */
    faseDeMedicao?: boolean
  } = {},
  /**
   * A `branchBase` do ambiente desta atividade (G8.8.8b — publicação da
   * branch da atividade), quando há uma. Vai como argumento posicional NOVO,
   * depois do da sentinela (que este caminho nunca usa — é `''`) para não
   * colidir com quem chama `ponte-trabalho.mjs` por `rodar-sessao.sh`, que
   * segue mandando 4 argumentos e por isso nunca vê este. Sem ela, `git
   * push`/`git merge` continuam avaliados só contra `master`/`develop`.
   */
  branchBase?: string,
  /**
   * Os `comandosDeTeste` do ambiente desta atividade (G23 §2,
   * docs/G23-REVIEW-AVALIADO-E-TESTES.md, decisão do Jean de 2026-09-13) —
   * só faz sentido junto de `somenteLeitura: true`: é o que deixa a sessão
   * de REVIEW rodar o comando de teste do projeto além dos corredores
   * comuns que `ehComandoDeTeste` já reconhece sozinho. Vai no JSON do
   * `stdin`, não por argv (mesma razão do `pedido`/`systemPrompt`: pode ser
   * uma lista, e argv tem limite de tamanho). `ponte-trabalho.mjs` lê este
   * campo e repassa para o `ctx` de `decidirNaVps`.
   */
  comandosDeTeste?: readonly string[]
): Promise<{ resultado: string; custoUsd: number; sessionId: string | null; impasse?: ImpassePersistido }> {
  return new Promise((resolvePromise, rejectPromise) => {
    // PENDENCIAS-V3 1.33 (BH): o teto de impasse vale só para o DEV de uma fase (não o observador, o revisor nem a documentação). Para poder
    // interrompê-lo DEPOIS (o stdin do filho já foi fechado com o pedido), a ponte recebe um arquivo sentinela — o mesmo mecanismo do
    // `interromper` da Arquiteta (`observarSentinela`, ponte-trabalho.mjs): ela vê o arquivo, chama `interrupt()` no SDK e fecha o turno
    // com o `turno-fim` e o custo, em vez de morrer no meio de uma ferramenta.
    const comVigiaDeImpasse = !!extra.fase && !somenteLeitura && !extra.observador && !extra.revisorFundo && !extra.documentacao
    const sentinelaDoImpasse = comVigiaDeImpasse ? join(tmpdir(), 'mikoshi-impasse', `dev-${process.pid}-${Date.now()}-${contadorDeExecucoes + 1}.interromper`) : ''
    if (sentinelaDoImpasse) {
      try {
        mkdirSync(dirname(sentinelaDoImpasse), { recursive: true })
      } catch {
        // sem a pasta a ponte ainda reage ao poll do arquivo; pior caso, o teto não interrompe e a fase segue como antes
      }
    }
    const proc = spawn(
      'node',
      [
        join(opts.base, 'ponte-trabalho.mjs'),
        modelo,
        sessaoAnterior ?? '',
        // Com `raiz` preenchida a ponte entra no modo destacado: quem decide
        // permissão é o envelope compilado, aqui na VPS, sem perguntar a
        // ninguém (docs/G8-MIKOSHI-SERVIDOR.md §5). Sem isto a fase pararia
        // esperando resposta de um app que pode nem estar aberto.
        opts.home,
        sentinelaDoImpasse,
        branchBase ?? ''
      ],
      {
        cwd: extra.cwd ?? opts.projeto.pasta,
        // stderr HERDADO, não canalizado — e isto não é detalhe de estilo.
        // Um pipe de stderr que ninguém lê enche (64 KB) e o filho BLOQUEIA
        // para sempre escrevendo nele; o SDK põe avisos ali com frequência.
        // Foi exatamente o que aconteceu no 1º teste da 8.4b pelo caminho
        // local: a fase 2 pendurou e, a partir dali, TODA chamada ao servidor
        // MCP da arquiteta voltou "interrupted before a result was received".
        // Herdando, o stderr do executor cai no `<chave>.err` que o
        // rodar-arquiteta.sh já mantém — inspecionável e sem buffer nosso.
        stdio: ['pipe', 'pipe', 'inherit']
      }
    )

    let finalizado = false
    let sessionId = sessaoAnterior ?? null
    // Custo ao vivo (2026-10-19): o uso acumulado DESTA execução, para a estimativa.
    const idExecucao = ++contadorDeExecucoes
    const usoDaExecucao = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
    // Impasse do dev (PENDENCIAS-V3 1.33): o relógio que reavalia, a rede de segurança do kill e o que foi detectado.
    let relogioDoImpasse: NodeJS.Timeout | null = null
    let forcarFimDoImpasse: NodeJS.Timeout | null = null
    let impasse: ImpassePersistido | null = null
    const finalizar = (fn: () => void): void => {
      if (finalizado) return
      finalizado = true
      CUSTO_AO_VIVO.get(opts)?.emCurso.delete(idExecucao)
      if (relogioDoImpasse) clearInterval(relogioDoImpasse)
      if (forcarFimDoImpasse) clearTimeout(forcarFimDoImpasse)
      if (sentinelaDoImpasse) rmSync(sentinelaDoImpasse, { force: true })
      fn()
    }

    if (extra.sinal) {
      // Limite conhecido (teto de tempo da decisão de documentação): o `kill` alcança o `ponte-trabalho`; o filho do SDK pode sobreviver,
      // como no kill do impasse. E o custo da sessão abortada se perde (a promessa rejeita sem `custoUsd`): a atividade não o soma.
      const abortar = (): void => {
        finalizar(() => rejectPromise(new Error('a sessão foi abortada (teto de tempo)')))
        try {
          proc.kill()
        } catch {
          // já saiu
        }
      }
      if (extra.sinal.aborted) abortar()
      else extra.sinal.addEventListener('abort', abortar, { once: true })
    }

    // As etiquetas que todo evento ecoado do executor carrega, calculadas
    // uma vez (ver o comentário de `revisorFundo` no parâmetro `extra`,
    // acima) — `fase` para o `ponte-arquiteta.mjs` separar fases paralelas,
    // `revisorFundo` para o `ouvinteGeral` de lá não confundir o `fase-fim`
    // de um parcial de fundo com o do review final (os dois sem `fase`).
    const extrasEco = {
      ...(extra.fase ? { fase: extra.fase } : {}),
      ...(extra.revisorFundo ? { revisorFundo: true } : {}),
      ...(extra.observador ? { observador: true } : {}),
      ...(extra.documentacao ? { documentacao: true } : {})
    }
    // Instrumentação (2026-10-22): QUEM está agindo em cada evento ecoado, o início desta execução (para a
    // duração no `fase-fim`) e as mensagens do modelo já contadas no evento `uso`.
    const ator = extra.observador ? 'observador' : extra.revisorFundo ? 'revisor' : extra.fase ? 'executor' : somenteLeitura ? 'revisor' : 'executor'
    const inicioDaExecucao = Date.now()
    const mensagensComUso = new Set<string>()

    // PENDENCIAS-V3 1.33 (BH, 30/10): o TETO DE IMPASSE do dev. A fase 15 da quinta atividade da REIN ficou 53 min e US$ 7,42 com o dev
    // provando que a fórmula não tinha correção — e terminou sem diff; o techlead só soube no fim. Aqui o harness mede o que o dev
    // faz: sem NENHUMA escrita por `impasseDoExecutorMs` (15 min) desde o início, ou 15 min desde a última escrita com a narração
    // dizendo que não tem saída (`avaliarImpasse`, agentes/impasse.ts), a sessão é interrompida (sentinela) e a fase volta ao techlead com
    // `impasse` — o `fase-fim` leva `impasse: true`. O dev que PARA sozinho escrevendo "IMPASSE: …" (bloco do pedido) é marcado igual,
    // no `turno-fim`. A rede de segurança: se o `turno-fim` não vem em 30 s depois da sentinela, o filho é morto e o custo é o estimado.
    const vigiaDeImpasse = comVigiaDeImpasse ? criarVigiaDeImpasse({ inicio: inicioDaExecucao, teto: tetoDeImpasseDaFaseMs(process.env, extra.faseDeMedicao === true), folga: extra.folgaDoVermelho === true }) : null
    const fecharPorImpasseForcado = (): void => {
      if (finalizado || !impasse) return
      const custo = estimarCustoUsd(modelo, usoDaExecucao)
      const resultado = textoDoImpasse(impasse)
      opts.emitir({ event: 'fase-fim', ...extrasEco, ator, modelo, ms: Date.now() - inicioDaExecucao, resultado, custoUsd: custo, sessionId, subtype: 'impasse', impasse: true, impasseMotivo: impasse.motivo, impasseMin: impasse.minutos })
      const achado = impasse
      finalizar(() => resolvePromise({ resultado, custoUsd: custo, sessionId, impasse: achado }))
      try {
        proc.kill()
      } catch {
        // já saiu
      }
    }
    if (vigiaDeImpasse) {
      const teto = tetoDeImpasseDaFaseMs(process.env, extra.faseDeMedicao === true)
      relogioDoImpasse = setInterval(() => {
        if (finalizado || impasse) return
        const d = vigiaDeImpasse.avaliar()
        if (!d.impasse || !d.motivo) return
        impasse = { em: new Date().toISOString(), minutos: Math.max(1, Math.round(d.semEscritaMs / 60_000)), motivo: d.motivo, narracao: vigiaDeImpasse.narracao(), ...(d.vermelho ? { vermelho: d.vermelho } : {}) }
        opts.emitir({ event: 'impasse', ator, modelo, ...extrasEco, motivo: d.motivo, minutos: impasse.minutos, narracao: impasse.narracao.slice(0, 300) })
        try {
          writeFileSync(sentinelaDoImpasse, '', 'utf8')
        } catch {
          // sem sentinela só resta a rede de segurança abaixo
        }
        forcarFimDoImpasse = setTimeout(fecharPorImpasseForcado, Math.min(30_000, Math.max(200, teto)))
      }, intervaloDoImpasseMs(teto))
      relogioDoImpasse.unref?.()
    }

    // O LEITOR DE STDOUT VEM ANTES DA ESCRITA NO STDIN, e a ordem é a regra —
    // não o acaso de quem digitou primeiro (2026-09-05, item 17 de
    // docs/PONTOS-FRACOS-ARQUITETA.md).
    //
    // A regra do deadlock de pipe (Cursor forum; claude-code#35287; tey.sh):
    // *"escrever mais que o buffer de um pipe no stdin sem ao mesmo tempo ler
    // stdout e stderr pode causar deadlock"*. Casos reais de servidor MCP stdio
    // travando com resposta acima de ~8 KB, processo vivo e bloqueado dentro do
    // `write()`. É a mesma família do que travou a fase 2 da 8.4b — ver o
    // comentário do `stdio` acima, que fechou a metade do stderr.
    //
    // **A outra metade estava aberta no papel e fechada na prática, e vale
    // registrar por quê, porque a hipótese "o payload não cabe" é verificável e
    // foi verificada.** Dois motivos independentes, medidos:
    //
    //  1. O payload cabe, com folga. Medido com o contrato vivo desta VPS
    //     (`~/metodologia.md` + `claude-especialista.md`, ambos em base64): a
    //     linha escrita aqui dá **~18 KB** numa fase em série com 2 KB de
    //     instrução, **~19 KB** numa fase paralela, e **~30 KB** no pior caso
    //     realista (revisor, 10 KB de pedido). O buffer do pipe no Linux é de
    //     64 KiB. Não há escrita que bloqueie porque não há escrita que encha.
    //  2. E mesmo se enchesse: o stdin de um filho, em Node, é um socket não
    //     bloqueante — `write()`/`end()` ENFILEIRAM e voltam na hora, sem
    //     segurar o event loop. O `createInterface` abaixo era registrado no
    //     MESMO tique síncrono, antes de qualquer I/O acontecer, então o leitor
    //     já estava lá quando o filho começou a falar.
    //
    // Então por que mexer. Porque as duas garantias são acidentais e caem
    // sozinhas: o contrato mora num `.md` que o Jean edita sem tocar em código
    // (é o desenho da 8.6), e o dia em que ele dobrar de tamanho — ou em que
    // alguém puser um `await` entre a escrita e o leitor — a invariante some sem
    // ninguém notar. Com o leitor anexado primeiro, o pai está drenando stdout
    // antes de o filho ter o que dizer, e a ordem passa a valer por construção
    // em vez de por medida.
    createInterface({ input: proc.stdout }).on('line', (linha) => {
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(linha)
      } catch {
        return
      }
      // O 'interrompido' que a ponte do dev emite ao ver a sentinela do impasse é NOSSO (já saiu o evento 'impasse'): repassado, a
      // plataforma o leria como "o Jean interrompeu a sessão" (trabalho.ts: "interrupção entregue à sessão").
      if (msg.event === 'interrompido' && impasse) return
      if (msg.event === 'sessao') {
        // NÃO repassado: quem lê o JSONL guarda o `sessionId` como sendo o da
        // sessão daquele canal, e este aqui é o do EXECUTOR — deixá-lo passar
        // faria a Mikoshi achar que a sessão da arquiteta trocou de id. Ele é
        // guardado no `atividade.json`, que é onde o `--resume` da fase
        // seguinte vai buscá-lo.
        if (typeof msg.sessionId === 'string') sessionId = msg.sessionId
        return
      }
      if (msg.event === 'uso') {
        // Custo ao vivo (2026-10-19): soma o uso desta execução e atualiza a
        // estimativa dela; NÃO repassado ao JSONL (seria um evento por mensagem).
        const u = (msg.uso ?? {}) as Record<string, number>
        for (const k of Object.keys(usoDaExecucao) as Array<keyof typeof usoDaExecucao>) usoDaExecucao[k] += Number(u[k] ?? 0)
        const vivo = CUSTO_AO_VIVO.get(opts)
        vivo?.emCurso.set(idExecucao, estimarCustoUsd(modelo, usoDaExecucao))
        vivo?.atualizar()
        // Um evento por chamada ao modelo (2026-10-22): é o que permite ver onde o custo foi, passo a passo.
        const idMensagem = typeof msg.idMensagem === 'string' ? msg.idMensagem : null
        if (!idMensagem || !mensagensComUso.has(idMensagem)) {
          if (idMensagem) mensagensComUso.add(idMensagem)
          const modeloDaMensagem = typeof msg.modelo === 'string' ? msg.modelo : modelo
          opts.emitir({
            event: 'uso',
            ator,
            modelo: modeloDaMensagem,
            entrada: Number(u.input_tokens ?? 0),
            saida: Number(u.output_tokens ?? 0),
            cacheEscrita: Number(u.cache_creation_input_tokens ?? 0),
            cacheLeitura: Number(u.cache_read_input_tokens ?? 0),
            custoEstimadoUsd: estimarCustoUsd(modeloDaMensagem, u),
            ...extrasEco
          })
        }
        return
      }
      if (msg.event === 'turno-fim') {
        CUSTO_AO_VIVO.get(opts)?.emCurso.delete(idExecucao)
        const sid = typeof msg.sessionId === 'string' ? msg.sessionId : sessionId
        // Renomeado ao atravessar: `turno-fim` é o evento que faz quem lê o
        // JSONL dar a sessão por encerrada. O turno que acabou foi o do
        // EXECUTOR — a arquiteta continua viva e vai colher evidência agora.
        // Deixá-lo passar com o nome original encerraria o `tail` no meio da
        // atividade, que é exatamente o que esta etapa existe para impedir.
        // O observador não é fase: o fim dele não vai ao JSONL.
        // Impasse (1.33): detectado pelo relógio (a sessão foi interrompida) ou DECLARADO pelo dev ("IMPASSE: …" no relato, bloco do pedido).
        if (!impasse && vigiaDeImpasse && relatoDeImpasse(String(msg.resultado ?? ''))) {
          impasse = { em: new Date().toISOString(), minutos: Math.max(1, Math.round((Date.now() - inicioDaExecucao) / 60_000)), motivo: 'declarado', narracao: String(msg.resultado).trim() }
        }
        // 08/11: a DÚVIDA do dev (contrato do executor) também para a fase, mas volta ao techlead para ELE responder, retomando esta sessão.
        if (!impasse && vigiaDeImpasse && relatoDeDuvida(String(msg.resultado ?? ''))) {
          impasse = { em: new Date().toISOString(), minutos: Math.max(1, Math.round((Date.now() - inicioDaExecucao) / 60_000)), motivo: 'duvida', narracao: String(msg.resultado).trim() }
        }
        const achadoDeImpasse = impasse
        // Interrompida, a sessão devolve custo 0 ou o do turno cortado: sem o real, vale a estimativa do uso que já passou por aqui.
        const custoDoTurno = Number(msg.custoUsd ?? 0) || (achadoDeImpasse ? estimarCustoUsd(modelo, usoDaExecucao) : 0)
        const resultadoFinal = achadoDeImpasse ? textoDoImpasse(achadoDeImpasse) : String(msg.resultado ?? '(sem resumo)')
        if (!extra.observador && !extra.documentacao) {
          opts.emitir({
            ...msg,
            event: 'fase-fim',
            ...extrasEco,
            ator,
            modelo,
            ms: Date.now() - inicioDaExecucao,
            ...(achadoDeImpasse ? { impasse: true, impasseMotivo: achadoDeImpasse.motivo, impasseMin: achadoDeImpasse.minutos } : {})
          })
        }
        finalizar(() =>
          resolvePromise({
            resultado: resultadoFinal,
            custoUsd: custoDoTurno,
            sessionId: sid,
            ...(achadoDeImpasse ? { impasse: achadoDeImpasse } : {})
          })
        )
        return
      }
      vigiaDeImpasse?.aoEvento(msg)
      extra.aoEvento?.(msg)
      opts.emitir({ ...msg, ...extrasEco, ator })
    })

    // Só AGORA o pedido, com o leitor de stdout já drenando (ver acima).
    proc.stdin?.on('error', () => {})
    proc.stdin?.end(
      `${JSON.stringify({
        cmd: 'iniciar',
        pedidoBase64: Buffer.from(pedido, 'utf8').toString('base64'),
        systemPromptBase64: Buffer.from(systemPrompt, 'utf8').toString('base64'),
        ...(somenteLeitura ? { somenteLeitura: true } : {}),
        // 08/11 (6.4 da REIN): o dev de fase EXECUTA, não raciocina o desenho — esforço baixo corta o tempo de cada rodada.
        ...(comVigiaDeImpasse || extra.observador ? { esforco: TETOS_DOS_AGENTES.esforcoDoDev } : {}),
        // 08/11: o review final da 6.4 repetido — Opus 5 695 s; Opus 5.5 386 s; Opus 5.5 com esforço médio 295 s, com os mesmos achados
        // (inclusive o defeito do Cancelar que o review original não viu). Vale para o revisor final e o de fundo.
        ...(somenteLeitura && !extra.observador && !extra.fase ? { esforco: TETOS_DOS_AGENTES.esforcoDoRevisor } : {}),
        ...(comandosDeTeste?.length ? { comandosDeTeste } : {}),
        ...(extra.limiteDeFerramentas ? { limiteDeFerramentas: extra.limiteDeFerramentas } : {}),
        ...(extra.valoresDoTeste?.length ? { valoresDoTeste: extra.valoresDoTeste } : {}),
        ...(extra.provas ? { provas: extra.provas } : {}),
        // Item J (28/10): a pasta da atividade, para o envelope da ponte recusar escrita em outra pasta de `~/atividades`.
        ...(extra.pastaDaAtividade ? { pastaDaAtividade: extra.pastaDaAtividade, pastaDasAtividades: join(opts.home, 'atividades') } : {}),
        // Modo teste (rodada 1 da REIN, 28/10): as pastas das outras rodadas da referência, que o envelope do subprocesso recusa.
        ...(pastasEscondidasNoTeste(opts).length ? { pastasEscondidas: pastasEscondidasNoTeste(opts) } : {}),
        ...(extra.observadorPo ? { papel: 'observador-po' } : extra.observador ? { papel: 'observador' } : extra.documentacao ? { papel: 'documentacao' } : {}),
        ...(extra.raizesExtras?.length ? { raizesExtras: extra.raizesExtras } : {}),
        // docs/PLANO-MULTI-REPO.md, fase 6: as regras dos repositórios vão ao envelope do executor.
        ...(ehMultiRepo(opts.projeto) ? { regrasDosRepositorios: regrasDosRepositorios(opts) } : {}),
        // docs/PLANO-IA-ENXUTA.md: a .IA é base de conhecimento — fase comum não escreve nela.
        ...(!somenteLeitura && !extra.liberarIA ? { protegerIA: caminhosDaIA(opts) } : !somenteLeitura && extra.protegerSoAIA ? { protegerIA: caminhosSoDaIA(opts) } : {}),
        // Na fase de documentação, as ADRs que já existem: aceita não se edita, só se supera.
        // 2026-10-26: e a base de cada pasta, que decide quais dessas ADRs já estão na base e quais são só da branch (ponte-trabalho.mjs).
        ...(extra.liberarIA ? { adrsExistentes: adrsExistentes(opts), ...(extra.basesDasAdrs ? { basesDasAdrs: extra.basesDasAdrs } : {}) } : {})
      })}\n`
    )

    proc.on('error', (err) => finalizar(() => rejectPromise(err)))
    // 15/11 (avaliação de 14/11, simulação): `exit` pode vir ANTES de o stdout terminar de ser lido — o filho escreve o `turno-fim` e
    // faz process.exit(0), e com a máquina engasgada o pai dava "sem resultado" por um evento que ainda estava no pipe (5-10% das
    // rodadas em paralelo). `close` só vem depois de stdout e stderr fecharem, então o `turno-fim` já passou pelo leitor.
    // Teto de segurança: um neto que herdou o pipe e não o solta impediria o `close` para sempre; após o `exit`, 5 s bastam para
    // drenar o que o filho deixou escrito.
    const semResultado = (code: number | null): void =>
      finalizar(() => rejectPromise(new Error(`a sessão do executor encerrou sem resultado (código ${code})`)))
    proc.on('exit', (code) => {
      const teto = setTimeout(() => semResultado(code), 5_000)
      teto.unref?.()
      proc.once('close', () => clearTimeout(teto))
    })
    proc.on('close', (code) => semResultado(code))
  })
}

/**
 * Comando cru de leitura (ou de teste, G23 §2) na máquina do projeto —
 * devolve a saída E o código de saída. `observar` (abaixo) é a maioria dos
 * chamadores, que só querem o texto; `executar_fase` (G.25 §8 alavanca 6)
 * precisa do código também, para dizer "saiu 0" ou "saiu 1" sem a arquiteta
 * ter que reler a saída procurando.
 */
function executarBruto(
  pasta: string,
  comando: string,
  timeoutMs: number,
  /**
   * G.29 melhorias por agente, bloco 1: só a verificação do projeto (`rodarVerificacoesDoProjeto`) liga isto. No Windows (a máquina
   * do Jean, onde os testes secos rodam) não existe `/bin/sh` — o `execFile` falhava com ENOENT e o comando "saía 1" sem nunca ter
   * rodado, o que esconderia justamente a verificação do projeto. Ligado, o comando vai ao `cmd` lá; na VPS (Linux) nada muda. Os
   * outros chamadores (`observar_projeto`, o teste da fase) seguem exatamente como eram: `scripts/testar-situacionais.mjs` documenta
   * e depende de `observar()` não rodar no Windows.
   */
  portavel = false
): Promise<{ saida: string; codigo: number; estourou?: boolean }> {
  return new Promise((resolvePromise) => {
    const [programa, argumentos] = portavel && process.platform === 'win32' ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', comando]] : ['/bin/sh', ['-c', comando]]
    execFile(
      programa,
      argumentos,
      { cwd: pasta, timeout: timeoutMs, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const saida = `${stdout}${stderr}`.trim()
        const codigo = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0
        // `killed` = o `timeout` do execFile matou o processo: a verificação do projeto diz isso, em vez de um "saiu 1" mudo.
        const estourou = !!err && (err as { killed?: boolean }).killed === true
        resolvePromise({ saida: saida || (err ? String(err) : '(sem saída)'), codigo, ...(estourou ? { estourou: true } : {}) })
      }
    )
  })
}

/**
 * G.29 melhorias por agente, bloco 1: roda os `comandosDeVerificacao` do projeto (lint, typecheck…) na pasta dada, um a um, com o
 * teto de `TETOS_DOS_AGENTES.tempoDaVerificacaoMs` por comando. Mesmo mecanismo do teste da fase (`executarBruto`); um comando que
 * estoura o tempo volta como falha com a linha dizendo isso, não como "saiu 1" mudo.
 */
function rodarVerificacoesDoProjeto(pasta: string, comandos: readonly string[]): Promise<ResultadoDeVerificacao[]> {
  return rodarVerificacoes(comandos, async (comando) => {
    const r = await executarBruto(pasta, comando, TETOS_DOS_AGENTES.tempoDaVerificacaoMs, true)
    // 16/11 (rodada 9, item 3): cortado nos 120 s = SEM VEREDITO (`estourou`), não vermelho: o que veio antes do corte não entra na comparação.
    return r.estourou ? { ...r, saida: `${r.saida}\n(${textoDoComandoCortado(TETOS_DOS_AGENTES.tempoDaVerificacaoMs)}; o comando foi interrompido)` } : r
  })
}

/**
 * 15/11 (C1; avaliação de 14/11, 4.2): roda as ÁREAS do mapa de testes que casam com os arquivos da fase, pelo mesmo mecanismo e
 * com o mesmo teto por comando da verificação do projeto. O resultado leva `area` (e `vermelhos`, por nome) para a comparação com a base.
 */
export async function rodarAreasDoMapa(
  pasta: string,
  areas: readonly AreaParaRodar[],
  /** 16/11 (rodada 9, item 3): o registro do projeto; sem ele, toda área roda (o que os testes antigos esperam). */
  registro?: { home: string; apelido: string; repositorio: string; atividade?: string }
): Promise<ResultadoDeVerificacao[]> {
  const conhecidas = registro ? medidasDoProjeto(registro.home, registro.apelido, registro.repositorio) : new Map()
  // Área cuja última medida foi cortada no teto NÃO roda na verificação da fase (240 s por fase por uma comparação cega: o `os` da Api na rodada 9);
  // fica para a suíte inteira do review. Depois de 7 dias sem medida nova ela tenta uma vez.
  const pulada = (a: AreaParaRodar): boolean => areaCortadaNoRegistro(conhecidas.get(a.comando))
  const aRodar = areas.filter((a) => !pulada(a))
  const medidas = await rodarVerificacoesDoProjeto(pasta, aRodar.map((a) => a.comando))
  const medidaDe = new Map(aRodar.map((a, i) => [a.comando, { ...medidas[i], area: a.area }]))
  // Cortou agora: o registro lembra JÁ (e não só no fim da verificação), para o "depois" da mesma fase pular a área em vez de gastar mais 120 s.
  if (registro) {
    const cortadas = [...medidaDe.values()].filter((m) => m.estourou)
    if (cortadas.length) lembrarMedidasDaVerificacao(registro.home, registro.apelido, registro.repositorio, cortadas, registro.atividade)
  }
  return areas.map((a) =>
    pulada(a)
      ? {
          comando: a.comando,
          codigo: 0,
          linhas: [`área ${a.area}: leva mais que o teto (${TETOS_DOS_AGENTES.tempoDaVerificacaoMs / 1000} s); fica para a suíte inteira do review`],
          area: a.area,
          estourou: true,
          pulada: true
        }
      : (medidaDe.get(a.comando) as ResultadoDeVerificacao)
  )
}

/**
 * 15/11 (C1): a foto da árvore de trabalho — cada arquivo alterado ou novo (fora do .gitignore) com o hash do conteúdo. Não toca índice
 * nem árvore. A diferença entre a foto de antes e a de depois do dev são os arquivos que ESTA fase tocou (`arquivosMudadosEntreFotos`).
 * `null` quando não dá para medir (pasta sem git): sem foto, as áreas não rodam e a linha do resultado diz isso.
 */
function fotoDaArvoreDeTrabalho(pasta: string): FotoDaArvore | null {
  const mudados = git(pasta, ['-c', 'core.quotepath=off', 'diff', 'HEAD', '--name-only'])
  const novos = git(pasta, ['-c', 'core.quotepath=off', 'ls-files', '--others', '--exclude-standard'])
  if (!mudados.ok || !novos.ok) return null
  const nomes = [...new Set([...mudados.saida.split('\n'), ...novos.saida.split('\n')].map((n) => n.trim()).filter(Boolean))]
  const foto: FotoDaArvore = {}
  const existentes = nomes.filter((n) => existsSync(resolve(pasta, n)))
  for (const n of nomes) if (!existentes.includes(n)) foto[n] = 'apagado'
  if (existentes.length) {
    const hashes = git(pasta, ['hash-object', '--stdin-paths'], { entrada: `${existentes.join('\n')}\n` })
    const linhas = hashes.saida.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!hashes.ok || linhas.length !== existentes.length) return null
    existentes.forEach((n, i) => (foto[n] = linhas[i]))
  }
  return foto
}

const caminhoDaFoto = (pastaFases: string, numero: number): string => join(pastaFases, `arvore-fase-${numero}.antes.json`)
function lerFotoDaFase(pastaFases: string, numero: number): FotoDaArvore | null {
  try {
    const c = caminhoDaFoto(pastaFases, numero)
    return existsSync(c) ? (JSON.parse(readFileSync(c, 'utf8')) as { arquivos: FotoDaArvore }).arquivos : null
  } catch {
    return null
  }
}
function gravarFotoDaFase(pastaFases: string, numero: number, foto: FotoDaArvore): void {
  try {
    mkdirSync(pastaFases, { recursive: true })
    writeFileSync(caminhoDaFoto(pastaFases, numero), JSON.stringify({ numero, arquivos: foto }, null, 2) + '\n', 'utf8')
  } catch {
    // é evidência: sem gravar, a foto vale na memória desta chamada
  }
}

/**
 * Item 1 do PENDENCIAS-V2 (REIN 27/10: a verificação do Web custou ~12 min, seis comandos com `build` antes e depois de cada
 * fase): a ASSINATURA da árvore de trabalho de um repositório — o hash da árvore (`git write-tree`) com TUDO o que está na pasta,
 * rastreado ou novo, respeitando o `.gitignore`. É o que diz "nada mudou no repositório desde o 'depois' da fase anterior": a
 * mesma assinatura, a base de agora é aquele "depois", sem rodar os comandos de novo. Independe de commit (consolidar entre as
 * fases não invalida o reaproveitamento) e não toca o índice real: o `add -A` é num índice temporário. `null` quando não dá para
 * medir (pasta sem git, git falhou) — e aí a base é medida, como sempre foi.
 */
function hashDaArvoreDeTrabalho(pasta: string): string | null {
  let temporaria: string | null = null
  try {
    temporaria = mkdtempSync(join(tmpdir(), 'mikoshi-arvore-'))
    const indice = join(temporaria, 'index')
    const real = git(pasta, ['rev-parse', '--git-path', 'index'])
    if (!real.ok) return null
    if (existsSync(resolve(pasta, real.saida))) copyFileSync(resolve(pasta, real.saida), indice)
    const env = { GIT_INDEX_FILE: indice }
    const adicionou = git(pasta, ['add', '-A', '--', '.'], { env })
    if (!adicionou.ok) return null
    const arvore = git(pasta, ['write-tree'], { env })
    return arvore.ok && /^[0-9a-f]{40,64}$/.test(arvore.saida) ? arvore.saida : null
  } catch {
    return null
  } finally {
    if (temporaria) rmSync(temporaria, { recursive: true, force: true })
  }
}

/**
 * Comando cru de leitura (ou de teste, G23 §2) na máquina do projeto — a
 * evidência que a arquiteta colhe entre fases. `timeoutMs` default é o de
 * leitura; `observar_projeto` manda `OBSERVAR_TESTE_TIMEOUT_MS` quando o
 * comando é de teste, porque uma suíte de verdade não cabe em 60s.
 */
function observar(pasta: string, comando: string, timeoutMs: number = OBSERVAR_TIMEOUT_MS): Promise<string> {
  return executarBruto(pasta, comando, timeoutMs).then((r) => r.saida)
}

// ------------------------------------------------------------------ o observador do observar_projeto
// Regra do Jean (2026-10-19): a Arquiteta decide; quem executa é subagente,
// com só o contexto do que precisa. Na terceira rodada da atividade da versão,
// o discovery foram 66 leituras uma a uma, cada uma uma volta ao Opus com a
// conversa engordando (124 KB de saída) — 361 s de modelo para 2 s de comando.
// Agora cada `observar_projeto` abre um observador Sonnet só leitura: ele roda
// a lista, segue a pista e devolve só o destilado; o cru vai para o disco.

export type LeituraDoObservador = { ferramenta: string; entrada: string; saida: string; erro: boolean }
export type ObservadorFn = (args: {
  objetivo: string
  comandos: string[]
  cwd: string
  limite: number
  comandosDeTeste: readonly string[]
  /** Item 16: a chamada é da PO — o observador roda com o envelope que não lê código e com o contrato de quem olha o produto. */
  daPO?: boolean
  /** 14/11 (ponto 5): a pasta `provas/` da atividade ativa — 4 dos 19 "Não consegui" da semana de 09/11 eram arquivo de lá. */
  provas?: string
}) => Promise<{ resultado: string; custoUsd: number; leituras: LeituraDoObservador[] }>

/** Até quantos comandos a Arquiteta manda por chamada, e quantas leituras de pista o observador faz além deles. */
const COMANDOS_POR_OBSERVACAO = 10
const LEITURAS_DE_PISTA = 10
// 08/11: a observação 014 da 6.4 repetida — Sonnet 5 na atividade 60 s; Sonnet 5.5 33 s; Haiku 5.5 em esforço baixo 20 s, com a mesma
// resposta e um defeito a mais achado. O observador lê e relata: o desenho do dev (modelo rápido, esforço baixo).
const MODELO_DO_OBSERVADOR = 'claude-haiku-5-5'

const CONTRATO_DO_OBSERVADOR = `Você é o observador da Arquiteta da Mikoshi. Você lê o projeto por ela e devolve SÓ o que ela precisa para o objetivo que mandou — ela não vê o que você leu, só a sua resposta.

Regras:
- Só leitura. O envelope recusa qualquer escrita, e você não tenta contornar.
- Rode primeiro os comandos da lista, exatamente como estão, um por um (Bash).
- Se o objetivo pedir, siga a pista: abra o trecho que o grep achou, leia a função citada (Read, Grep, Glob, ou um comando de leitura). No máximo ${LEITURAS_DE_PISTA} leituras além da lista. Não leia o repositório inteiro.
- Não opine sobre o que fazer nem proponha plano: quem decide é a Arquiteta.
- ${REGRA_DE_IDIOMA}

Responda em até 3.000 caracteres, neste formato:
**Resposta:** o que o objetivo pergunta, direto.
**Evidência:** trechos LITERAIS — \`arquivo:linha\` seguido da linha copiada, ou o comando e a parte da saída que importa. Nunca parafraseie dentro da evidência.
**Testes:** para cada comando de teste, o código de saída e, se falhou, as linhas da falha. (Omita se não houve teste.)
**Não verifiquei:** o que ficou de fora e por quê. (Omita se nada.)`

/**
 * O observador a serviço da PO (G.29 melhorias por agente, item 16): o mesmo contrato, mais o limite do que ele lê. O envelope (`papel:
 * 'observador-po'`) é quem impede de verdade; este texto é para ele não gastar a leitura tentando, e para dizer o que fazer com o que o
 * produto não mostra.
 */
const CONTRATO_DO_OBSERVADOR_PO = `${CONTRATO_DO_OBSERVADOR}

Você serve à PO, que olha o PRODUTO, não o código. Leia só: README, documentos (\`docs/\`, qualquer \`*.md\`), a \`.IA\` (menos \`environment/\`), os textos de interface (arquivos de tradução: \`*.po\`, \`*.json\` em locales/lang/i18n, \`*.php\` em lang/) e os templates de tela (\`*.blade.php\`, \`*.vue\`, \`*.tsx\`/\`*.jsx\` em pages/views/screens/components — só para ler os TEXTOS que a pessoa vê). \`grep\` só sobre esses caminhos, sempre com caminho explícito. O envelope RECUSA código-fonte, teste e qualquer programa do projeto: não tente contornar. O que só o código responde vai em "Não verifiquei", com a pergunta que a Arquiteta responderia; não reconstrua o comportamento a partir de código.`

/**
 * 14/11 (ponto 5 da avaliação da semana): os caminhos RELATIVOS dos comandos que não existem na Pasta, com os arquivos de mesmo nome que o
 * repositório tem (`git ls-files`). Vai no pedido do observador como dica — ele roda no caminho certo em vez de desistir com "Não consegui"
 * (9 dos 19 da semana de 09/11 eram caminho chutado, como `src/components` no lugar de `src/componentes`). Só lê; nunca recusa.
 */
export function dicasDeCaminho(comandos: readonly string[], pasta: string, existe: (c: string) => boolean = existsSync, listar?: () => string[]): string {
  const candidatos = new Set<string>()
  for (const c of comandos) {
    for (const t of c.split(/\s+/)) {
      const limpo = t.replace(/^['"]|['"]$/g, '').replace(/:\d+(?::\d+)?$/, '')
      if (!limpo || limpo.startsWith('-') || limpo.startsWith('/') || limpo.includes('..') || /[*?$`|<>;&(){}]/.test(limpo)) continue
      if (!/\/|\.[A-Za-z0-9]{1,5}$/.test(limpo) || !/[A-Za-z]/.test(limpo)) continue
      if (!/\.[A-Za-z0-9]{1,5}$/.test(limpo.split('/').pop() ?? '')) continue
      candidatos.add(limpo)
    }
  }
  const faltam = [...candidatos].filter((c) => !existe(join(pasta, c)))
  if (!faltam.length) return ''
  let todos: string[] = []
  try {
    todos = listar ? listar() : execFileSync('git', ['ls-files'], { cwd: pasta, encoding: 'utf8', timeout: 10_000, maxBuffer: 32 * 1024 * 1024 }).split('\n').filter(Boolean)
  } catch {
    todos = []
  }
  const linhas = faltam.slice(0, 5).map((c) => {
    const nome = c.split('/').pop()!
    const achados = todos.filter((x) => x === nome || x.endsWith(`/${nome}`)).slice(0, 3)
    return `- \`${c}\` não existe na Pasta${achados.length ? `; com esse nome existe: ${achados.map((x) => `\`${x}\``).join(', ')}` : ''}`
  })
  return `\n\n**Caminhos do pedido que não existem** (conferido antes de abrir):\n${linhas.join('\n')}`
}

export function pedidoDoObservador(objetivo: string, comandos: string[], cwd: string, raiz?: string, repositorios: { nome: string; pasta: string }[] = [], provas?: string): string {
  // Na 1.1 da REIN os observadores rodavam na pasta do Ctrle com caminhos escritos a partir da raiz do projeto
  // e gastavam metade das chamadas em `pwd; ls` relendo os mesmos arquivos.
  // 25/10: o cwd já é a pasta do repositório pedido, mas o observador não sabia onde ficam OS OUTROS (a raiz do projeto nem é
  // repositório) e voltava a procurar com `ls`/`find`: o pedido agora lista cada repositório com o caminho absoluto.
  // 14/11 (ponto 5 da avaliação da semana): "tente UMA vez o absoluto" fazia o observador desistir — 19 "Não consegui" em 620 observações
  // da semana de 09/11, 9 por caminho chutado na pergunta (`src/components` em vez de `src/componentes`). Agora ele procura UMA vez pelo
  // NOME do arquivo antes de desistir, e diz qual caminho valeu.
  const ondeProcurar =
    '\n\nCaminho relativo vale a partir da Pasta acima. Se um caminho do pedido não existir, procure UMA vez pelo NOME (Glob `**/<nome do arquivo>` na Pasta e nos repositórios listados; para pasta, `ls` do diretório pai), rode o comando no caminho achado e diga na resposta qual caminho valeu. Não fique em `pwd`/`ls` repetidos.' +
    (raiz && raiz !== cwd ? ` A raiz do projeto é \`${raiz}\`.` : '')
  const lista = repositorios.length
    ? `\n\n**Repositórios do projeto** (caminho absoluto de cada um; para ler outro que não o da Pasta, use o caminho daqui, sem procurar):\n${repositorios.map((r) => `- ${r.nome}: \`${r.pasta}\`${r.pasta === cwd ? ' ← a Pasta' : ''}`).join('\n')}`
    : ''
  const daAtividade = provas ? `\n\n**Provas desta atividade:** \`${provas}\` (scripts e saídas das fases; leitura liberada).` : ''
  return `**Objetivo:** ${objetivo.trim()}\n\n**Pasta:** \`${cwd}\`${ondeProcurar}${lista}${daAtividade}${dicasDeCaminho(comandos, cwd)}\n\n**Comandos, nesta ordem:**\n${comandos.map((c, i) => `${i + 1}. \`${c}\``).join('\n')}`
}

/** A sessão Sonnet de verdade: só leitura, com teto de ferramentas, e cada leitura colhida crua dos eventos. */
function observadorPadrao(opts: OpcoesArquiteta): ObservadorFn {
  return async ({ objetivo, comandos, cwd, limite, comandosDeTeste, daPO, provas }) => {
    const leituras: LeituraDoObservador[] = []
    const abertas = new Map<string, LeituraDoObservador>()
    const aoEvento = (msg: Record<string, unknown>): void => {
      if (msg.event === 'ferramenta-inicio' && typeof msg.toolUseId === 'string') {
        const entrada = (msg.input ?? {}) as Record<string, unknown>
        const l: LeituraDoObservador = {
          ferramenta: String(msg.nome ?? '?'),
          entrada: String(entrada.command ?? entrada.file_path ?? entrada.pattern ?? JSON.stringify(entrada)),
          saida: '',
          erro: false
        }
        leituras.push(l)
        abertas.set(msg.toolUseId, l)
      } else if (msg.event === 'ferramenta-fim' && typeof msg.toolUseId === 'string') {
        const l = abertas.get(msg.toolUseId)
        if (l) {
          l.saida = String(msg.saida ?? '')
          l.erro = msg.erro === true
          abertas.delete(msg.toolUseId)
        }
      }
    }
    const r = await rodarExecutor(opts, pedidoDoObservador(objetivo, comandos, cwd, opts.projeto.pasta, ehMultiRepo(opts.projeto) ? (opts.projeto.repositorios ?? []).map((r) => ({ nome: r.nome, pasta: r.pasta })) : [], provas), daPO ? CONTRATO_DO_OBSERVADOR_PO : CONTRATO_DO_OBSERVADOR, MODELO_DO_OBSERVADOR, null, true, { cwd, observador: true, ...(daPO ? { observadorPo: true } : {}), limiteDeFerramentas: limite, aoEvento, raizesExtras: [join(opts.home, 'atividades'), join(opts.home, 'backlog')] }, undefined, comandosDeTeste)
    return { resultado: r.resultado, custoUsd: r.custoUsd, leituras }
  }
}

/**
 * Só para os testes: roda a lista crua, sem modelo — o comportamento de antes
 * do observador. Os testes das travas medem a contagem e o texto, não o Sonnet.
 */
export const observadorCru: ObservadorFn = async ({ comandos, cwd, comandosDeTeste }) => {
  const leituras: LeituraDoObservador[] = []
  for (const c of comandos) {
    const ehTeste = ehComandoDeTeste(c, comandosDeTeste)
    const r = await executarBruto(cwd, c, ehTeste ? OBSERVAR_TESTE_TIMEOUT_MS : OBSERVAR_TIMEOUT_MS)
    leituras.push({ ferramenta: 'Bash', entrada: c, saida: r.saida, erro: r.codigo !== 0 })
  }
  return { resultado: leituras.map((l) => (comandos.length > 1 ? `$ ${l.entrada}\n${l.saida}` : l.saida)).join('\n\n'), custoUsd: 0, leituras }
}

/**
 * O rastro cru de uma observação: o que o observador rodou e a saída de cada
 * leitura (cortada em 4.000 caracteres pelo executor). Na pasta da atividade
 * (`observacoes/`), ou na das sessões quando ainda não há atividade aberta.
 */
function gravarRastroDaObservacao(pasta: string, objetivo: string, comandos: string[], resultado: string, leituras: LeituraDoObservador[], custoUsd: number): string | null {
  try {
    mkdirSync(pasta, { recursive: true })
    const n = readdirSync(pasta).filter((f) => /^\d{3}\.md$/.test(f)).length + 1
    const arquivo = join(pasta, `${String(n).padStart(3, '0')}.md`)
    const cru = leituras
      .map((l, i) => `### ${i + 1}. ${l.ferramenta}: \`${l.entrada.replace(/`/g, "'")}\`${l.erro ? ' (erro)' : ''}\n\n\`\`\`\n${l.saida.replace(/```/g, "'''")}\n\`\`\``)
      .join('\n\n')
    writeFileSync(
      arquivo,
      `# Observação ${String(n).padStart(3, '0')} — ${new Date().toISOString()}\n\n**Objetivo:** ${objetivo}\n\n**Comandos da Arquiteta:**\n${comandos.map((c) => `- \`${c}\``).join('\n')}\n\n**Custo:** US$ ${custoUsd.toFixed(4)} · ${leituras.length} leitura(s)\n\n## O que o observador respondeu\n\n${resultado}\n\n## Cada leitura, crua\n\n${cru || '_(nenhuma ferramenta usada)_'}\n`,
      'utf8'
    )
    return arquivo
  } catch {
    return null
  }
}

/**
 * O primeiro comando entre crases do campo `teste` de uma fase que
 * `ehComandoDeTeste` aceita (G.25 §8 alavanca 6) — é o que `executar_fase`
 * roda sozinha ao voltar do executor, para a saída chegar junto com o
 * relato em vez de a arquiteta ter que pedir `observar_projeto` de novo.
 * `null` quando nenhum trecho entre crases é um comando de teste reconhecido
 * (a fase pode ter escrito o teste em prosa, sem comando — legítimo, e a
 * ferramenta diz isso em vez de inventar um comando).
 *
 * Item 4 do PENDENCIAS-V2 (REIN 27/10): devolve o comando que RODA, não o
 * texto da fase — com `"$PWD"` e o caminho absoluto do repositório (`pasta`)
 * valendo o mesmo, e o sufixo de um embrulho declarado (`php artisan test
 * --testsuite=…` com `docker run … php artisan test` no ambiente) rodando
 * DENTRO do embrulho (ver `comandoDeTesteParaRodar`).
 */
function extrairComandoDeTeste(teste: string, extras: readonly string[], pasta?: string): string | null {
  const candidatos = [...teste.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim())
  for (const c of candidatos) {
    const roda = c ? comandoDeTesteParaRodar(c, extras, pasta) : null
    if (roda) return roda
  }
  return null
}

/**
 * G.25 §12 (rodada 4f) — o caso do "teste complexo": o executor da fase 4
 * abriu subagente, agendou despertar e chamou `ListAgents` (ferramentas de
 * harness que um executor não deveria ter — corrigido no item 1, `ponte/
 * ponte-trabalho.mjs`), e a partir dali o SDK passou a negar as chamadas
 * dele com a mensagem GENÉRICA "The user doesn't want to take this action
 * right now. STOP…" — que não é a recusa do envelope (essa vem com "Fora do
 * envelope desta sessão…" e já é clara) e não deixa rastro em
 * `permissao-decidida`. O executor relatou "Parei — o sistema indicou que a
 * ação não deve prosseguir" e a fase terminou sem editar nada; a Arquiteta
 * chamou `executar_fase` de novo e só viu "a fase já está em curso", sem
 * saber que o executor tinha sido barrado.
 *
 * Esta função lê o RELATO que `rodarExecutor` devolveu (não os eventos brutos
 * — aqueles já viraram texto por essa altura) atrás dos sinais desse
 * travamento, para `executar_fase` diagnosticar de cara em vez de a
 * Arquiteta descobrir turno por turno.
 */
function relatoBarradoPeloHarness(resultado: string): boolean {
  const sinais = [
    'Parei —',
    'não deve prosseguir',
    'blocked by user action',
    "doesn't want to take this action"
  ]
  return sinais.some((sinal) => resultado.includes(sinal))
}

/**
 * A fase que rodou IMEDIATAMENTE ANTES de `numeroAtual`, na ordem do array
 * (não a ordem numérica — `Fase.numero` é identidade, não posição, ver o
 * comentário do campo em atividades.ts) — e já concluída (`ok`). É o
 * candidato a "sessão anterior" que `executar_fase` considera retomar (G.25
 * §8 alavanca 5): só o array respeita a ordem em que as fases de fato
 * rodaram, incluindo as que `acrescentar_fase` inseriu no meio.
 */
function faseImediatamenteAnterior(atividade: Atividade, numeroAtual: number): Fase | undefined {
  const indice = atividade.fases.findIndex((f) => f.numero === numeroAtual)
  if (indice <= 0) return undefined
  for (let i = indice - 1; i >= 0; i--) {
    if (atividade.fases[i].estado === 'ok') return atividade.fases[i]
  }
  return undefined
}

/** Aspas simples para `/bin/sh` — o caminho vem do modelo e não pode virar comando. */
function aspasSh(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * Quais dos caminhos o git NÃO enxerga — a metade do review que não pode
 * depender do revisor.
 *
 * Por que existe: `notas/VIGIA.md` num projeto onde `notas/` está no
 * `.git/info/exclude` fez `git status --short` e `git diff` voltarem vazios nas
 * duas rodadas de review. Isso não é peculiaridade daquele teste — a `.IA/` de
 * TODO projeto é excluída de propósito (§0.3), então todo review de mudança na
 * `.IA` começa assim. O revisor compensou sozinho e achou defeito real, mas não
 * disse que estava cego, e a arquiteta recebeu um veredito de aparência normal.
 *
 * Medido, não declarado: nenhum campo novo guarda "o que mudou" (§0.3.2 — um
 * segundo lugar que declara a verdade desatualiza). O que a arquiteta informa é
 * ONDE olhar; se aquilo tem diff é o git quem responde, agora, aqui.
 *
 * Sem saída = o caminho não aparece nem como mudança pendente nem como arquivo
 * versionado: ignorado, fora do repo ou inexistente. Os três dão no mesmo para
 * quem ia revisar por diff.
 */
/**
 * Fase 4 do plano multi-repo: o git cego medido em cada repositório. O caminho
 * vem com o nome do repositório na frente (`api/app/X.php`); sem um prefixo que
 * seja repositório da lista, ele conta como cego (não há git que o enxergue).
 */
async function caminhosCegosPorRepositorio(opts: OpcoesArquiteta, caminhos: string[]): Promise<string[]> {
  const porRepo = new Map<RepositorioDoProjeto, { rel: string; original: string }[]>()
  const cegos: string[] = []
  for (const c of caminhos) {
    const [primeiro, ...resto] = c.replace(/^\.?\//, '').split('/')
    const repo = repositorioPorNome(opts.projeto, primeiro)
    if (!repo || !resto.length) { cegos.push(c); continue }
    porRepo.set(repo, [...(porRepo.get(repo) ?? []), { rel: resto.join('/'), original: c }])
  }
  for (const [repo, itens] of porRepo) {
    const cegosDoRepo = new Set(await caminhosInvisiveisAoGit(repo.pasta, itens.map((i) => i.rel)))
    for (const i of itens) if (cegosDoRepo.has(i.rel)) cegos.push(i.original)
  }
  return cegos
}

async function caminhosInvisiveisAoGit(pasta: string, caminhos: string[]): Promise<string[]> {
  const lista = caminhos.map(aspasSh).join(' ')
  const saida = await observar(
    pasta,
    `for p in ${lista}; do ` +
      `if [ -n "$(git status --porcelain -- "$p" 2>/dev/null)$(git ls-files -- "$p" 2>/dev/null)" ]; ` +
      `then echo "VE $p"; else echo "CEGO $p"; fi; done`
  )
  return saida
    .split('\n')
    .filter((l) => l.startsWith('CEGO '))
    .map((l) => l.slice(5).trim())
}

/**
 * Os caminhos que vêm depois de " -- " num comando de git escrito pela
 * arquiteta (ex.: "git status --short -- notas/VIGIA.md" → ["notas/VIGIA.md"]).
 *
 * Só existe para dar um candidato real a `caminhosInvisiveisAoGit` dentro de
 * `observar_projeto` (item 18, `arquiteta:consolidacao-pendencia`): sem a
 * arquiteta ter apontado ELA MESMA um caminho, não há o que medir — inventar
 * um caminho para checar seria o gatilho frágil que o pedido pediu para não
 * criar. Vazio quando o comando não usa "--", que é o caso comum.
 */
function caminhosApósDoisTracos(comando: string): string[] {
  const i = comando.indexOf(' -- ')
  if (i === -1) return []
  return comando
    .slice(i + 4)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * G.25 §10 item 3 (rodada 4d, 2026-09-14) — só para `classificar()` de
 * `observar_projeto`, NUNCA para o comando que de fato roda (ver o
 * comentário na chamada). `risco.ts` (`classificarComando`/`ehLeitura`) parte
 * o comando em `;`/`&&`/`||`/`|` sem saber o que está dentro de aspas —
 * `sed -n '1,15p;55,66p' README.md` virava dois pedaços quebrados e `grep -n
 * "a\|b"` perdia o padrão no meio de um split por `|`. Aqui, cada trecho
 * entre aspas simples/duplas casadas vira o mesmo número de `x` (preserva o
 * tamanho, então uma mensagem de recusa que cite posição não mente) — sem
 * NENHUM operador de shell sobrando por dentro, e as aspas em si ficam, para
 * quem procura caminho entre aspas (`REDIRECIONA`/`extrairCaminhos`) continuar
 * enxergando que ali havia uma string. Escapes (`\"` dentro de aspas duplas)
 * contam como parte do corpo, não fecham a aspa — não é um parser de shell
 * completo, é o bastante para não confundir pontuação de dentro de string com
 * encadeamento de fora.
 */
function neutralizarConteudoEntreAspas(comando: string): string {
  return comando.replace(
    /'([^']*)'|"((?:\\.|[^"\\])*)"/g,
    (bruto: string, simples: string | undefined, dupla: string | undefined) => {
      const aspa = bruto[0]
      const corpo = simples ?? dupla ?? ''
      return `${aspa}${'x'.repeat(corpo.length)}${aspa}`
    }
  )
}

/**
 * G.22 (2026-09-13) — "concluída com sucesso" num projeto de deploy autônomo
 * tem de querer dizer "está em produção" ou "não havia nada para publicar".
 * Antes isso era só prosa da metodologia: nada impedia concluir com a branch
 * parada. Chamada por `concluir_atividade` ANTES de fechar.
 *
 * Só age com `deploy: 'autonomo'` e branch da atividade. Mede no git o que a
 * branch mudou desde a base; sem arquivo mudado, nada a publicar. Com mudança:
 *  - `semProducaoMotivo` preenchido → conclui, mas o bloco diz "NÃO foi para
 *    produção" com o motivo (a saída honesta, nunca o silêncio);
 *  - senão exige `producao` e CONFERE: o commit do merge está em
 *    `origin/<base>`, e nele cada arquivo que a branch mudou tem o MESMO
 *    conteúdo da branch (funciona para squash, onde o commit da branch nunca
 *    vira ancestral); e, havendo Vercel na ficha, um deploy READY desse commit
 *    em cada projeto listado. Railway fica como relato — não há cliente dela
 *    aqui dentro (é MCP da sessão).
 */
export async function verificarProducaoAoConcluir(
  opts: OpcoesArquiteta,
  a: Atividade,
  producao: { pr: string; merge: string; deploys: string } | undefined,
  semProducaoMotivo: string | undefined
): Promise<{ ok: true; bloco: string; linha?: string } | { ok: false; mensagem: string }> {
  const integ = opts.integracoes
  if (integ?.politica.deploy === 'autonomo' && ehMultiRepo(opts.projeto)) {
    // docs/PLANO-MULTI-REPO.md §5: produção autônoma com vários repositórios
    // (ordem dos merges, qual projeto de deploy é de qual repo) ainda não existe.
    return { ok: true, bloco: '\n\n**Produção:** este projeto tem vários repositórios — merge e deploy ficam com o Jean (produção autônoma com vários repositórios ainda não existe).' }
  }
  if (integ?.politica.deploy !== 'autonomo' || !a.branch) return { ok: true, bloco: '' }
  const base = branchBaseDaAtividade(opts, a)
  if (!base) return { ok: true, bloco: '' }
  const pasta = opts.projeto.pasta
  const fetch = git(pasta, ['fetch', 'origin', base])
  if (!fetch.ok) return { ok: false, mensagem: `não consegui "git fetch origin ${base}" para conferir a produção: ${fetch.saida}` }
  const mb = git(pasta, ['merge-base', `origin/${base}`, a.branch])
  if (!mb.ok) return { ok: false, mensagem: `não achei a base comum entre ${a.branch} e origin/${base}: ${mb.saida}` }
  const nomes = git(pasta, ['diff', '--name-only', mb.saida, a.branch])
  const alterados = nomes.ok ? nomes.saida.split('\n').filter(Boolean) : []
  if (alterados.length === 0) {
    return { ok: true, bloco: `\n\n**Produção:** nada a publicar — a branch \`${a.branch}\` não mudou nenhum arquivo versionado em relação a origin/${base}.` }
  }
  const motivo = semProducaoMotivo?.trim()
  if (motivo) {
    return {
      ok: true,
      bloco: `\n\n**Produção:** ⚠ NÃO foi para produção. A branch \`${a.branch}\` muda ${alterados.length} arquivo(s) que não chegaram a origin/${base}. Motivo declarado: ${motivo}`
    }
  }
  const passos = `publicar_branch → create_pull_request (base ${base}) → merge_pull_request → acompanhar os deploys até ficarem prontos → concluir_atividade com "producao" (pr, merge = o sha do commit do merge em ${base}, deploys = o estado final de cada plataforma)`
  if (!producao) {
    return {
      ok: false,
      mensagem: `este projeto publica em produção sozinho (deploy autônomo) e a branch \`${a.branch}\` muda ${alterados.length} arquivo(s) versionado(s) que ainda não foram conferidos em origin/${base}. Não conclua com o trabalho parado na branch: ${passos}. Se ele NÃO deve ir para produção agora, diga por quê em "sem_producao_motivo".`
    }
  }
  const sha = producao.merge.trim()
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) {
    return { ok: false, mensagem: `"producao.merge" precisa ser o sha do commit do merge em ${base} (7 a 40 hexadecimais) — veio "${sha}".` }
  }
  const ancestral = git(pasta, ['merge-base', '--is-ancestor', sha, `origin/${base}`])
  if (!ancestral.ok) {
    return { ok: false, mensagem: `o commit ${sha} não está em origin/${base} (conferido depois de "git fetch"). O merge aconteceu? ${passos}.` }
  }
  const divergentes = alterados.filter((arq) => !git(pasta, ['diff', '--quiet', sha, a.branch as string, '--', arq]).ok)
  if (divergentes.length > 0) {
    return {
      ok: false,
      mensagem: `o commit ${sha} está em origin/${base}, mas não tem o conteúdo da branch em: ${divergentes.slice(0, 15).join(', ')}${divergentes.length > 15 ? '…' : ''}. Ou o merge é de outra coisa, ou a branch ganhou commit depois do merge — publique e faça o merge do que falta.`
    }
  }
  let vercel = ''
  const projetosVercel = integ.politica.integracoes.vercel.nivel !== 'nenhum' ? (integ.politica.integracoes.vercel.projetos ?? []) : []
  // G.25 §9 (R4d, item 6): `todosVercelReady` alimenta a LINHA de uma
  // frase do boletim (`linha`, abaixo) — só true quando TODO projeto
  // listado teve deploy READY conferido de verdade (não quando algum caiu
  // em "não consegui consultar", que segue sem derrubar a conclusão).
  let todosVercelReady = projetosVercel.length > 0
  if (projetosVercel.length > 0) {
    const cliente =
      integ.clienteVercel ?? criarClienteVercel({ lerToken: () => lerValorDoEnv(integ.caminhoContaEnv, 'VERCEL_TOKEN') })
    const linhas: string[] = []
    for (const projeto of projetosVercel) {
      let lista: Awaited<ReturnType<ClienteVercel['deploys']>>
      try {
        lista = await cliente.deploys(projeto, 20)
      } catch (err) {
        linhas.push(`${projeto}: não consegui consultar a Vercel (${String(err).slice(0, 120)}) — não verificado`)
        todosVercelReady = false
        continue
      }
      const doMerge = lista.filter((d) => d.commit && (d.commit.startsWith(sha) || sha.startsWith(d.commit)))
      const pronto = doMerge.find((d) => d.state === 'READY')
      if (!pronto) {
        const estado = doMerge[0]?.state ?? 'nenhum deploy desse commit ainda'
        return {
          ok: false,
          mensagem: `a Vercel ainda não tem deploy READY do commit ${sha} em ${projeto} (agora: ${estado}). Acompanhe com vercel_deploys/vercel_deploy_detalhe até ficar pronto — se o build quebrou, leia o log e abra fase de correção.`
        }
      }
      linhas.push(`${projeto}: READY (${pronto.uid}) — verificado`)
    }
    vercel = ` Vercel conferida na hora: ${linhas.join('; ')}.`
  }
  return {
    ok: true,
    bloco: `\n\n**Produção:** PR ${producao.pr.trim()} · merge \`${sha}\` em origin/${base} — conferido: está na base e tem o conteúdo da branch nos ${alterados.length} arquivo(s).${vercel} Deploys (relato da Arquiteta): ${producao.deploys.trim()}`,
    // G.25 §9 (R4d, item 6): a linha CURTA para o boletim — o bloco prosa
    // acima entra no `consolidacao` gravado no historico.md, mas o
    // `truncarNaFrase(LIMITE_BLOCO_AVISO)` do texto do aviso cortava ANTES
    // de chegar nele (achado do ctrle2). Uma linha cabe sempre.
    linha: `PR ${producao.pr.trim()} · merge \`${sha.slice(0, 7)}\` em ${base}${projetosVercel.length ? (todosVercelReady ? ' · Vercel READY' : ' · Vercel não verificada') : ''}`
  }
}

/**
 * Roda um comando de git na pasta dada e devolve saída + código.
 *
 * Síncrono de propósito: as operações de worktree e merge são rápidas e
 * precisam ser SEQUENCIAIS entre si — duas mexendo no mesmo `.git` ao mesmo
 * tempo é a corrida que esta etapa existe para evitar, não para criar.
 */
function git(pasta: string, args: string[], extra: { env?: Record<string, string>; entrada?: string; timeoutMs?: number } = {}): { ok: boolean; saida: string } {
  try {
    const saida = execFileSync('git', args, {
      cwd: pasta,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      ...(extra.timeoutMs ? { timeout: extra.timeoutMs } : {}),
      ...(extra.env ? { env: { ...process.env, ...extra.env } } : {}),
      ...(extra.entrada !== undefined ? { input: extra.entrada } : {})
    })
    return { ok: true, saida: String(saida).trim() }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string }
    return { ok: false, saida: `${String(e?.stdout ?? '')}${String(e?.stderr ?? '')}`.trim() }
  }
}

/**
 * Os caminhos de `arquivos` que NÃO têm mudança no repositório (2026-10-19).
 * Na terceira rodada da atividade da versão, a Arquiteta pediu um commit
 * "fix(test)" achando que o fix estava pendente; não estava, e o consolidar
 * sem lista levou o que estava sujo (a nota de uma ADR) com a mensagem errada.
 * Com a lista obrigatória e conferida, o engano para antes do commit. Uma pasta
 * listada vale se tiver qualquer mudança dentro dela.
 */
function semMudanca(pasta: string, lista: string[]): string[] {
  const modificados = arquivosModificados(pasta, true)
  const norm = (c: string) => c.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
  return lista.filter((c) => {
    const alvo = norm(c)
    return !modificados.some((m) => {
      const n = norm(m)
      return n === alvo || n.startsWith(`${alvo}/`)
    })
  })
}

/**
 * Os caminhos que `git status --porcelain` mostra modificados na pasta — o
 * que sobrou sem commit depois do `consolidar`, e a base de `semMudanca`.
 * Cada linha do porcelain é `XY caminho`, ou `XY origem -> destino` num rename
 * (fica o destino); aspas que o git põe em volta de um caminho com
 * espaço/caractere especial são removidas. `untrackedTodos`: arquivo novo
 * dentro de pasta nova aparece por inteiro, não só a pasta.
 */
function arquivosModificados(pasta: string, untrackedTodos = false): string[] {
  const r = git(pasta, ['status', '--porcelain', ...(untrackedTodos ? ['--untracked-files=all'] : [])])
  if (!r.ok || !r.saida) return []
  return r.saida
    .split('\n')
    .map((l) => l.trimEnd())
    .filter(Boolean)
    .map((l) => {
      const semStatus = l.slice(2).trim()
      const seta = semStatus.indexOf(' -> ')
      const caminho = seta === -1 ? semStatus : semStatus.slice(seta + 4)
      return caminho.replace(/^"|"$/g, '')
    })
    .filter(Boolean)
}

/**
 * `true` quando `caminho` (relativo à pasta do projeto, como a arquiteta
 * escreveu) resolve para DENTRO de `pasta` — a trava de `consolidar` contra
 * `arquivos` que tentam escapar do projeto (`../`, caminho absoluto de outro
 * lugar).
 */
function dentroDaPasta(pasta: string, caminho: string): boolean {
  const resolvido = resolve(pasta, caminho)
  return resolvido === pasta || resolvido.startsWith(pasta + sep)
}

/**
 * Onde vivem as worktrees das fases paralelas.
 *
 * **Dentro do `home`, que é a raiz do envelope** — e isso não é arrumação, é
 * requisito. A primeira versão as pôs em `~/mikoshi-ponte/worktrees/`, fora do
 * chão: o executor de uma fase paralela que usasse caminho ABSOLUTO estacionava
 * ("está fora de /home/jean/..."), enquanto o que usasse caminho relativo
 * passava. Ou seja, funcionava por sorte, dependendo de como o modelo escreveu o
 * caminho — e no primeiro eval do paralelo uma fase entregou e a outra não, pelo
 * mesmo pedido.
 */
function pastaWorktree(home: string, numero: number): string {
  return join(home, 'worktrees', `fase-${numero}`)
}

/**
 * Valida um nome de branch antes de ele ir direto num `git checkout -B` —
 * entrada que, sem checagem, deixaria a arquiteta (ou o projeto, via
 * `convencaoBranch`) escrever qualquer coisa num comando de git. Devolve o
 * MOTIVO da recusa, ou `null` quando o nome está ok.
 *
 * A regra é deliberadamente estreita: minúsculas, dígitos e `/ . _ -`, sem
 * espaço (git aceita, mas quebra scripts que citam a branch sem aspas), sem
 * `..` (git recusa mesmo, mas a mensagem daqui é mais clara), sem começar ou
 * terminar em `/` (git também recusa) e um teto de tamanho generoso o
 * bastante para `feat/<slug-longo>` e curto o bastante para não ser um jeito
 * de esconder outra coisa dentro do nome.
 */
export function validarNomeDeBranch(branch: string): string | null {
  const b = branch.trim()
  if (!b) return 'nome vazio'
  if (b.length > 200) return `nome longo demais (${b.length} caracteres, limite 200)`
  if (b !== branch) return 'espaço no início ou no fim'
  if (/\s/.test(b)) return 'contém espaço — nome de branch não pode ter espaço'
  if (b.includes('..')) return 'contém ".." — proibido em nome de branch'
  if (b.startsWith('/') || b.endsWith('/')) return 'não pode começar nem terminar em "/"'
  if (!/^[a-z0-9/._-]+$/.test(b)) {
    return 'só letras minúsculas, dígitos, "/", ".", "_" e "-" são aceitos'
  }
  return null
}

/**
 * Cria a branch da atividade a partir da BASE do `ambiente` — Fase 6 do
 * G.8.8a (docs/G8.8-AMBIENTE-DKT.md), ajustada depois: o Jean recusou o
 * prefixo fixo `mikoshi/<slug>` num repositório de terceiros ("o nome da
 * branch precisa manter o padrão das outras, não tem porque mudar, colocar
 * Mikoshi") — a convenção de nome é do PROJETO, não desta ferramenta.
 *
 * Precedência do nome, nesta ordem:
 *
 *  1. `a.branchPedida` — o que a arquiteta escolheu em `iniciar_atividade`.
 *     Sempre que presente, é o que se usa, tenha o ambiente convenção
 *     declarada ou não.
 *  2. Sem `branchPedida` e o ambiente declara `convencaoBranch`: RECUSA.
 *     Melhor parar aqui do que criar uma branch fora do padrão num
 *     repositório que não é nosso — a ferramenta já devolveu a convenção na
 *     abertura da atividade (`iniciar_atividade`), então chegar aqui sem
 *     nome é a arquiteta tê-la ignorado.
 *  3. Sem `branchPedida` e sem `convencaoBranch`: `feat/<slug>`
 *     (`branchPadraoDaAtividade`). Era `mikoshi/<slug>` até 02/11, quando o
 *     Jean decidiu que nenhum nome de branch cita a plataforma.
 *
 * Chamada por `aprovar_plano` DEPOIS de o Jean ter aprovado, e ANTES de
 * `atividades.aprovarPlano()` mudar o estado: se o git falhar aqui (árvore
 * suja, sem rede, ambiente sumiu do `ambientes.json`), a atividade continua
 * em "aguardando-ok" e nada fica pela metade — em vez de "aprovada, mas sem a
 * branch que ela pediu".
 *
 * SEM `ambiente`: devolve sucesso vazio na hora — nada de `git` roda, e é o
 * que mantém o laboratório e os evals de antes desta fase se comportando
 * igual (deliberado, ver o comentário de `Atividade.ambiente`).
 */
/**
 * 06/11 (atividade teste do Laboratório, item 13): sem `ambiente`, nenhuma branch nascia, e o commit caiu na branch de uma
 * atividade de setembro em que o clone tinha ficado. Agora a atividade abre a branch dela a partir de onde o clone está (não há
 * base declarada para buscar), com o nome padrão (`feat/<slug>`, sem citar a plataforma). Ela fica LOCAL: sem ambiente não
 * há para onde publicar (`concluir_atividade` não faz push dela). Nunca trava o plano: árvore suja ou git que falha deixam o
 * trabalho na branch atual, como antes, e a resposta diz isso.
 */
function criarBranchSemAmbiente(opts: OpcoesArquiteta, atividades: AtividadeService, a: Atividade): { ok: true; mensagem: string } {
  if (a.branch) return { ok: true, mensagem: '' }
  const pasta = opts.projeto.pasta
  const dentro = git(pasta, ['rev-parse', '--is-inside-work-tree'])
  if (!dentro.ok || dentro.saida.trim() !== 'true') return { ok: true, mensagem: '' }
  const sujo = git(pasta, ['status', '--porcelain'])
  if (sujo.ok && sujo.saida) return { ok: true, mensagem: '\n\n(A branch da atividade não nasceu: a árvore do projeto tem mudança não commitada. O trabalho fica na branch atual; diga ao Jean qual é.)' }
  const pedida = a.branchPedida?.trim()
  const branch = pedida && !validarNomeDeBranch(pedida) ? pedida : branchPadraoDaAtividade(a.slug)
  const atual = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
  const origem = atual.ok ? atual.saida.trim() : 'HEAD'
  const checkout = trocarParaBranchNova(pasta, branch, 'HEAD')
  if (!checkout.ok) return { ok: true, mensagem: `\n\n(Não consegui criar a branch ${branch}: ${checkout.saida.slice(0, 300)}. O trabalho fica na branch ${origem}; diga isso ao Jean.)` }
  atividades.gravarBranch(branch)
  return { ok: true, mensagem: `\n\nBranch da atividade: \`${branch}\`, criada a partir de \`${origem}\` (onde o clone estava; o projeto não tem ambiente com base declarada). Ela fica local.${checkout.aviso ? ` ${checkout.aviso}` : ''}` }
}

export function criarBranchDaAtividade(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  a: Atividade
): { ok: true; mensagem: string } | { ok: false; mensagem: string } {
  // docs/PLANO-MULTI-REPO.md, fase 3: projeto com vários repositórios tem o
  // caminho dele (uma branch em cada repositório tocado). O resto desta
  // função é o projeto de uma pasta só, intocado.
  if (ehMultiRepo(opts.projeto)) return criarBranchesPorRepositorio(opts, atividades, a)
  // G.22 (2026-09-13): em projeto com `deploy: autonomo` (ficha de acessos),
  // atividade sem `ambiente` — sub-atividade, pedido que não partiu de
  // produção — ficava sem branch, `publicar_branch` recusava e o trabalho não
  // tinha caminho até a produção. Aqui ela herda o único ambiente do projeto;
  // com mais de um, recusa e pede para declarar (adivinhar a base errada é pior).
  let nomeAmbiente = a.ambiente
  let herdado = false
  if (!nomeAmbiente && opts.integracoes?.politica.deploy === 'autonomo') {
    let nomes: string[] = []
    try {
      nomes = Object.keys(lerAmbientes(opts.projeto.pasta))
    } catch {
      nomes = []
    }
    if (nomes.length === 1) {
      nomeAmbiente = nomes[0]
      herdado = true
      atividades.gravarAmbiente(nomeAmbiente)
    } else if (nomes.length > 1) {
      return {
        ok: false,
        mensagem: `este projeto publica em produção sozinho (deploy autônomo) e tem mais de um ambiente (${nomes.join(', ')}) — sem saber a base, a branch da atividade não nasce e o trabalho não chega à produção. Declare o ambiente em iniciar_atividade e chame aprovar_plano de novo.`
      }
    }
  }
  if (!nomeAmbiente) return criarBranchSemAmbiente(opts, atividades, a)

  let ambientes: ReturnType<typeof lerAmbientes>
  try {
    ambientes = lerAmbientes(opts.projeto.pasta)
  } catch (err) {
    return {
      ok: false,
      mensagem: `não consegui ler os ambientes deste projeto para criar a branch: ${String(err)}`
    }
  }
  const amb = ambientes[nomeAmbiente]
  if (!amb) {
    return {
      ok: false,
      mensagem: `o ambiente "${nomeAmbiente}" desta atividade não existe mais em ambientes.json — os configurados são: ${Object.keys(ambientes).join(', ') || '(nenhum)'}`
    }
  }

  let branch: string
  if (a.branchPedida) {
    const invalido = validarNomeDeBranch(a.branchPedida)
    if (invalido) {
      return { ok: false, mensagem: `a branch pedida "${a.branchPedida}" é inválida: ${invalido}` }
    }
    branch = a.branchPedida.trim()
  } else if (amb.convencaoBranch) {
    return {
      ok: false,
      mensagem: `o ambiente "${nomeAmbiente}" declara uma convenção de nome de branch neste projeto: "${amb.convencaoBranch}" — mas iniciar_atividade não recebeu "branch" nenhuma. Melhor parar aqui do que criar a branch fora do padrão: chame iniciar_atividade de novo (ou registre a branch por outro meio) com um nome seguindo essa convenção.`
    }
  } else {
    branch = branchPadraoDaAtividade(a.slug)
  }

  const fetch = git(opts.projeto.pasta, ['fetch', 'origin', amb.branchBase])
  if (!fetch.ok) {
    return {
      ok: false,
      mensagem: `não consegui "git fetch origin ${amb.branchBase}": ${fetch.saida}`
    }
  }

  // A árvore precisa estar limpa ANTES de trocar de branch — senão o
  // checkout arrastaria (ou perderia) mudança de outra coisa para dentro da
  // branch da atividade. A mensagem cita O QUE está sujo, não só que está.
  const sujo = git(opts.projeto.pasta, ['status', '--porcelain'])
  if (sujo.ok && sujo.saida) {
    return {
      ok: false,
      mensagem:
        `a árvore do projeto tem mudança não commitada — a branch da atividade nasce de origin/${amb.branchBase} limpa, e criar sobre árvore suja misturaria isso com o que está pendente:\n\n${sujo.saida}\n\nResolva (commit, stash ou descarte) e chame aprovar_plano de novo.`
    }
  }

  const checkout = trocarParaBranchNova(opts.projeto.pasta, branch, `origin/${amb.branchBase}`)
  if (!checkout.ok) {
    return {
      ok: false,
      mensagem: `não consegui criar a branch ${branch} a partir de origin/${amb.branchBase}: ${checkout.saida}`
    }
  }
  atividades.gravarBranch(branch)
  return {
    ok: true,
    mensagem: `\n\nBranch da atividade criada: \`${branch}\`, a partir de origin/${amb.branchBase} (ambiente: ${nomeAmbiente}${herdado ? ', herdado — o único do projeto, que publica em produção sozinho' : ''}).${checkout.aviso ? `\n\n${checkout.aviso}` : ''}`
  }
}

/**
 * A base de um repositório, num projeto com vários: a do `ambientes.json` dele
 * para o ambiente da atividade; sem ambiente (ou sem ele lá), a da ficha.
 */
export function baseDoRepositorio(a: Atividade, repo: RepositorioDoProjeto): string | undefined {
  if (a.ambiente) {
    try {
      const b = lerAmbientes(repo.pasta)[a.ambiente]?.branchBase
      if (b) return b
    } catch {
      /* sem ambientes.json: vale a base da ficha */
    }
  }
  return repo.branchBase
}

/**
 * De onde a branch da atividade NASCE num repositório (e contra o que o diff dela é medido): a ref do `partir_de`
 * quando houver, senão a base. O merge e a publicação do fim usam sempre `baseDoRepositorio` — só a origem muda.
 */
export function origemDaBranch(a: Atividade, repo: RepositorioDoProjeto): string | undefined {
  return a.partirDe?.[repo.nome] ?? baseDoRepositorio(a, repo)
}

/** `origin/feat/x` e `refs/heads/feat/x` valem como `feat/x`: o remoto é sempre o `origin`. */
function normalizarRefRemota(ref: string): string {
  return ref.trim().replace(/^refs\/heads\//, '').replace(/^origin\//, '')
}

/** Nome de ref aceitável para `git fetch`: sem opção (`-x`), sem `..`, sem `//`, sem espaço nem caractere de shell. */
function refRemotaValida(ref: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._/+-]{0,199}$/.test(ref) && !ref.includes('..') && !ref.includes('//') && !/[/.]$/.test(ref) && !ref.endsWith('.lock')
}

/**
 * Bloco 6 (2026-10-24): confere o `partir_de` de `iniciar_atividade`/`assumir_atividade` ANTES de qualquer efeito.
 * Cada chave é um repositório do projeto que pode commitar; cada valor, uma branch que existe no `origin` dele — buscada
 * agora (`git fetch origin +refs/heads/<ref>:refs/remotes/origin/<ref>`), porque a atividade seguinte à do caso real só
 * ia achar `origin/<ref>` se o clone já a tivesse visto. Ref que não existe recusa com mensagem clara, em vez de a
 * branch nascer da base e a atividade descobrir tarde que o arquivo certo não está lá.
 */
export function validarPartirDe(
  opts: OpcoesArquiteta,
  bruto: Record<string, string> | undefined
): { ok: true; mapa: Record<string, string> } | { ok: false; mensagem: string } {
  const entradas = Object.entries(bruto ?? {})
  if (!entradas.length) return { ok: true, mapa: {} }
  if (!ehMultiRepo(opts.projeto)) {
    return { ok: false, mensagem: 'partir_de é para projeto com vários repositórios. Este tem uma pasta só: ali a branch nasce da base do ambiente declarado (ou do clone, sem ambiente).' }
  }
  const nomes = (opts.projeto.repositorios ?? []).filter((r) => !r.somenteLeitura).map((r) => r.nome)
  const mapa: Record<string, string> = {}
  for (const [nome, brutoRef] of entradas) {
    const repo = repositorioPorNome(opts.projeto, nome)
    if (!repo) return { ok: false, mensagem: `partir_de: o repositório "${nome}" não existe neste projeto (os que podem commitar: ${nomes.join(', ')}).` }
    if (repo.somenteLeitura) return { ok: false, mensagem: `partir_de: ${nome} é só leitura — a atividade não cria branch nele.` }
    const ref = normalizarRefRemota(brutoRef)
    if (!refRemotaValida(ref)) return { ok: false, mensagem: `partir_de: "${brutoRef}" não é um nome de branch aceitável (letras, dígitos, "/", ".", "_", "-", "+"; sem "..", sem espaço).` }
    const busca = git(repo.pasta, ['fetch', '-q', 'origin', `+refs/heads/${ref}:refs/remotes/origin/${ref}`], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 60_000 })
    if (!busca.ok || !git(repo.pasta, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${ref}`]).ok) {
      const naoExiste = /couldn't find remote ref|não foi possível encontrar/i.test(busca.saida)
      return {
        ok: false,
        mensagem: naoExiste || busca.ok
          ? `partir_de: a branch "${ref}" não existe no remoto (origin) de ${nome}. Confira o nome (git ls-remote --heads origin) — a atividade não foi aberta.`
          : `partir_de: não consegui buscar "${ref}" no remoto de ${nome}: ${busca.saida.split('\n')[0] || 'sem resposta'}. A atividade não foi aberta.`
      }
    }
    mapa[nome] = ref
  }
  return { ok: true, mapa }
}

/** Os repositórios que as fases da atividade tocam e que podem commitar, na ordem da lista do projeto. */
function repositoriosTocados(opts: OpcoesArquiteta, a: Atividade): RepositorioDoProjeto[] {
  const nomes = new Set(a.fases.map((f) => f.repositorio).filter((n): n is string => !!n))
  return (opts.projeto.repositorios ?? []).filter((r) => nomes.has(r.nome) && !r.somenteLeitura)
}

/**
 * Fase 3 do plano multi-repo: a branch da atividade em cada repositório tocado
 * (ou só nos `apenas`, quando um repositório entra depois do ok, pela primeira
 * fase dele). Tudo ou nada: busca a base de todos, confere a árvore de todos e
 * só então troca de branch, um por um; se um checkout falhar, os que já
 * trocaram voltam para onde estavam e a branch recém-criada some.
 */
export function criarBranchesPorRepositorio(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  a: Atividade,
  apenas?: RepositorioDoProjeto[]
): { ok: true; mensagem: string } | { ok: false; mensagem: string } {
  const alvo = (apenas ?? repositoriosTocados(opts, a)).filter((r) => !r.somenteLeitura)
  if (!alvo.length) return { ok: true, mensagem: '' }

  let branch: string
  if (a.branchPedida) {
    const invalido = validarNomeDeBranch(a.branchPedida)
    if (invalido) return { ok: false, mensagem: `a branch pedida "${a.branchPedida}" é inválida: ${invalido}` }
    branch = a.branchPedida.trim()
  } else {
    const comConvencao = a.ambiente
      ? alvo.filter((r) => {
          try {
            return !!lerAmbientes(r.pasta)[a.ambiente!]?.convencaoBranch
          } catch {
            return false
          }
        })
      : []
    if (comConvencao.length) {
      return {
        ok: false,
        mensagem: `${comConvencao.map((r) => r.nome).join(', ')} declara(m) convenção de nome de branch no ambiente "${a.ambiente}", mas iniciar_atividade não recebeu "branch". Chame iniciar_atividade de novo com um nome que siga a convenção.`
      }
    }
    branch = branchPadraoDaAtividade(a.slug)
  }

  // 1. A origem de cada um (a base, ou a ref do `partir_de`), buscada do remoto. `base` aqui é a ORIGEM da branch;
  // o merge e a publicação do fim continuam usando `baseDoRepositorio`.
  const planos: { repo: RepositorioDoProjeto; base: string; porPartirDe: boolean }[] = []
  for (const repo of alvo) {
    const refPartirDe = a.partirDe?.[repo.nome]
    const base = origemDaBranch(a, repo)
    if (!base) return { ok: false, mensagem: `o repositório ${repo.nome} não tem branch base (nem no ambientes.json dele, nem na ficha) — a branch da atividade não tem de onde nascer` }
    // Com `partir_de` a ref pode ter sumido do remoto (o Jean mergeou e apagou a branch) desde que a atividade abriu:
    // busca com refspec explícito para o erro ser "não existe", não um checkout que falha com outra mensagem.
    const f = refPartirDe
      ? git(repo.pasta, ['fetch', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`])
      : git(repo.pasta, ['fetch', 'origin', base])
    if (!f.ok) return { ok: false, mensagem: `${repo.nome}: não consegui "git fetch origin ${base}"${refPartirDe ? ' (o partir_de desta atividade — a branch ainda existe no remoto?)' : ''}: ${f.saida}` }
    planos.push({ repo, base, porPartirDe: !!refPartirDe })
  }
  // 2. Árvore limpa em TODOS antes de trocar qualquer um.
  const sujos = planos
    .map(({ repo }) => ({ repo, s: git(repo.pasta, ['status', '--porcelain']) }))
    .filter(({ s }) => !s.ok || s.saida)
  if (sujos.length) {
    return {
      ok: false,
      mensagem:
        `a árvore de ${sujos.map(({ repo }) => repo.nome).join(', ')} tem mudança não commitada (ou o git não respondeu) — a branch da atividade nasce limpa da base, e criar sobre árvore suja misturaria isso com o que está pendente:\n\n` +
        sujos.map(({ repo, s }) => `${repo.nome}:\n${s.saida}`).join('\n\n') +
        '\n\nNenhum repositório trocou de branch. Resolva (commit, stash ou descarte) e chame aprovar_plano de novo.'
    }
  }
  // 3. Troca, com volta atrás se um falhar — inclusive o que falhou, se a
  // troca chegou a acontecer nele.
  const feitos: { repo: RepositorioDoProjeto; antes: string; existia: boolean }[] = []
  const avisos: string[] = []
  for (const { repo, base } of planos) {
    let antes = git(repo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
    // HEAD solto (o clone que `atualizarClonesDoProjeto` posicionou na ref do `partir_de`): a volta é pelo commit.
    if (antes.ok && antes.saida.trim() === 'HEAD') antes = git(repo.pasta, ['rev-parse', 'HEAD'])
    const existia = git(repo.pasta, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).ok
    const eu = { repo, antes: antes.ok ? antes.saida.trim() : base, existia }
    const co = trocarParaBranchNova(repo.pasta, branch, `origin/${base}`)
    if (!co.ok) {
      for (const f of [eu, ...feitos.reverse()]) {
        if (git(f.repo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD']).saida.trim() === branch) git(f.repo.pasta, ['checkout', f.antes])
        if (!f.existia) git(f.repo.pasta, ['branch', '-D', branch])
      }
      const voltaram = feitos.length ? ` ${feitos.map((f) => f.repo.nome).join(', ')} voltou(aram) para onde estava(m).` : ''
      return { ok: false, mensagem: `${repo.nome}: não consegui criar a branch ${branch} a partir de origin/${base}: ${co.saida}.${voltaram}` }
    }
    if (co.aviso) avisos.push(`${repo.nome}: ${co.aviso}`)
    feitos.push(eu)
  }
  atividades.gravarBranches(Object.fromEntries(planos.map(({ repo }) => [repo.nome, branch])))
  return {
    ok: true,
    mensagem: `\n\nBranch da atividade criada: \`${branch}\` em ${planos.map(({ repo, base, porPartirDe }) => `${repo.nome} (de origin/${base}${porPartirDe ? ', por partir_de — o merge continua indo para a base' : ''})`).join(', ')}.${avisos.length ? `\n\n${avisos.join('\n')}` : ''}`
  }
}

/**
 * Decisão do Jean (2026-10-24, bloco 6): trocar o nome da branch da atividade ANTES do ok do plano, sem cancelar. Para mudar
 * o nome, a Arquiteta cancelou a atividade e abriu outra; o Jean viu "cancelada" sem entender o que tinha acontecido.
 *
 * Quem chama é `definir_fases` ou `aprovar_plano` (parâmetro `branch`) — a ferramenta própria exigiria entrar em
 * `ponte-arquiteta.mjs` (a lista de ferramentas liberadas é fechada por nome). Antes do ok a branch ainda não existe nos
 * clones (`aprovar_plano` a cria DEPOIS do ok), então o caso comum é só trocar o nome pedido, que é o que `criarBranches…`
 * lê; se ela já existe localmente (um `aprovar_plano` que parou no meio), renomeia nos clones com `git branch -m`. Branch já
 * publicada no `origin` recusa: publicar é o ponto sem volta (o remoto ficaria com o nome velho).
 */
export function renomearBranchDaAtividade(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  nova: string
): { ok: true; mensagem: string } | { ok: false; mensagem: string } {
  const a = atividades.obterAtiva()
  if (!a) return { ok: false, mensagem: 'sem atividade ativa' }
  // G.29: `plano` (SPEC aprovada, plano ainda por escrever, atividade com PO) também é "antes do ok do plano".
  if (a.estado !== 'spec' && a.estado !== 'plano' && a.estado !== 'aguardando-ok') {
    return {
      ok: false,
      mensagem: `a atividade está em "${a.estado}": o nome da branch só muda antes do ok do plano (depois dele a branch existe nos clones e as fases commitam nela). Não cancele a atividade por causa disso — se o nome ficou errado, diga ao Jean e siga: ele renomeia ao abrir o PR.`
    }
  }
  const invalido = validarNomeDeBranch(nova)
  if (invalido) return { ok: false, mensagem: `branch "${nova}" inválida: ${invalido}` }
  const anterior = a.branchPedida ?? a.branch ?? branchPadraoDaAtividade(a.slug)
  if (nova === anterior) return { ok: true, mensagem: `a branch da atividade já é \`${nova}\`` }
  // As que já existem nos clones: nenhuma, no caso comum.
  const existentes = ehMultiRepo(opts.projeto)
    ? repositoriosComBranch(opts, a).map(({ repo, branch }) => ({ nome: repo.nome, pasta: repo.pasta, branch }))
    : a.branch
      ? [{ nome: 'projeto', pasta: opts.projeto.pasta, branch: a.branch }]
      : []
  for (const e of existentes) {
    if (git(e.pasta, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${e.branch}`]).ok) {
      return { ok: false, mensagem: `${e.nome}: a branch \`${e.branch}\` já foi publicada no remoto — não dá para renomear sem deixar o nome velho lá.` }
    }
    if (git(e.pasta, ['rev-parse', '--verify', '--quiet', `refs/heads/${nova}`]).ok) {
      return { ok: false, mensagem: `${e.nome}: já existe uma branch \`${nova}\` neste clone — escolha outro nome.` }
    }
  }
  const feitos: typeof existentes = []
  for (const e of existentes) {
    const m = git(e.pasta, ['branch', '-m', e.branch, nova])
    if (!m.ok) {
      for (const f of feitos) git(f.pasta, ['branch', '-m', nova, f.branch])
      return { ok: false, mensagem: `${e.nome}: não consegui renomear \`${e.branch}\` para \`${nova}\`: ${m.saida}.${feitos.length ? ` ${feitos.map((f) => f.nome).join(', ')} voltou(aram) ao nome de antes.` : ''}` }
    }
    feitos.push(e)
  }
  const r = atividades.renomearBranch(nova)
  if (!r.ok) {
    for (const f of feitos) git(f.pasta, ['branch', '-m', nova, f.branch])
    return { ok: false, mensagem: r.mensagem }
  }
  return {
    ok: true,
    mensagem: `branch da atividade renomeada: \`${anterior}\` → \`${nova}\`${feitos.length ? ` (também nos clones: ${feitos.map((f) => f.nome).join(', ')})` : ' (ainda não criada nos clones: nasce com o nome novo no ok do plano)'}.`
  }
}

/**
 * `git checkout -B <branch> <ref>`, conferido pelo RESULTADO e não só pelo
 * código de saída: um hook `post-checkout` do repositório pode sair com erro
 * DEPOIS de a troca ter acontecido (no REIN, em 2026-10-18, o CaptainHook do
 * Ctrle7Api rodava com o PHP do host, que não era o do projeto). Se a sessão
 * está na branch, no commit de `<ref>`, a branch nasceu — segue, com o aviso
 * do hook para a Arquiteta relatar; senão, é falha de verdade.
 */
function trocarParaBranchNova(pasta: string, branch: string, ref: string): { ok: true; aviso?: string } | { ok: false; saida: string } {
  const co = git(pasta, ['checkout', '-B', branch, ref])
  if (co.ok) return { ok: true }
  const head = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
  const agora = git(pasta, ['rev-parse', 'HEAD'])
  const alvo = git(pasta, ['rev-parse', ref])
  if (head.ok && head.saida.trim() === branch && agora.ok && alvo.ok && agora.saida === alvo.saida) {
    const resumo = co.saida.split('\n').filter((l) => l.trim() && !/^(Switched to|Reset branch|branch '.+' set up to track)/.test(l)).slice(0, 3).join(' ')
    return { ok: true, aviso: `a troca de branch aconteceu, mas um hook do repositório saiu com erro${resumo ? ` («${resumo.slice(0, 300)}»)` : ''} — relate ao Jean se ele se repetir no commit.` }
  }
  return { ok: false, saida: co.saida }
}

/**
 * A `branchBase` do ambiente desta atividade, para a fase que vai rodar
 * (G8.8.8b) — `undefined` quando a atividade não tem `ambiente` ou quando o
 * `ambientes.json` não existe mais/mudou; nesses casos a fase ainda roda,
 * só que `git push`/`git merge` ficam sem esta proteção A MAIS (master e
 * develop continuam protegidos incondicionalmente, sempre).
 */
export function branchBaseDaAtividade(opts: OpcoesArquiteta, a: Atividade): string | undefined {
  if (!a.ambiente) return undefined
  try {
    return lerAmbientes(opts.projeto.pasta)[a.ambiente]?.branchBase
  } catch {
    return undefined
  }
}

/**
 * Situação `arquiteta:consolidacao-pendencia` (item 18): a atividade com branch de ambiente não commitou nada? Conta os commits
 * entre a BASE do ambiente e a branch da atividade — zero é o sinal sem ambiguidade, porque a branch nasceu exatamente dali
 * (`criarBranchDaAtividade`, em `aprovar_plano`). Em projeto multi, em cada repositório com branch: zero em todos. `null` quando
 * não há branch de ambiente para medir; quem chama decide o que vale sem ela.
 *
 * 07/11 (primeira rodada no Linux): o `observar_projeto` só olhava o `git status` vazio, que também é o resultado normal de quem
 * JÁ commitou tudo — a seção saía logo depois de um commit de verdade. No Windows o `git status` dele nem rodava (sem `/bin/sh`),
 * por isso ninguém viu; na VPS acontecia. Agora os dois pontos (observar e concluir) medem por aqui.
 */
export function nadaCommitadoNaBranch(opts: OpcoesArquiteta, a: Atividade): boolean | null {
  if (ehMultiRepo(opts.projeto)) {
    const itens = repositoriosComBranch(opts, a)
    if (!itens.length) return null
    return itens.every(({ repo, branch }) => {
      const base = origemDaBranch(a, repo)
      const n = base ? git(repo.pasta, ['rev-list', '--count', `origin/${base}..${branch}`]) : null
      return !!n?.ok && n.saida.trim() === '0'
    })
  }
  const base = a.branch ? branchBaseDaAtividade(opts, a) : undefined
  if (!a.branch || !base) return null
  const aFrente = git(opts.projeto.pasta, ['rev-list', '--count', `origin/${base}..${a.branch}`])
  return aFrente.ok && aFrente.saida.trim() === '0'
}

/**
 * Os `comandosDeTeste` do ambiente da atividade ATIVA (G23 §2) — os extras
 * que `ehComandoDeTeste` aceita por igualdade exata, além dos corredores
 * comuns. `[]` sem atividade ativa, sem `ambiente` declarado, sem esse
 * ambiente existir mais em `ambientes.json`, ou se a leitura falhar — mesma
 * régua de `branchBaseDaAtividade`: falta de dado nunca vira exceção que
 * pare a ferramenta, só "sem extra".
 */
/**
 * Todos os repositórios em que as fases de código da atividade mexeram NÃO declaram comando de teste (o Ctrle, PHP legado sem suíte)?
 * Então "o review não rodou a suíte" não é falta: não existe suíte. Projeto de uma pasta só e atividade sem fase de código: `false`.
 */
function repositoriosDeCodigoSemSuite(opts: OpcoesArquiteta, atividades: AtividadeService, a: Atividade): boolean {
  if (!ehMultiRepo(opts.projeto)) return false
  const nomes = [...new Set(a.fases.filter((f) => f.repositorio && f.tipo !== 'ambiente' && !f.documentacao).map((f) => f.repositorio as string))]
  if (!nomes.length) return false
  return nomes.every((nome) => {
    const repo = repositorioPorNome(opts.projeto, nome)
    return !!repo && comandosDeTesteDaAtividade(opts, atividades, repo.pasta).length === 0
  })
}

function comandosDeTesteDaAtividade(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  /** A pasta cujo ambientes.json vale — o repositório da fase, num projeto com vários. */
  pasta: string = opts.projeto.pasta,
  /**
   * 2026-10-25: o campo irmão `comandosDeVerificacao` (typecheck, lint, contagem de exceções…) é lido do MESMO lugar e
   * com a mesma regra de ambiente — só muda qual lista sai.
   */
  campo: 'comandosDeTeste' | 'comandosDeVerificacao' = 'comandosDeTeste'
): readonly string[] {
  const a = atividades.obterAtiva()
  if (!a) return []
  try {
    // PENDENCIAS-V3 1.16 (AQ, P2b da REIN, 29/10): o ambiente da atividade (`homologacao`, da ficha do projeto) não declara
    // comandos no `ambientes.json` do repositório (que os põe sob `desenvolvimento`) — a lista voltava vazia a atividade
    // inteira. A regra pura está em `comandosDeclarados` (comandosDeTeste.ts): o ambiente só manda quando declara o campo;
    // sem isso vale a união (G.22: comando de teste é do repositório, não do ambiente).
    return comandosDeclarados(lerAmbientes(pasta), a.ambiente, campo)
  } catch {
    return []
  }
}

/** Uma leitura do servidor do ambiente: um comando de leitura (SSH) ou uma consulta SQL, como em `consultar_ambiente`. */
export type LeituraDoAmbiente = { tipo: 'comando' | 'sql'; texto: string }
export type MedidorDeAmbienteFn = (ambiente: string, tipo: 'comando' | 'sql', texto: string) => Promise<{ ok: boolean; saida: string; truncado?: boolean }>

/** O padrão: a ponte `ambiente.mjs` do `consultar_ambiente` — a MESMA guarda de só leitura, sem caminho paralelo. */
function medidorPadraoDeAmbiente(opts: OpcoesArquiteta): MedidorDeAmbienteFn {
  return async (ambiente, tipo, texto) => {
    // Import não-literal de propósito (ver `consultar_ambiente`).
    const mod = await import(CAMINHO_AMBIENTE_MJS)
    return tipo === 'sql' ? mod.sql(opts.projeto.pasta, ambiente, texto) : mod.comando(opts.projeto.pasta, ambiente, texto)
  }
}

/**
 * A consulta ao ambiente vira evidência citável na pasta da atividade, onde o revisor lê (1.1 da REIN: a Arquiteta
 * conferiu o banco, e o revisor marcou "não provado" porque a consulta não estava em lugar nenhum). Falha ao gravar não
 * invalida a consulta: ela continua valendo para quem a fez, só não fica citável.
 */
/**
 * PENDENCIAS-V3 1.6 (rodada 1 da REIN, 28/10): a instrução de uma fase que filtra por campo e valor de banco — `WHERE … = 3`,
 * "filtrar por versao = 3", "a coluna status igual a 1". Só com contexto de banco (`where`, "filtr…", coluna/campo/tabela): um
 * `timeout = 10` ou um `status 200` não casam.
 */
export const FILTRO_POR_BANCO = /\bwhere\b[^\n]{0,80}?\b\w+\s*(=|<>|!=)\s*'?\w+'?|\bfiltr\w*\s+[^\n]{0,40}?\b\w+\s*=\s*'?\w+'?|\b(coluna|campo|tabela)\s+`?\w+`?\s*(=|igual\s+a)\s*'?\w+'?/i

/**
 * As fases cuja instrução filtra por campo de banco numa atividade com ambiente que AINDA não mediu o banco (nenhum
 * `consultar_ambiente` registrado em `observacoes/consultas-ao-ambiente.md`): o texto da recusa, ou `null`. Rodada 1: o plano mandou
 * `versao = 3` e todas as pendências reais eram `versao = 1` — a medida antes do plano teria evitado uma atividade errada.
 */
export function fasesQueFiltramPorBancoSemMedida(
  fases: ReadonlyArray<{ nome: string; instrucao: string; tipo?: string; documentacao?: boolean }>,
  a: Pick<Atividade, 'ambiente' | 'pasta'> | null | undefined
): string | null {
  if (!a?.ambiente) return null
  if (existsSync(join(a.pasta, 'observacoes', 'consultas-ao-ambiente.md'))) return null
  const alvo = fases.map((f, i) => ({ f, i })).filter(({ f }) => f.tipo !== 'ambiente' && !f.documentacao && FILTRO_POR_BANCO.test(f.instrucao))
  if (!alvo.length) return null
  return alvo
    .map(({ f, i }) => {
      const trecho = (FILTRO_POR_BANCO.exec(f.instrucao)?.[0] ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
      return `- fase ${i + 1} ("${f.nome}"): a instrução filtra por campo e valor de banco ("${trecho}") e esta atividade ainda não mediu o banco — rode consultar_ambiente (tipo sql, ambiente "${a.ambiente}") para ver os valores que EXISTEM (rodada 1 da REIN: o plano mandou \`versao = 3\` e todas as pendências reais eram \`versao = 1\`), cite a medida na instrução e grave o plano de novo.`
    })
    .join('\n')
}

/**
 * Avaliação de 30/10 (C8): quantas chamadas de `consultar_ambiente` desta atividade CHEGARAM ao servidor (as recusadas ou com erro
 * ficam marcadas no `observacoes/consultas-ao-ambiente.md` e não contam). É a prova de que a massa de teste do plano foi conferida.
 */
export function consultasAoAmbienteQueChegaram(pastaDaAtividade: string): number {
  try {
    const arquivo = join(pastaDaAtividade, 'observacoes', 'consultas-ao-ambiente.md')
    if (!existsSync(arquivo)) return 0
    return readFileSync(arquivo, 'utf8')
      .split('\n')
      .filter((l) => /^## \d{4}-\d{2}-\d{2}T/.test(l) && !l.includes('(recusada ou com erro)')).length
  } catch {
    return 0
  }
}

/**
 * BD (1.29): as colunas de cada tabela da consulta que falhou por coluna desconhecida — pela MESMA `sql` da ponte (a guarda só
 * aceita SELECT com limite; `information_schema` é leitura). Tenta a forma MariaDB e, recusada, a do SQL Server. Até 3 tabelas;
 * o que não der para ler fica de fora, sem derrubar a resposta original.
 */
async function paragrafosDasColunasDaConsulta(
  mod: { sql: (p: string, a: string, q: string) => Promise<{ ok: boolean; saida: string }> },
  pastaDoProjeto: string,
  ambiente: string,
  consulta: string
): Promise<string> {
  let texto = ''
  for (const tabela of tabelasDaConsultaSql(consulta).slice(0, 3)) {
    try {
      let r = await mod.sql(pastaDoProjeto, ambiente, consultaDeColunas(tabela, 'mariadb'))
      if (!r.ok && /^recusado/i.test(r.saida)) r = await mod.sql(pastaDoProjeto, ambiente, consultaDeColunas(tabela, 'sqlsrv'))
      if (r.ok) texto += paragrafoDasColunas(tabela, r.saida)
    } catch {
      // Sem as colunas a resposta original continua valendo.
    }
  }
  return texto
}

function registrarConsultaAoAmbiente(opts: OpcoesArquiteta, a: Atividade | null | undefined, ambiente: string, tipo: string, consulta: string, ok: boolean, corpo: string): void {
  // Decisão do Jean (2026-10-26, bloco 4): uma linha por chamada no índice do PROJETO, mesmo sem atividade ativa
  // (`indiceDoAmbiente.ts`). Caso real: ela atribuiu a "alguém pela linha de comando" um erro que era de um comando dela.
  registrarNoIndiceDoAmbiente(opts.base, opts.projeto.apelido, { atividade: a?.slug ?? null, ambiente, tipo: tipo === 'sql' ? 'sql' : 'leitura', comando: consulta, ok })
  if (!a) return
  try {
    const pastaObs = join(a.pasta, 'observacoes')
    mkdirSync(pastaObs, { recursive: true })
    appendFileSync(
      join(pastaObs, 'consultas-ao-ambiente.md'),
      `\n## ${new Date().toISOString()} · ${ambiente} · ${tipo}${ok ? '' : ' (recusada ou com erro)'}\n\n\`\`\`\n${consulta}\n\`\`\`\n\n\`\`\`\n${corpo.slice(0, 3000)}${corpo.length > 3000 ? '\n…(cortado)' : ''}\n\`\`\`\n`,
      'utf8'
    )
  } catch {
    // Sem registro, a consulta continua valendo; só não fica citável.
  }
}

/** Teto do que uma chamada de ambiente devolve inline (AP). Acima disso a saída inteira vai para `provas/ambiente/` da atividade. */
const LIMITE_SAIDA_DE_AMBIENTE_INLINE = 8000
/**
 * AP (REIN, 29/10): a prova devolveu 67 KB; o SDK guardou a saída num arquivo de resultados que o techlead não leu ("truncou em
 * 2 KB"), e ele gastou 10 min, 3 cartões e uma fase para recuperá-la. Saída maior que o teto vai INTEIRA para
 * `<atividade>/provas/ambiente/<hora>-<comando>.txt` (o techlead lê com Read; é evidência citável no review) e a chamada devolve
 * cabeça, cauda e o caminho. Sem atividade ativa, ou sem conseguir gravar, devolve inteira como antes.
 */
function guardarSaidaGrandeDoAmbiente(a: Atividade | null | undefined, ambiente: string, comando: string, saida: string): string {
  if (saida.length <= LIMITE_SAIDA_DE_AMBIENTE_INLINE || !a) return saida
  try {
    const pasta = join(a.pasta, 'provas', 'ambiente')
    mkdirSync(pasta, { recursive: true })
    const hora = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const apelido = comando.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'saida'
    const caminho = join(pasta, `${hora}-${apelido}.txt`)
    writeFileSync(caminho, `# ${ambiente} · ${new Date().toISOString()}\n# ${comando}\n\n${saida}`, 'utf8')
    return `${saida.slice(0, 3000)}\n\n[… ${saida.length} caracteres ao todo. A saída INTEIRA está em ${caminho} — leia com Read; é evidência citável, na provas/ da atividade …]\n\n${saida.slice(-1500)}`
  } catch {
    return saida
  }
}

/**
 * Mensagem de "o ambiente X não existe" (vem da ponte `ambiente.mjs`, que só enxerga o `ambientes.json` da RAIZ): acrescenta
 * quais ambientes existem e de qual arquivo vêm. Caso 0.4c (21/10): ela concluiu "homologacao não existe" olhando só os
 * arquivos dos repositórios, e a ficha da raiz do projeto tinha. Outra mensagem passa como veio.
 */
function complementoDeAmbienteInexistente(opts: OpcoesArquiteta, mensagem: string): string {
  if (!/não existe em ambientes\.json/.test(mensagem)) return mensagem
  try {
    return `${mensagem}\n${textoDeAmbientesQueExistem(opts.projeto, { existsSync, readFileSync })}`
  } catch {
    return mensagem
  }
}

/** Uma chamada de ESCRITA (executar, enviar, publicar) no índice do projeto: o que ela mudou no servidor também é rastro dela. */
function registrarEscritaNoIndice(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  ambiente: string,
  tipo: TipoDeChamada,
  comando: string,
  ok: boolean,
  // B2 (avaliação de 30/10, Frente B): de quais repositórios saiu o que foi enviado/publicado e o que a impressão digital disse —
  // é o que `publicacaoNoAr.ts` lê para a QA não receber a bola com código velho no ar ou com envio "diferente".
  extra: { repositorios?: string[]; impressao?: 'igual' | 'diferente' | 'nao-conferida'; noAr?: string; digitais?: Record<string, string> } = {}
): void {
  // 14/11: a publicação que não diz de onde veio (o checkout da branch no clone do teste05: só comandos, sem build nem envio) fica com os
  // repositórios que a ficha diz que o ambiente serve. Sem isso a fase do Ctrle comparava com a publicação da homologação.
  const semOrigem = !extra.repositorios?.length && (tipo === 'publicação' || (tipo === 'escrita' && contaComoPublicacao({ tipo, comando })))
  const daFicha = semOrigem ? lerRepositoriosDoAmbiente(opts.projeto.pasta, ambiente) : []
  registrarNoIndiceDoAmbiente(opts.base, opts.projeto.apelido, { atividade: atividades.obterAtiva()?.slug ?? null, ambiente, tipo, comando, ok, ...extra, ...(daFicha.length ? { repositorios: daFicha } : {}) })
}

/** Os repositórios que a ficha diz que o ambiente serve (`publicacao.repositorios`); [] sem o campo ou sem ficha legível. */
function lerRepositoriosDoAmbiente(pastaDoProjeto: string, ambiente: string): string[] {
  try {
    return lerAmbientes(pastaDoProjeto)[ambiente]?.publicacao?.repositorios ?? []
  } catch {
    return []
  }
}

/** O porquê do botão "Liberar rodada": a resposta da web é "<rótulo> — <porquê>", e o texto do Jean vem emendado depois dele. */
export const PORQUE_DA_RODADA_EXTRA = 'A atividade volta à QA, que prova de novo pela interface.'

/**
 * 14/11: o que o Jean escreveu junto com "Liberar rodada". A web (`textoDaPergunta`) emenda o texto dele depois do porquê do botão, sem a
 * pontuação final; vazio quando ele só clicou.
 */
export function condicaoDaRodadaExtra(resposta: string): string {
  const t = resposta.trim()
  const base = `Liberar rodada — ${PORQUE_DA_RODADA_EXTRA}`.replace(/[.!?…]+$/, '')
  if (t.startsWith(base)) return t.slice(base.length).replace(/^[\s.!?…]+/, '').trim()
  return t.startsWith('Liberar rodada') ? t.slice('Liberar rodada'.length).replace(/^[\s—–:.-]+/, '').trim() : ''
}

/**
 * 14/11 (ponto 2 da avaliação da semana): o "Checklist do projeto" da skill de code review de um repositório (`skills/code-review-*` ou
 * `.agents/skills/code-review-*`), condensado na primeira frase de cada item — o que o review final vai cobrar, para o plano pedir antes.
 * Na semana de 09/11 ninguém leu o checklist no plano em nenhuma das 36 atividades, e o review gerou 56 fases.
 */
export function checklistDoReviewCondensado(pastaDoRepositorio: string, teto = 1600): string[] {
  const candidatos: string[] = []
  for (const base of ['skills', join('.agents', 'skills'), join('.claude', 'skills')]) {
    try {
      for (const d of readdirSync(join(pastaDoRepositorio, base))) if (/^code-review/.test(d)) candidatos.push(join(pastaDoRepositorio, base, d, 'SKILL.md'))
    } catch {
      // sem a pasta: segue para a próxima
    }
  }
  for (const caminho of candidatos) {
    let texto = ''
    try {
      texto = readFileSync(caminho, 'utf8')
    } catch {
      continue
    }
    const secao = /^##\s+Checklist do projeto\s*$([\s\S]*?)(?=^##\s)/m.exec(texto)?.[1] ?? ''
    const itens = [...secao.matchAll(/^\s*\d+\.\s+(.+)$/gm)].map((m) => {
      const frase = m[1]!.split(/\s+(?:—|→)\s+/)[0]!.replace(/\s+/g, ' ').trim()
      return frase.length > 150 ? `${frase.slice(0, 149)}…` : frase
    })
    if (!itens.length) continue
    const linhas: string[] = []
    let total = 0
    for (const [i, item] of itens.entries()) {
      const linha = `${i + 1}. ${item}`
      if (total + linha.length > teto) {
        linhas.push(`… (+${itens.length - i}; o checklist inteiro está em ${relative(pastaDoRepositorio, caminho).replace(/\\/g, '/')})`)
        break
      }
      linhas.push(linha)
      total += linha.length + 1
    }
    return linhas
  }
  return []
}

/**
 * G6b (15/11): roda `procurar_consumidores` pela plataforma, com o termo que a PO deixou no contrato pendente, e registra a procura na atividade.
 * Devolve o texto do resultado, ou '' quando não há o que procurar (projeto de uma pasta, termo ausente ou recusado pelo `validarTermos`).
 */
export async function procurarConsumidoresPelaPlataforma(opts: Pick<OpcoesArquiteta, 'projeto' | 'emitir'>, atividades: Pick<AtividadeService, 'registrarProcuraDeConsumidores'>, termo: string | undefined): Promise<string> {
  if (!ehMultiRepo(opts.projeto) || !termo) return ''
  const validos = validarTermos([termo.trim()])
  if (!validos.ok) return ''
  const resultados = await procurarConsumidores(
    (opts.projeto.repositorios ?? []).map((r) => ({ nome: r.nome, pasta: r.pasta, somenteLeitura: r.somenteLeitura, protegidos: r.protegidos })),
    validos.termos
  )
  atividades.registrarProcuraDeConsumidores(validos.termos)
  return textoDaProcura(resultados, validos.termos)
}

/**
 * G4 (15/11, avaliação de 14/11): o comando do kit de leitura da api/v1 montado com a base e a raiz da ficha (`kitDeProva`). O `ler_legado`
 * e a fase de ambiente usam a MESMA função: na atividade 1 o techlead gastou observações para descobrir esses dois valores. A pasta no
 * servidor leva o md5 do script (kit novo vai a pasta nova: o envio nunca sobrescreve). Os valores vêm só da ficha, nunca de arquivo versionado.
 */
export function comandoDoKitDeLeitura(ficha: { kitDeProva?: { base?: string; raiz?: string } }, pastaDeProva: string, scriptDoKit: string | Buffer, rotas: readonly string[]): { destino: string; comando: string } {
  const versao = createHash('md5').update(scriptDoKit).digest('hex').slice(0, 8)
  const destino = `${pastaDeProva}/kit-leitura-${versao}`
  return { destino, comando: `php ${destino}/ler-api.php --base=${ficha.kitDeProva?.base ?? ''} --raiz=${ficha.kitDeProva?.raiz ?? ''} ${rotas.map((r) => `--rota=${r.trim()}`).join(' ')}` }
}

/**
 * G4: o bloco que a resposta do `executar_fase` de uma fase de AMBIENTE traz quando a ficha tem kit de prova: o comando de leitura já montado
 * (base e raiz da ficha), por ambiente de teste com kit. '' sem kit, sem pasta de prova ou sem o ler-api.php. Nunca derruba quem chama.
 */
export async function blocoDoKitNaFaseDeAmbiente(pastaDoProjeto: string, pastaDaAtividade: string, caminhoDoAmbienteMjs: string): Promise<string> {
  try {
    const fichas = lerAmbientes(pastaDoProjeto)
    const comKit = Object.entries(fichas).filter(([nome, f]) => !/prod/i.test(nome) && f.kitDeProva?.base && f.kitDeProva?.raiz)
    if (!comKit.length) return ''
    const mod = (await import(caminhoDoAmbienteMjs)) as { pastaDeProvaDoAmbiente?: (p: string, a: string) => string | null }
    const kits = copiarKitsDeProva(pastaDoProjeto, pastaDaAtividade)
    const linhas: string[] = []
    for (const [nome, ficha] of comKit) {
      const pastaProva = mod.pastaDeProvaDoAmbiente?.(pastaDoProjeto, nome) ?? null
      const kit = kits.find((k) => k.ambiente === nome)
      const script = kit ? join(pastaDaAtividade, kit.pasta, 'ler-api.php') : ''
      if (!pastaProva || !kit || !existsSync(script)) continue
      const { destino, comando } = comandoDoKitDeLeitura(ficha, pastaProva, readFileSync(script), ['<rota>'])
      linhas.push(`- "${nome}": \`${comando}\` — troque \`<rota>\` pela da api/v1 (\`--rota=\` repete até 5 vezes). O \`ler_legado\` envia o kit e roda isto numa chamada só, sem cartão; à mão, o kit é \`${kit.pasta}\` (enviar_ao_ambiente para \`${destino}\`, sem cartão) e o comando roda por executar_no_ambiente, também sem cartão.`)
    }
    return linhas.length ? `\n\n**Kit de prova pronto (a base e a raiz já vêm da ficha: não gaste observação para achá-las):**\n${linhas.join('\n')}` : ''
  } catch {
    return ''
  }
}

/**
 * Envia o kit de leitura para a pasta da versão SEM depender do idioma do servidor (avaliação de 14/11, atividade de 15/11: a 2ª e a 3ª
 * leitura da PO falharam porque o `mkdir` do envio responde "File exists" em inglês e o código só reconhecia "já existe"). A pasta leva o
 * md5 do script, então pasta existente = o mesmo kit enviado antes. Primeiro um `ls -d` de leitura (mesmo ambiente, mesmo caminho do envio)
 * confere se ela existe; se a leitura não responde, o envio roda e a saída do `mkdir` ainda é aceita em português ou em inglês.
 */
export async function enviarKitDeLeitura(
  mod: {
    enviarParaAmbiente: (p: string, a: string, o: string, d: string, extras?: string[]) => Promise<{ ok: boolean; saida: string }>
    comando?: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string }>
  },
  pastaDoProjeto: string,
  ambiente: string,
  origemLocal: string,
  destino: string,
  origensExtras: string[]
): Promise<{ ok: boolean; saida: string; jaExistia?: boolean }> {
  if (mod.comando) {
    try {
      const semBarra = destino.replace(/'/g, '').replace(/\/+$/, '')
      const existe = await mod.comando(pastaDoProjeto, ambiente, `ls -d '${semBarra}'`)
      // `ls -d` imprime o próprio caminho quando ele existe: a igualdade distingue de um eco qualquer.
      if (existe.ok && existe.saida.trim().replace(/\/+$/, '') === semBarra) return { ok: true, saida: 'o kit desta versão já estava no servidor', jaExistia: true }
    } catch {
      // a leitura não respondeu: o envio decide
    }
  }
  const enviado = await mod.enviarParaAmbiente(pastaDoProjeto, ambiente, origemLocal, destino, origensExtras)
  if (!enviado.ok && /j[áa] existe|file exists/i.test(enviado.saida)) return { ok: true, saida: enviado.saida, jaExistia: true }
  return enviado
}

/**
 * G5 (15/11, avaliação de 14/11, 5.5): o comando de prova que roda SEM cartão (o kit) deixava a saída só no evento. Grava em
 * `provas/ambiente-<data>-<n>.txt` da atividade, com o comando e a saída, para a evidência da fase e a QA citarem. A `comandoEscrita` da
 * ponte NÃO mascara a saída (só o `sql` mascara), então a máscara de segredos passa aqui antes de gravar. Devolve o caminho relativo, ou null.
 */
export function gravarSaidaDaProvaSemCartao(pastaDaAtividade: string, ambiente: string, comando: string, saida: string, quando: Date = new Date()): string | null {
  try {
    const pasta = join(pastaDaAtividade, 'provas')
    mkdirSync(pasta, { recursive: true })
    const data = dataBrasilia(quando)
    let n = 1
    while (existsSync(join(pasta, `ambiente-${data}-${n}.txt`))) n++
    const nome = `ambiente-${data}-${n}.txt`
    writeFileSync(join(pasta, nome), `# ${ambiente} · ${horaBrasilia(quando)} (Brasília) · prova sem cartão\n# ${mascararSegredosNaSaida(comando)}\n\n${mascararSegredosNaSaida(saida)}\n`, 'utf8')
    return `provas/${nome}`
  } catch {
    return null
  }
}

/** 14/11 (ponto 2): o kit de prova de cada ambiente da ficha (`kitDeProva`), com os arquivos e o LEIA.md. Produção fica de fora. */
export function kitsDeProvaDoProjeto(pastaDoProjeto: string): Array<{ ambiente: string; origem: string; descricao?: string; arquivos: string[]; leia: string }> {
  let ambientes: ReturnType<typeof lerAmbientes>
  try {
    ambientes = lerAmbientes(pastaDoProjeto)
  } catch {
    return []
  }
  const out: Array<{ ambiente: string; origem: string; descricao?: string; arquivos: string[]; leia: string }> = []
  for (const [nome, amb] of Object.entries(ambientes)) {
    if (!amb.kitDeProva || /prod/i.test(nome)) continue
    const origem = join(pastaIA(pastaDoProjeto), 'environment', amb.kitDeProva.pasta)
    let arquivos: string[] = []
    try {
      arquivos = readdirSync(origem).filter((n) => statSync(join(origem, n)).isFile()).sort().slice(0, 20)
    } catch {
      continue
    }
    let leia = ''
    try {
      if (arquivos.includes('LEIA.md')) leia = readFileSync(join(origem, 'LEIA.md'), 'utf8').trim()
    } catch {
      leia = ''
    }
    out.push({ ambiente: nome, origem, ...(amb.kitDeProva.descricao ? { descricao: amb.kitDeProva.descricao } : {}), arquivos, leia })
  }
  return out
}

/**
 * 14/11 (ponto 2): copia o kit de prova para `provas/kit-<ambiente>/` da atividade — a pasta de provas é de onde o envio já sai sem contar
 * como publicação (`contaComoPublicacao`). Arquivo que já está lá fica (a atividade pode ter ajustado o corpo). Devolve o que está disponível.
 */
export function copiarKitsDeProva(pastaDoProjeto: string, pastaDaAtividade: string): Array<{ ambiente: string; pasta: string; arquivos: string[]; leia: string; descricao?: string }> {
  return kitsDeProvaDoProjeto(pastaDoProjeto).map((k) => {
    const destino = join(pastaDaAtividade, 'provas', `kit-${k.ambiente}`)
    try {
      mkdirSync(destino, { recursive: true })
      for (const n of k.arquivos) if (!existsSync(join(destino, n)) && statSync(join(k.origem, n)).size <= 200_000) copyFileSync(join(k.origem, n), join(destino, n))
    } catch {
      // sem a cópia, o estado ainda aponta a origem; a atividade segue
    }
    return { ambiente: k.ambiente, pasta: `provas/kit-${k.ambiente}`, arquivos: k.arquivos, leia: k.leia, ...(k.descricao ? { descricao: k.descricao } : {}) }
  })
}

/** 14/11 (ponto 6): o arquivo da pasta da atividade com os parâmetros do legado lidos quando ela nasceu (a abertura da PO e do plano o lê). */
export const ARQUIVO_LEGADO_NA_ABERTURA = 'legado-na-abertura.md'

/**
 * 14/11 (ponto 6 da avaliação da semana, docs/AVALIACAO-PONTO-6-LEGADO.md): roda as `leiturasDoLegado` da ficha (SQL de leitura, pela mesma
 * guarda e com a saída mascarada) e grava o resultado na pasta da atividade, uma vez. Na semana de 09/11, 4 fatos de parâmetro (obrigatórios,
 * `CADASTROCNPJ`, `INFADIC_CADCLIENTEFIS`, `ipcaptcha`) chegaram na fase: 9 fases e 12 triagens. Falha de rede não grava (a próxima tenta de
 * novo); nunca derruba quem chamou. `''` sem leitura declarada.
 */
async function prepararLegadoDaAtividade(opts: OpcoesArquiteta, pastaDaAtividade: string): Promise<string> {
  const arquivo = join(pastaDaAtividade, ARQUIVO_LEGADO_NA_ABERTURA)
  try {
    if (existsSync(arquivo)) return readFileSync(arquivo, 'utf8')
    const fichas = lerAmbientes(opts.projeto.pasta)
    const comLeituras = Object.entries(fichas).filter(([nome, f]) => !/prod/i.test(nome) && (f.leiturasDoLegado?.length ?? 0) > 0)
    if (!comLeituras.length) return ''
    const mod = (await import(CAMINHO_AMBIENTE_MJS)) as { sql?: (p: string, a: string, q: string) => Promise<{ ok: boolean; saida: string }> }
    if (!mod.sql) return ''
    const partes: string[] = []
    let algumaLeu = false
    for (const [amb, f] of comLeituras) {
      for (const l of f.leiturasDoLegado ?? []) {
        const r = await mod.sql(opts.projeto.pasta, amb, l.sql)
        if (r.ok) algumaLeu = true
        partes.push(`- **${l.rotulo}** (${amb}):${r.ok ? `\n\`\`\`\n${r.saida.trim().slice(0, 1500)}\n\`\`\`` : ` não consegui ler — ${r.saida.trim().slice(0, 200)}`}`)
      }
    }
    const texto =
      // Hora de Brasília: o bloco vai ao chat e ao cartão, que o Jean lê (horaLocal é a do processo, UTC na VPS).
      `### O legado hoje: parâmetros que mudam regra (lidos às ${new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date())}, no ambiente de teste)\n\n` +
      'O valor é o do ambiente de TESTE; cada cliente pode ter outro — a SPEC cobre os dois quando o parâmetro muda o comportamento. Para ver o que a api/v1 devolve: ler_legado.\n\n' +
      partes.join('\n')
    if (algumaLeu) writeFileSync(arquivo, `${texto}\n`, 'utf8')
    return texto
  } catch {
    return ''
  }
}

/** 14/11 (ponto 2): o último plano de publicação que rodou inteiro, por ambiente — o que `republicar_no_ambiente` refaz. */
type PlanoAprovado = { passos: unknown[]; conferir: unknown[]; porque: string; em: string }
const arquivoDoPlanoAprovado = (pastaDaAtividade: string, ambiente: string): string => join(pastaDaAtividade, 'observacoes', `plano-aprovado-${ambiente.replace(/[^\w.-]/g, '_')}.json`)

export function guardarPlanoAprovado(pastaDaAtividade: string, ambiente: string, plano: PlanoAprovado): void {
  try {
    mkdirSync(join(pastaDaAtividade, 'observacoes'), { recursive: true })
    writeFileSync(arquivoDoPlanoAprovado(pastaDaAtividade, ambiente), JSON.stringify(plano, null, 2) + '\n', 'utf8')
  } catch {
    // sem o arquivo, a republicação pede o plano de novo: nada se perde
  }
}

export function lerPlanoAprovado(pastaDaAtividade: string, ambiente: string): PlanoAprovado | null {
  try {
    const p = JSON.parse(readFileSync(arquivoDoPlanoAprovado(pastaDaAtividade, ambiente), 'utf8')) as Partial<PlanoAprovado>
    return Array.isArray(p.passos) && p.passos.length && typeof p.em === 'string' ? { passos: p.passos, conferir: Array.isArray(p.conferir) ? p.conferir : [], porque: String(p.porque ?? ''), em: p.em } : null
  } catch {
    return null
  }
}

/** 14/11: repositório → os ambientes de teste que a ficha diz servi-lo. Produção fica de fora (atividade não publica lá). */
export function ambientesDosRepositoriosDaFicha(pastaDoProjeto: string): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  try {
    for (const [nome, amb] of Object.entries(lerAmbientes(pastaDoProjeto))) {
      if (/prod/i.test(nome)) continue
      for (const r of amb.publicacao?.repositorios ?? []) (out[r] ??= []).push(nome)
    }
  } catch {
    return {}
  }
  return out
}
/** A primeira linha da conferência `git log -1` que rodou bem: o commit que a publicação deixou no clone do ambiente. */
export function commitNoArDasConferencias(conferencias: ReadonlyArray<{ rotulo?: string; estado?: string; saida?: string }>): string | undefined {
  // 07/11 (REIN, 6.3): o site publica por troca de pastas e grava o sha num arquivo (`cat …/6.6.0.commit`, `dist/COMMIT.txt`); só o
  // `git log -1` contava, e o cartão do merge disse "commit não conferido" com o a6d75fe55 lido na conferência.
  const c = conferencias.find(
    (x) => x.estado === 'rodou' && (/git\s+(?:log\s+-1|rev-parse)\b/.test(x.rotulo ?? '') || /\bcat\s+\S*(?:\.commit|COMMIT\.txt)\b/i.test(x.rotulo ?? ''))
  )
  const linha = (c?.saida ?? '').split('\n').map((l) => l.trim()).find((l) => /^[0-9a-f]{7,40}\b/.test(l))
  return linha ? linha.slice(0, 120) : undefined
}
/** B2 (avaliação de 30/10): o que a saída do envio (BR, ponte/ambiente.mjs) disse da impressão digital. */
function impressaoDaSaida(saida: string): 'igual' | 'diferente' | 'nao-conferida' | undefined {
  if (/impressão digital DIFERENTE/.test(saida)) return 'diferente'
  if (/igual nos dois lados/.test(saida)) return 'igual'
  if (/impressão digital: não conferida/.test(saida)) return 'nao-conferida'
  return undefined
}
/** B2: de quais repositórios do projeto as origens vêm (a pasta do repositório é prefixo da origem). */
export function repositoriosDaOrigem(projeto: ProjetoDaArquiteta, origens: readonly string[]): string[] {
  const pastas = repositoriosParaOPlano(projeto)
  // 12/11 (7.6b da REIN): a origem vem relativa à pasta do PROJETO ("Ctrle7Api/app"); resolvida contra o cwd da ponte, ela não
  // casava com repositório nenhum, o índice gravava só o Web e o preview do cartão de merge subia à toa (351 s).
  // 14/11: o prefixo agora termina na barra — "Ctrle7Api/app" começa com "Ctrle", e toda publicação da homologação gravava também o Ctrle.
  // A entrega do Ctrle (que vai ao teste05) passou a ser comparada com a homologação e foi recusada (13/11, triagem da 7.5).
  const dentro = (alvo: string, raiz: string): boolean => alvo === raiz || alvo.startsWith(raiz.endsWith(sep) ? raiz : `${raiz}${sep}`)
  return [...new Set(origens.flatMap((o) => Object.entries(pastas).filter(([, pasta]) => dentro(resolve(projeto.pasta, o).toLowerCase(), resolve(pasta).toLowerCase())).map(([nome]) => nome)))]
}

/**
 * O objetivo que o cartão da SPEC mostra ao Jean: o da seção "Objetivo" do `SPEC.md` (a última), com o do estado da
 * atividade só como reserva (SPEC sem a seção, ou ilegível). Decisão do Jean (2026-10-26, bloco 5): depois de uma
 * devolução a SPEC revisada pode ter um objetivo novo, e o cartão lia `a.objetivo` — ele aprovaria o velho.
 */
export function objetivoParaOCartao(a: Atividade): string {
  try {
    const doDisco = extrairObjetivoDaSpec(readFileSync(join(a.pasta, ARQUIVO_SPEC), 'utf8'))
    if (doDisco) return doDisco
  } catch {
    // SPEC.md ausente ou ilegível: vale o do estado
  }
  return a.objetivo.trim()
}

/** Teto de leituras do servidor por review final: cada uma sobe VPN e SSH, e o que o critério pede cabe em poucas. */
const MAX_LEITURAS_DO_AMBIENTE_NO_REVIEW = 8
/** Quanto de cada saída entra no pedido do revisor (o resto fica em `observacoes/consultas-ao-ambiente.md`, cortado em 3000). */
const MAX_SAIDA_NO_PEDIDO = 3000

/**
 * Decisão do Jean (2026-10-25), item 7 da reavaliação: na publicação de 24/10 seis critérios ficaram "relatado, não
 * medido", porque o revisor (sessão só de leitura numa pasta local) não alcança o servidor de homologação. Em vez de dar
 * SSH/VPN ao processo do revisor, a Arquiteta roda ANTES, pela mesma ponte e a mesma guarda do `consultar_ambiente`
 * (só leitura; escrita é recusada), as leituras que os critérios pedem, e a saída entra no pedido como evidência MEDIDA,
 * com a hora. O revisor julga em cima dela; o que ela não cobre vai em "não consegui verificar".
 *
 * Nunca lança: leitura recusada ou com erro entra no texto como tal (vira "sem evidência" para o critério), nunca
 * impede o review de rodar.
 */
async function evidenciaMedidaDoAmbiente(opts: OpcoesArquiteta, a: Atividade, leituras: readonly LeituraDoAmbiente[]): Promise<string> {
  if (!a.ambiente || !leituras.length) return ''
  const medir = opts.medidorDeAmbiente ?? medidorPadraoDeAmbiente(opts)
  const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date())
  const blocos: string[] = []
  for (const [i, l] of leituras.slice(0, MAX_LEITURAS_DO_AMBIENTE_NO_REVIEW).entries()) {
    let ok = false
    let corpo: string
    try {
      const r = await medir(a.ambiente, l.tipo, l.texto)
      ok = r.ok
      corpo = `${r.saida}${r.truncado ? '\n(saída truncada — mais de 200 KB, ficaram as últimas linhas)' : ''}`
    } catch (err) {
      corpo = `não consegui chamar a ponte de ambientes: ${String(err)}`
    }
    registrarConsultaAoAmbiente(opts, a, a.ambiente, l.tipo, l.texto, ok, corpo)
    blocos.push(
      `${i + 1}. ${l.tipo === 'sql' ? 'SQL' : 'comando'} \`${l.texto.replace(/\s+/g, ' ')}\` — ${ok ? 'rodou' : 'RECUSADA ou com erro (não é evidência do critério)'}:\n\`\`\`\n${corpo.slice(0, MAX_SAIDA_NO_PEDIDO)}${corpo.length > MAX_SAIDA_NO_PEDIDO ? '\n…(cortado)' : ''}\n\`\`\``
    )
  }
  const cortadas = leituras.length > MAX_LEITURAS_DO_AMBIENTE_NO_REVIEW ? ` (só as ${MAX_LEITURAS_DO_AMBIENTE_NO_REVIEW} primeiras foram lidas)` : ''
  return (
    `**Evidência do servidor, medida pela Arquiteta às ${hora} no ambiente \`${a.ambiente}\` (só leitura)${cortadas}** — isto foi LIDO no servidor agora, não é relato do executor: julgue os critérios que dependem do servidor por estas saídas, e cite o número da leitura. Você não alcança o servidor; o que os critérios pedem e estas leituras não cobrem vai em "não consegui verificar".\n\n` +
    blocos.join('\n\n')
  )
}

// ------------------------------------------------------------------------------------ publicação com um ok só

/**
 * Decisão do Jean (2026-10-26), item 5 da reavaliação: a publicação do site de 24/10 teve OITO cartões, um por comando de
 * escrita. `publicar_no_ambiente` leva a publicação inteira num cartão só. Estes são os formatos que a ferramenta recebe
 * da Arquiteta e os que a ponte (`ponte/ambiente.mjs`, `avaliarPlano`/`executarPlano`) devolve — a guarda, o SSH e a VPN
 * continuam sendo dela, sem caminho paralelo.
 */
/** FLUXO-V3 F2 (30/10): o passo `build` roda nesta VPS, na pasta do repositório, com o comando exato da receita da ficha — antes era uma fase do dev. */
type PassoDoPlano = { tipo: 'comando' | 'enviar' | 'build'; comando?: string; origem?: string; destino?: string; repositorio?: string }
type ConferenciaDoPlano = { comando?: string; url?: string; esperado_texto?: string; esperado_status?: number; esperado_vazio?: boolean }
type ItemAvaliadoDoPlano = { n: number; tipo: string; rotulo: string; comando?: string; origem?: string; destino?: string; repositorio?: string; pasta?: string; url?: string; esperadoTexto?: string; esperadoStatus?: number; esperadoVazio?: boolean; previa?: { origem?: string; arquivos?: number; bytes?: number } }
type ResultadoDoItem = { n: number; tipo: string; rotulo: string; estado: 'rodou' | 'falhou' | 'nao-rodou'; ok: boolean; saida: string; truncado?: boolean; duracaoMs: number }
/** O que a Arquiteta passa à ponte e ela não sabe sozinha: os repositórios do projeto (nome → pasta nesta VPS), para o passo `build`. */
type OpcoesDoPlano = { repositorios: Record<string, string>; reloadDepoisDosPassos?: boolean; backupsProtegidos?: string[] }
type ModuloDoPlano = {
  avaliarPlano: (p: string, a: string, passos: unknown[], conferencias: unknown[], origensExtras?: string[], opcoes?: OpcoesDoPlano) => { ok: boolean; problemas: string[]; itens: ItemAvaliadoDoPlano[]; conferencias: ItemAvaliadoDoPlano[]; pasta?: string; reloadAposPublicar?: string; escritaExtra?: string[]; publicaNoOkDoPlano?: boolean; reloadAutomatico?: { servico: string; comando: string } }
  /** Opcional: a ponte antiga não tem. A impressão digital de uma pasta desta VPS (04/11, item 13). */
  impressaoDigitalLocal?: (pasta: string) => string | null
  executarPlano: (p: string, a: string, passos: unknown[], conferencias: unknown[], origensExtras?: string[], opcoes?: OpcoesDoPlano) => Promise<{ ok: boolean; recusado?: boolean; vpn?: string; saida: string; passos: ResultadoDoItem[]; conferencias: ResultadoDoItem[]; duracaoMs: number; reload?: { ok: boolean; comando: string; saida: string }; limpeza?: { ok: boolean; apagados: string[]; saida: string } }>
  /** Opcional: a ponte antiga não tem. O GET rápido nos endereços de conferência, antes do cartão (26/10). */
  verificarEnderecosAntes?: (conferencias: unknown[]) => Promise<string[]>
}
// 04/11 (item 9): era 2, e o teto de escritas soltas mandava para o plano: a prova de um comando só ganhou `php artisan --version` de enfeite.
const MINIMO_DE_PASSOS_DA_PUBLICACAO = 1
// 10/11 (REIN, card do Cliente): Api + Web numa publicação só deu 16 passos; o `route:cache` ficou fora e virou cartão avulso (38 min
// esperando o Jean). Era 15.
const MAXIMO_DE_PASSOS_DA_PUBLICACAO = 25
const MAXIMO_DE_CONFERENCIAS_DA_PUBLICACAO = 5
/** De cada saída, o FIM (é onde está o erro) — o resto fica no arquivo da prova, cortado em 3000. */
const MAX_SAIDA_DO_PASSO_NA_RESPOSTA = 700

/** A Arquiteta manda snake_case; a ponte fala camelCase. */
function conferenciasParaAPonte(conferir: ConferenciaDoPlano[]): unknown[] {
  return conferir.map((c) => ({ comando: c.comando, url: c.url, esperadoTexto: c.esperado_texto, esperadoStatus: c.esperado_status, esperadoVazio: c.esperado_vazio }))
}

/** O que a avaliação SEM execução da guarda da ponte (`avaliarPlano`, em `ambiente.mjs`) precisa do módulo. */
type ModuloDeAvaliacaoDoPlano = { avaliarPlano: (pasta: string, ambiente: string, passos: unknown[], conferencias: unknown[], origensExtras: string[], opcoes: { repositorios: Record<string, string> }) => { ok: boolean; problemas: string[] } }

export type AvaliacaoDaGuarda = { ok: true } | { ok: false; motivo: string; correcao: string; porPasso: Record<number, string>; porConferencia: Record<number, string> }

/**
 * 16/11 (rodada 10, item 10): o plano da publicação depois do merge passa pela MESMA guarda que a publicação de verdade (`avaliarPlano` da ponte de
 * ambientes), só que SEM executar nada, para o cartão do merge e o merge de ensaio dizerem antes do ok o que a guarda diria depois do merge. Na
 * primeira publicação real o plano inteiro foi recusado por uma conferência `test -f … && echo …` (a guarda só aceita comando de leitura, como `ls`), e
 * isso só apareceu depois do merge. `ok: true` também quando não há plano a avaliar (outra recusa o diz) ou a ponte de ambientes não carrega.
 */
export async function avaliarPlanoDaPublicacaoPosMerge(
  opts: OpcoesArquiteta,
  p: PublicacaoDaHomologacao,
  ficha: Parameters<typeof planoDePublicarDepoisDoMerge>[1],
  modulo?: ModuloDeAvaliacaoDoPlano
): Promise<AvaliacaoDaGuarda> {
  const montado = planoDePublicarDepoisDoMerge(p, ficha)
  if (!montado.ok) return { ok: true }
  let mod: ModuloDeAvaliacaoDoPlano
  try {
    mod = modulo ?? ((await import(CAMINHO_AMBIENTE_MJS)) as ModuloDeAvaliacaoDoPlano)
    if (typeof mod.avaliarPlano !== 'function') return { ok: true }
  } catch {
    return { ok: true }
  }
  let avaliado: { ok: boolean; problemas: string[] }
  try {
    avaliado = mod.avaliarPlano(opts.projeto.pasta, p.ambiente, montado.plano.passos, conferenciasParaAPonte(montado.plano.conferir as ConferenciaDoPlano[]), [], { repositorios: repositoriosParaOPlano(opts.projeto) })
  } catch {
    return { ok: true }
  }
  if (avaliado.ok) return { ok: true }
  const porPasso: Record<number, string> = {}
  const porConferencia: Record<number, string> = {}
  for (const problema of avaliado.problemas) {
    const m = /^(passo|conferência) (\d+)\b/.exec(problema)
    if (m) (m[1] === 'passo' ? porPasso : porConferencia)[Number(m[2])] = problema
  }
  const daConferencia = Object.keys(porConferencia).length > 0
  return {
    ok: false,
    motivo: avaliado.problemas.join('; ').slice(0, 900),
    correcao: daConferencia
      ? 'Correção: a conferência precisa ser um comando de LEITURA que a guarda reconhece, por exemplo `ls <arquivo>` no lugar de `test -f <arquivo> && echo <texto>`; é a ficha do ambiente que muda, não a guarda.'
      : 'Correção: ajuste o passo da receita (`publicacao.aposMerge` da ficha do ambiente) ao que a guarda aceita; a guarda não muda.',
    porPasso,
    porConferencia
  }
}

/** O que há de errado no FORMATO do plano, antes de a guarda da ponte olhar o conteúdo. Lista vazia = formato bom. */
function problemasDoFormatoDoPlano(passos: PassoDoPlano[], conferir: ConferenciaDoPlano[]): string[] {
  const problemas: string[] = []
  if (passos.length < MINIMO_DE_PASSOS_DA_PUBLICACAO || passos.length > MAXIMO_DE_PASSOS_DA_PUBLICACAO) {
    problemas.push(`o plano tem ${passos.length} passo(s) e precisa ter de ${MINIMO_DE_PASSOS_DA_PUBLICACAO} a ${MAXIMO_DE_PASSOS_DA_PUBLICACAO}. Passos demais vão em mais de um plano, cada um com seu ok.`)
  }
  if (conferir.length > MAXIMO_DE_CONFERENCIAS_DA_PUBLICACAO) {
    problemas.push(`são ${conferir.length} conferências e o máximo é ${MAXIMO_DE_CONFERENCIAS_DA_PUBLICACAO} — escolha as que provam a publicação.`)
  }
  // 04/11 (item 11): "deve sair sem erro" não compara nada (o md5 da fase 7 não tinha com o que bater), e o `grep` da remoção, no caso BOM, sai com código 1.
  conferir.forEach((c, i) => {
    if (!c.comando?.trim()) return
    if (c.esperado_vazio && c.esperado_texto !== undefined) problemas.push(`conferência ${i + 1} (\`${c.comando}\`): use "esperado_texto" OU "esperado_vazio", não os dois.`)
    if (!c.esperado_vazio && c.esperado_texto === undefined) {
      problemas.push(`conferência ${i + 1} (\`${c.comando}\`): diga o que esperar — "esperado_texto" (o texto que a saída deve conter: um md5 medido aqui, um commit) ou "esperado_vazio": true (nenhuma linha na saída, como um grep do que saiu). "Saiu sem erro" não prova nada.`)
    }
  })
  passos.forEach((p, i) => {
    const n = i + 1
    if (p.tipo === 'comando' && (p.origem !== undefined || p.destino !== undefined)) problemas.push(`passo ${n}: "comando" não leva origem nem destino.`)
    if (p.tipo === 'enviar' && p.comando !== undefined) problemas.push(`passo ${n}: "enviar" não leva comando — são "origem" e "destino".`)
    if (p.tipo === 'comando' && !p.comando?.trim()) problemas.push(`passo ${n}: faltou o "comando".`)
    if (p.tipo === 'enviar' && (!p.origem?.trim() || !p.destino?.trim())) problemas.push(`passo ${n}: "enviar" precisa de "origem" (a pasta nesta VPS) e "destino" (o caminho novo no servidor).`)
    // F2: o passo build leva repositório e comando; origem/destino são do envio.
    if (p.tipo === 'build' && (p.origem !== undefined || p.destino !== undefined)) problemas.push(`passo ${n}: "build" não leva origem nem destino — são "repositorio" e "comando".`)
    if (p.tipo === 'build' && (!p.repositorio?.trim() || !p.comando?.trim())) problemas.push(`passo ${n}: "build" precisa de "repositorio" (o nome do repositório do projeto) e "comando" (exatamente o da receita da ficha).`)
  })
  return problemas
}

/**
 * F2: o mapa nome → pasta dos repositórios do projeto, para a ponte achar em que pasta desta VPS o passo `build` roda. Projeto
 * de uma pasta só: o apelido do projeto é o nome (é o que a ficha usa em `publicacao.build`).
 */
function repositoriosParaOPlano(projeto: ProjetoDaArquiteta): Record<string, string> {
  if (ehMultiRepo(projeto)) return Object.fromEntries((projeto.repositorios ?? []).map((r) => [r.nome, r.pasta]))
  return { [projeto.apelido]: projeto.pasta }
}

/**
 * F2: os repositórios que a atividade TOCOU (fases de código já ok) e essas fases, para `buildQueFaltaNoPlano`. Num projeto de
 * uma pasta só, qualquer fase de código ok toca "o" repositório (o apelido), e as fases ganham esse nome para a régua de build.
 */
function fasesDeCodigoOk(projeto: ProjetoDaArquiteta, a: Atividade): { tocados: string[]; fases: { nome: string; instrucao: string; repositorio?: string }[] } {
  const multi = ehMultiRepo(projeto)
  const fases = a.fases.filter((f) => f.estado === 'ok' && f.tipo !== 'ambiente').map((f) => ({ nome: f.nome, instrucao: f.instrucao, repositorio: multi ? f.repositorio : projeto.apelido }))
  return { tocados: [...new Set(fases.map((f) => f.repositorio).filter((n): n is string => !!n))], fases }
}

/** O texto do cartão do Jean: a lista numerada exata, a pasta, o porquê e as conferências. */
function textoDoCartaoDaPublicacao(ambiente: string, pasta: string | undefined, itens: ItemAvaliadoDoPlano[], conferencias: ItemAvaliadoDoPlano[], porque: string): string {
  const linhaDoPasso = (it: ItemAvaliadoDoPlano): string => {
    if (it.tipo === 'enviar') {
      const kb = Math.max(1, Math.round((it.previa?.bytes ?? 0) / 1024))
      return `${it.n}. ENVIAR a pasta \`${it.origem}\` desta VPS (${it.previa?.arquivos ?? '?'} arquivo(s), ~${kb} KB) para \`${it.destino}\` no servidor (pasta nova: nada é sobrescrito)`
    }
    // F2: o build roda AQUI, na pasta do repositório — o Jean vê que nada toca o servidor neste passo.
    if (it.tipo === 'build') return `${it.n}. BUILD de ${it.repositorio} nesta VPS (pasta \`${it.pasta ?? '?'}\`, nada vai ao servidor): \`${it.comando}\` — o comando da receita da ficha`
    return `${it.n}. \`${it.comando}\``
  }
  const linhaDaConferencia = (c: ItemAvaliadoDoPlano): string => {
    const esperado = [c.esperadoStatus !== undefined ? `responder ${c.esperadoStatus}` : c.tipo === 'url' ? 'responder 2xx' : '', c.esperadoTexto !== undefined ? `conter "${c.esperadoTexto}"` : '', c.esperadoVazio ? 'não imprimir nada' : ''].filter(Boolean).join(' e ')
    return c.tipo === 'url' ? `${c.n}. no site: ${c.url} — deve ${esperado}` : `${c.n}. no servidor (só leitura): \`${c.comando}\`${esperado ? ` — deve ${esperado}` : ' — deve sair sem erro'}`
  }
  return (
    `Posso rodar este PLANO DE PUBLICAÇÃO em "${ambiente}" (pasta ${pasta ?? '?'})? São ${itens.length} passos, na ordem, e um ok só vale para o plano inteiro.\n\n` +
    `**Passos**\n\n${itens.map(linhaDoPasso).join('\n')}\n\n` +
    (conferencias.length ? `**Conferências depois** (só se todos os passos passarem)\n\n${conferencias.map(linhaDaConferencia).join('\n')}\n\n` : '**Conferências depois:** nenhuma declarada.\n\n') +
    `Por quê: ${porque}\n\n` +
    `Só o botão "${ROTULO_EXECUTAR_O_PLANO}" roda, uma vez, exatamente nesta ordem. Se um passo falhar, o plano PARA ali e nada é desfeito sozinho: o que já rodou fica rodado. Qualquer outra resposta não roda nada, e repetir o plano pede um ok novo.`
  )
}

const segundos = (ms: number): string => `${(ms / 1000).toFixed(1).replace('.', ',')} s`
const fimDaSaida = (s: string, max: number): string => (s.length > max ? `…${s.slice(-max)}` : s)
/** F2: da saída de um build, a CABEÇA (o que rodou, a versão do vite) e a CAUDA (o erro, o resumo do dist) — o meio fica na prova. */
const cabecaECauda = (s: string, max: number): string => (s.length > max ? `${s.slice(0, Math.floor(max / 3))}\n… (${s.length - max} caracteres omitidos; a saída inteira está na prova) …\n${s.slice(-Math.floor((2 * max) / 3))}` : s)

/**
 * 14/11 (ponto 4 da avaliação da semana, docs/AVALIACAO-PONTO-4-ROTULOS.md): por que a publicação NÃO está provada — a VPN, o passo que
 * falhou ou a conferência que falhou —, para o evento `publicacao-nao-provada` que a web mostra como alarme. Na semana de 09/11 foram 12 de
 * 67 publicações, e nenhuma virou aviso: o resultado ficava só na resposta da ferramenta. `null` quando provada, ou sem conferência
 * declarada (aí a resposta já manda conferir). Pura.
 */
export function motivoDaPublicacaoNaoProvada(r: { recusado?: boolean; vpn?: string; passos: ReadonlyArray<Pick<ResultadoDoItem, 'n' | 'estado' | 'rotulo'>>; conferencias: ReadonlyArray<Pick<ResultadoDoItem, 'n' | 'estado' | 'rotulo' | 'ok'>> }): string | null {
  if (r.recusado) return null
  if (r.vpn) return `a VPN do projeto não subiu e nenhum passo rodou (${r.vpn.slice(0, 160)})`
  const passo = r.passos.find((p) => p.estado === 'falhou')
  if (passo) return `o passo ${passo.n} falhou (${passo.rotulo.slice(0, 160)}) e o plano parou`
  const conferencia = r.conferencias.find((c) => c.estado === 'falhou' || (c.estado === 'rodou' && !c.ok))
  if (conferencia) return `os passos rodaram, mas a conferência ${conferencia.n} falhou (${conferencia.rotulo.slice(0, 160)})`
  return null
}

/**
 * G3 (15/11, avaliação de 14/11): o título da seção da resposta no publicacao.md. Publicação pelo ok do plano da atividade (sem cartão) não é
 * uma "Resposta do Jean": o texto "aprovado no ok do plano" é da plataforma, e o registro dizia o contrário do que aconteceu.
 */
export function tituloDaRespostaDaPublicacao(aprovadoNoPlano: boolean, aprovadoNoMerge = false): string {
  // 15/11 (etapa 3b): a publicação da homologação depois do merge vale pelo ok do MERGE — o registro diz isso, não "herdado do plano".
  if (aprovadoNoMerge) return 'Ok do merge'
  return aprovadoNoPlano ? 'Ok herdado do plano' : 'Resposta do Jean'
}

/** O que a Arquiteta lê depois que o plano rodou: por passo, rodou/falhou/não rodou, a saída (o fim dela) e a duração; depois, as conferências. */
export function textoDoResultadoDaPublicacao(ambiente: string, r: { ok: boolean; vpn?: string; passos: ResultadoDoItem[]; conferencias: ResultadoDoItem[] }, pelOkDoPlano: boolean | 'merge' = false): string {
  const rotuloDoEstado = (it: ResultadoDoItem): string => (it.estado === 'rodou' ? 'rodou' : it.estado === 'falhou' ? 'FALHOU' : 'NÃO RODOU')
  const linha = (it: ResultadoDoItem): string =>
    `${it.n}. ${rotuloDoEstado(it)}${it.estado === 'nao-rodou' ? '' : ` (${segundos(it.duracaoMs)})`} — ${it.rotulo}` +
    (it.estado === 'nao-rodou' || !it.saida.trim() ? '' : `\n${(it.tipo === 'build' ? cabecaECauda : fimDaSaida)(it.saida.trim(), MAX_SAIDA_DO_PASSO_NA_RESPOSTA).split('\n').map((l) => `     ${l}`).join('\n')}`)
  const rodaram = r.passos.filter((p) => p.estado === 'rodou')
  const falhou = r.passos.find((p) => p.estado === 'falhou')
  const naoRodaram = r.passos.filter((p) => p.estado === 'nao-rodou')
  const cabeca = r.vpn
    ? `A VPN do projeto não subiu e NENHUM passo rodou: ${r.vpn}`
    : falhou
      ? `O plano PAROU no passo ${falhou.n}. Rodaram ${rodaram.length} de ${r.passos.length}, o passo ${falhou.n} FALHOU e ${naoRodaram.length} não rodaram.${falhou.tipo === 'build' && rodaram.every((p) => p.tipo === 'build') ? ' O build falhou NESTA VPS: nada foi enviado nem rodado no servidor.' : ''}`
      : `Os ${r.passos.length} passos rodaram, ${pelOkDoPlano === 'merge' ? 'pelo ok do merge' : pelOkDoPlano ? 'pelo ok do plano' : 'com o ok do Jean'}.`
  const estadoFinal = falhou || r.vpn
    ? `Nada foi desfeito sozinho. Ficou FEITO no servidor: ${rodaram.length ? rodaram.map((p) => `passo ${p.n}`).join(', ') : 'nada'}. Ficou por fazer: ${[falhou, ...naoRodaram].filter(Boolean).map((p) => `passo ${p!.n}`).join(', ') || 'nada'}. Veja o que cada passo deixou (consultar_ambiente) antes de decidir o que fazer — o plano que já rodou NÃO vale de novo: um plano novo pede um ok novo.`
    : ''
  const conferidas = r.conferencias.length
    ? `\n\n**Conferências**\n${r.conferencias.map(linha).join('\n')}\n\n${
        r.conferencias.some((c) => c.estado === 'nao-rodou')
          ? 'As conferências NÃO rodaram porque um passo falhou: a publicação não está provada.'
          : r.conferencias.every((c) => c.ok)
            ? 'Todas as conferências passaram: a publicação está provada.'
            : 'Os passos rodaram, MAS alguma conferência FALHOU: a publicação NÃO está provada. Investigue com consultar_ambiente antes de dizer que publicou.'
      }`
    : r.vpn || falhou
      ? ''
      : '\n\nNenhuma conferência foi declarada: nada prova ainda que o site publicado responde — confira com consultar_ambiente.'
  return `Plano de publicação em "${ambiente}": ${cabeca}\n\n${r.passos.map(linha).join('\n')}${estadoFinal ? `\n\n${estadoFinal}` : ''}${conferidas}`
}

/**
 * Item 6 (26/10): de onde um envio pode sair além do projeto — a `provas/` da atividade ativa. O script de prova nasce lá, fora do
 * repositório, e sem isto a Arquiteta o copiava para dentro do projeto só para enviá-lo (e ele podia ir parar num commit).
 * Sem atividade ativa, nada extra.
 */
function origensExtrasDoEnvio(atividades: AtividadeService): string[] {
  const a = atividades.obterAtiva()
  return a ? [join(a.pasta, 'provas')] : []
}

/**
 * Item 5 (26/10): as branches que um comando de prova sem cartão (`git checkout/pull/fetch`) pode citar — as da atividade ativa.
 * A ficha de ambiente não diz de qual repositório ele é, e a branch da atividade tem o MESMO nome em todos (`branches` guarda
 * repositório → nome; `branch` o nome único), então vale o conjunto de nomes. A `branchBase` do ambiente a ponte já soma.
 */
function branchesDaAtividadeParaProva(atividades: AtividadeService): string[] {
  const a = atividades.obterAtiva()
  if (!a) return []
  return [...new Set([...Object.values(a.branches ?? {}), ...(a.branch ? [a.branch] : [])])]
}

/** `provas/publicacao-<hora>` nova, uma por plano (`-2`, `-3` se dois caírem no mesmo segundo: o que o Jean recusou e o corrigido logo em seguida), como as provas de tela. */
/**
 * Modo teste (rodada 1 da REIN, 28/10): as pastas das OUTRAS rodadas da mesma referência (`rodadasEscondidas`), para o envelope
 * de todo subprocesso (observador, dev, revisor, documentação) recusar — a PO e a Arquiteta leram a rodada 0 e passaram a citá-la.
 * Fora do modo teste, vazio. Lê o disco a cada chamada (barato: a pasta das atividades vivas e a régua da referência).
 */
function rodadasEscondidasDaSessao(opts: OpcoesArquiteta): ReturnType<typeof rodadasEscondidas> {
  try {
    return rodadasEscondidas(opts.home, opts.projeto.apelido, { existsSync, readFileSync, readdirSync }, opts.teste)
  } catch {
    return null
  }
}

function pastasEscondidasNoTeste(opts: OpcoesArquiteta): string[] {
  try {
    return rodadasEscondidas(opts.home, opts.projeto.apelido, { existsSync, readFileSync, readdirSync }, opts.teste)?.pastas ?? []
  } catch {
    return []
  }
}

function criarPastaDaPublicacao(pastaDaAtividade: string): string | null {
  const base = join(pastaDaAtividade, 'provas', `publicacao-${carimboDaPasta(new Date())}`)
  let pasta = base
  for (let i = 2; existsSync(pasta); i++) pasta = `${base}-${i}`
  try {
    mkdirSync(pasta, { recursive: true })
    return pasta
  } catch {
    return null
  }
}

/**
 * A prova da publicação na pasta da atividade, `provas/publicacao-<hora>/publicacao.md`: o plano exato, a resposta literal do
 * Jean e (depois) o resultado, passo a passo — o que o revisor e quem abrir a pasta daqui a meses leem. Falha ao gravar não
 * invalida a publicação (devolve `false` para a ferramenta dizer): ela continua valendo, só não fica citável.
 */
function gravarProvaDaPublicacao(pastaDaProva: string | null, bloco: string): boolean {
  if (!pastaDaProva) return false
  try {
    mkdirSync(pastaDaProva, { recursive: true })
    appendFileSync(join(pastaDaProva, 'publicacao.md'), bloco, 'utf8')
    return true
  } catch {
    return false
  }
}

/**
 * Decisão do Jean (2026-10-25), item 1 da reavaliação: o que a `testar_na_tela` pode visitar além dos hosts da ficha
 * `navegador.json` é o PREVIEW VIVO desta atividade — e só a pasta dele, não a porta inteira (a 47840 da VPS é a plataforma).
 * Entrada no formato de `hostPermitido`: `host:porta/prefixo/`. Sem preview de pé, nada.
 */
export function hostsDoPreviewVivo(pastaDaAtividade: string): string[] {
  return hostsDoAmbienteDePe(pastaDaAtividade)
}

/** O que a `testar_na_tela` conta para o log da ponte: números, nunca texto da tela, rede crua nem nada que a máscara não tenha visto. */
function resumoDoEventoDeTela(r: { ok: boolean; pasta?: string; resultado?: ResultadoDeTela; recusada?: boolean }): Record<string, unknown> {
  const x = r.resultado
  if (!x) return { ok: r.ok, ...(r.pasta ? { pasta: r.pasta } : {}), ...(r.recusada ? { recusada: true } : {}) }
  const falhou = x.passos.find((p) => p.estado === 'falhou')
  return {
    ok: x.ok,
    pasta: x.pasta,
    ...(x.bloqueio ? { bloqueio: x.bloqueio } : {}),
    passos: x.passos.length,
    passos_ok: x.passos.filter((p) => p.estado === 'ok').length,
    ...(falhou ? { falhou_em: `${falhou.fase} ${falhou.n} (${falhou.acao})` } : {}),
    rede_total: x.rede.total,
    rede_falhas: x.rede.falhas.length + x.rede.cortadas.falhas,
    chamadas_api: x.rede.api.length + x.rede.cortadas.api,
    console_erros: x.console.erros,
    fotos: x.fotos.length,
    ms: x.ms
  }
}

/**
 * G.25 §7 (docs/G25-LENTIDAO-DA-ARQUITETA.md §7/§8, R4c) — o REVISOR DE FASE
 * EM SEGUNDO PLANO: sempre Sonnet 5, NUNCA Opus — é fundo, roda em paralelo
 * com a fase seguinte, e gastar o modelo mais caro/lento nele anularia o
 * ganho que a trilha de fundo existe para dar. O review FINAL continua Opus,
 * sem exceção (`MODELO_REVISOR`, acima) — só o parcial troca de modelo.
 */
const MODELO_REVISOR_FUNDO = 'claude-sonnet-5-5'
/**
 * Decisão do Jean (2026-10-24, bloco 6): o executor que muda um contrato roda também os testes de quem o usa. O caso real
 * (23/10): um executor mudou o contrato de um componente e rodou só o teste do próprio componente; os testes de quem o usava
 * quebraram, e só a fase de teste final pegou. A regra vai no brief de cada fase (aqui) e na metodologia (`ponte/metodologia.md`,
 * contrato do executor) — a mesma frase nos dois, para o teste de metodologia conferir que não divergem.
 */
export const REGRA_CONTRATO_MUDADO =
  'Se você mudou a assinatura, o retorno ou o comportamento público de uma função, classe ou componente, procure quem a usa (grep) e rode também os testes desses usuários; relate o que rodou.'

/**
 * Decisão do Jean (2026-10-22, depois da 1.3 da REIN: 18 fases, US$ 47): não há review nem suíte por fase. A
 * fase roda só o teste que ela mesma escreveu; o review e a suíte inteira são a fase de teste no fim do plano, e
 * o que ela achar vira uma atividade nova vinculada a esta, nunca fase. O revisor de fundo fica no código, desligado.
 */
const REVIEW_POR_FASE = false
/** Subpasta da atividade onde moram os snapshots de diff por fase, os reviews parciais e a fila de achados. */
const PASTA_FASES = 'fases'
/** A fila de achados dos reviews parciais — uma linha JSON por achado, lida pelo review final. */
const ARQUIVO_ACHADOS_FUNDO = 'achados.jsonl'
/**
 * G.25 §9 (R4d, item 4) — `revisar_mudanca` tipo "final" espera pelo parcial
 * JÁ EM ANDAMENTO até aqui (não mais 3 min): a medição de 2026-09-14 achou
 * o final esperando o parcial da fase 3 — que ele mesmo cobre, já que o
 * final relê o delta desde o último parcial (`deltaDesdeUltimoParcial`).
 * `aguardarPendentes` (abaixo) CANCELA os parciais que ainda nem começaram
 * (o final os cobre de qualquer jeito) e só espera, com este teto, pelo
 * único que já está rodando — o que não terminar entra no pedido do final
 * como "parcial pendente, não sintetizado".
 *
 * G.25 §14 (item 1, rodada 4h) — de 20s para 90s: a atividade do prazo (§14)
 * mediu dois finais Opus (2+ min, ~US$ 1 cada) por causa de UM parcial de
 * 42s que não coube nos 20s antigos. Um parcial leva 35–100s; esperar é bem
 * mais barato que abrir uma sessão Opus nova — o Jean aprovou a troca, com
 * espera de 90s.
 */
const TIMEOUT_ESPERA_PARCIAIS_MS = 90_000
/**
 * 25/10, sobras: a segunda espera da SÍNTESE FORÇADA (terceiro final em diante). Caso real (22/10, atividade 1.2 da
 * REIN): o terceiro review final saiu como "síntese dos parciais, sem nova leitura" com o parcial da fase 7 "ainda
 * pendente, não sintetizado", e o gate de conclusão abriu assim — ninguém tinha lido a fase 7. Os 90s acima valem para
 * o final que lê o diff sozinho (o delta cobre o parcial que faltou); a síntese NÃO lê nada, então o parcial que falta
 * é leitura que não existe. Um parcial leva 35–160s; esperar de novo é mais barato que fechar sem revisar.
 */
const ESPERA_EXTRA_DA_SINTESE_MS = 240_000

/**
 * 25/10, sobras: antes de a síntese forçada (`deveForcarSinteseNoTerceiroFinal`) fechar o review final, espera de novo
 * pelo parcial que ainda roda e devolve o estado já atualizado. `pendentes` não vazio = a síntese NÃO pode fechar (ela
 * declararia revisado o que ninguém leu). Só 'pendente' conta: 'coberto' e 'erro' continuam como sempre (decisão de
 * 25/10: reabrir a sessão Opus que a régua do terceiro final proíbe é outra conversa). Nunca lança.
 */
export async function esperarParcialPendenteDaSintese(
  revisor: RevisorDeFundo,
  timeoutMs: number = ESPERA_EXTRA_DA_SINTESE_MS
): Promise<{ estado: ReturnType<RevisorDeFundo['estadoDesdeUltimoFinal']>; pendentes: number[] }> {
  const pendentesDe = (e: ReturnType<RevisorDeFundo['estadoDesdeUltimoFinal']>): number[] =>
    e.numeros.filter((_numero, i) => e.resultados[i] === 'pendente')
  let estado = revisor.estadoDesdeUltimoFinal()
  if (pendentesDe(estado).length) {
    try {
      await revisor.aguardarPendentes(timeoutMs)
    } catch {
      // falhar em esperar cai no mesmo resultado de não ter esperado: o parcial segue pendente e a síntese não fecha
    }
    estado = revisor.estadoDesdeUltimoFinal()
  }
  return { estado, pendentes: pendentesDe(estado) }
}

function nomeDiffFase(numero: number): string {
  return `fase-${numero}.diff`
}
function nomeReviewFase(numero: number): string {
  return `review-${numero}.md`
}

/**
 * `git diff HEAD` cru da pasta do projeto — "o que esta atividade mudou até
 * agora" (o que já está commitado fica de fora). Nunca lança: sem repo, sem
 * git, ou árvore que deu erro, devolve vazio — o snapshot fica "sem
 * mudança", nunca derruba quem chamou.
 *
 * Arquivo NOVO ainda não adicionado ao git também entra (`gitDiffHead`,
 * 2026-10-18): antes ficava de fora, e a página nova de uma atividade não
 * aparecia em nenhum `fase-N.diff`.
 */
function gitDiffCompleto(pasta: string): string {
  const r = gitDiffHead(pasta)
  return r.ok ? r.saida : ''
}

/** Arquivo novo maior que isto fica fora do diff da fase (gerado, binário grande). */
const LIMITE_BYTES_ARQUIVO_NOVO = 1024 * 1024
/** E no máximo estes arquivos novos por repositório. */
const LIMITE_ARQUIVOS_NOVOS = 200

/**
 * `git diff HEAD` que enxerga também os arquivos NOVOS (untracked, fora do
 * .gitignore). Não toca o índice do repositório: copia o índice para uma
 * pasta temporária, marca os novos com `git add -N` (intent-to-add) nessa
 * cópia e roda o diff com `GIT_INDEX_FILE` apontando para ela — o novo sai
 * como "new file", no formato de sempre, e o `git status` do Jean não muda.
 * Ficam de fora os `protegidos` (nem o conteúdo deles pode ir parar num
 * snapshot), arquivo acima de 1 MB e o que passar de 200. Se o caminho do
 * índice temporário falhar, cai no `git diff HEAD` puro: arquivo novo faltando
 * é o comportamento antigo, não um erro novo.
 */
function gitDiffHead(pasta: string, prefixo?: string, protegidos: readonly string[] = [], ref = 'HEAD'): { ok: boolean; saida: string } {
  const args = ['diff', ref, ...(prefixo ? [`--src-prefix=a/${prefixo}/`, `--dst-prefix=b/${prefixo}/`] : [])]
  const lista = git(pasta, ['ls-files', '--others', '--exclude-standard', '-z'])
  const prot = protegidos.map((p) => p.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/\/+$/, ''))
  const novos = (lista.ok ? lista.saida.split('\0') : [])
    .filter((c) => c && !prot.some((p) => c === p || c.startsWith(`${p}/`)))
    .filter((c) => {
      try {
        const st = statSync(join(pasta, c))
        return st.isFile() && st.size <= LIMITE_BYTES_ARQUIVO_NOVO
      } catch {
        return false
      }
    })
    .slice(0, LIMITE_ARQUIVOS_NOVOS)
  if (!novos.length) return git(pasta, args)

  let temporaria: string | null = null
  try {
    temporaria = mkdtempSync(join(tmpdir(), 'mikoshi-indice-'))
    const indice = join(temporaria, 'index')
    const real = git(pasta, ['rev-parse', '--git-path', 'index'])
    if (real.ok && existsSync(resolve(pasta, real.saida))) copyFileSync(resolve(pasta, real.saida), indice)
    const env = { GIT_INDEX_FILE: indice }
    const marcou = git(pasta, ['add', '-N', '--pathspec-from-file=-', '--pathspec-file-nul'], { env, entrada: novos.join('\0') })
    if (marcou.ok) {
      const d = git(pasta, args, { env })
      if (d.ok) return d
    }
  } catch {
    /* cai no diff puro abaixo */
  } finally {
    if (temporaria) rmSync(temporaria, { recursive: true, force: true })
  }
  return git(pasta, args)
}

/** Os repositórios que entram no diff de um projeto multi: os tocados pelas fases e os que já têm branch, que podem commitar. */
function repositoriosDoDiff(opts: OpcoesArquiteta, a: Atividade | null): RepositorioDoProjeto[] {
  const nomes = new Set<string>([
    ...((a?.fases ?? []).map((f) => f.repositorio).filter((n): n is string => !!n)),
    ...Object.keys(a?.branches ?? {})
  ])
  return (opts.projeto.repositorios ?? []).filter((r) => nomes.has(r.nome) && !r.somenteLeitura)
}

/**
 * Tudo o que a atividade mudou, medido no git: em cada repositório, o que a
 * branch tem desde a base (commitado ou não) mais os arquivos novos — com o
 * nome do repositório na frente, num projeto com vários. `null` quando não dá
 * para medir (sem base, git falhou): aí quem chama não presume nada.
 */
function arquivosDaAtividade(opts: OpcoesArquiteta, a: Atividade): string[] | null {
  const alvos = ehMultiRepo(opts.projeto)
    ? repositoriosDoDiff(opts, a).map((r) => ({ pasta: r.pasta, prefixo: `${r.nome}/`, base: origemDaBranch(a, r) }))
    : [{ pasta: opts.projeto.pasta, prefixo: '', base: branchBaseDaAtividade(opts, a) }]
  if (!alvos.length) return null
  const todos: string[] = []
  for (const { pasta, prefixo, base } of alvos) {
    if (!base) return null
    const ponto = git(pasta, ['merge-base', `origin/${base}`, 'HEAD'])
    if (!ponto.ok) return null
    const mudados = git(pasta, ['diff', '--name-only', ponto.saida.trim()])
    const novos = git(pasta, ['ls-files', '--others', '--exclude-standard'])
    if (!mudados.ok || !novos.ok) return null
    for (const c of [...mudados.saida.split('\n'), ...novos.saida.split('\n')]) if (c.trim()) todos.push(`${prefixo}${c.trim()}`)
  }
  return [...new Set(todos)]
}

/**
 * Documentação: markdown/texto, ou qualquer coisa dentro de `docs/` ou `.IA/`.
 * O resto conta como código — inclusive `.claude/hooks/*.sh` e configuração,
 * que mudam comportamento.
 */
function ehDocumentacao(caminho: string): boolean {
  const c = caminho.replace(/\\/g, '/')
  return /\.(md|mdx|txt|rst|adoc)$/i.test(c) || /(^|\/)(docs|\.IA)\//.test(c)
}

/**
 * O diff de conteúdo do PROJETO (docs/PLANO-MULTI-REPO.md, fase 4). Uma pasta
 * só: `gitDiffCompleto`, como sempre. Vários repositórios: a soma do `git diff
 * HEAD` de cada repositório da atividade, com o nome dele na frente de cada
 * caminho (`a/api/app/X.php`) — é o que mantém `blocosPorArquivo` sem colisão
 * (o mesmo `package.json` em dois) e tudo o que compara snapshots igual. Aqui
 * o git falhar é ERRO, não "sem mudança": diff vazio fingindo que nada mudou é
 * exatamente o defeito calado que este plano existe para tirar.
 */
function diffDoProjeto(opts: OpcoesArquiteta, a: Atividade | null): string {
  if (!ehMultiRepo(opts.projeto)) return gitDiffCompleto(opts.projeto.pasta)
  return repositoriosDoDiff(opts, a)
    .map((r) => {
      const d = gitDiffHead(r.pasta, r.nome, r.protegidos ?? [])
      if (!d.ok) throw new Error(`${r.nome}: git diff falhou: ${d.saida}`)
      return d.saida
    })
    .filter((d) => d.trim())
    .join('\n')
}

/**
 * O miolo de uma documentação feita por subagente (sem fase): branch garantida, subagente com o envelope de documentação, snapshot
 * `fases/doc-N.diff`, `registrarDocumentacao` e o evento `documentacao-feita`. Extraído de `documentar` em 15/11 para o agente de
 * documentação da base da verdade (`concluir_atividade`, documentacaoDaVerdade.ts) usar o MESMO caminho. O commit NÃO é daqui: `documentar`
 * deixa-o para `consolidar`, e o agente da base da verdade commita pela plataforma.
 */
async function executarDocumentacao(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  a: Atividade,
  args: { repoDoc: RepositorioDoProjeto | null; lista: string[]; instrucao: string; motivo: string; base: BaseDaDocumentacao; repositorio?: string; semIA?: boolean; origem?: 'agente' }
): Promise<
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'nada'; custoUsd: number; relato: string }
  | { tipo: 'feita'; feito: NonNullable<ReturnType<AtividadeService['registrarDocumentacao']>>; mudados: string[]; numero: number; snapshot: string; r: Awaited<ReturnType<typeof rodarExecutor>>; modeloDoc: ReturnType<typeof modeloDaDocumentacao> }
> {
  const { repoDoc, lista, instrucao, motivo, base, repositorio, semIA, origem } = args
  // 07/11 (REIN, 6.3): a nota de produto ia para o Ctrle7Api, repositório-dono da base da verdade, onde a atividade não tinha
  // branch. O subagente escreveu no clone, que estava na base: o diff da atividade não o viu ("não mudou nenhum arquivo"), o
  // consolidar recusou commitar na `homolog` e a nota virou outra atividade. Como a fase que entra num repositório depois do
  // ok (`executar_fase`), a documentação ganha a branch da atividade nele ANTES de escrever — e entra no ok do merge do Jean.
  if (repoDoc && !a.branches?.[repoDoc.nome]) {
    const nova = criarBranchesPorRepositorio(opts, atividades, a, [repoDoc])
    if (!nova.ok) return { tipo: 'erro', mensagem: `não consegui criar a branch da atividade em ${repoDoc.nome} para documentar: ${nova.mensagem}` }
  }
  const cwd = repoDoc?.pasta ?? opts.projeto.pasta
  const modeloDoc = modeloDaDocumentacao(instrucao, lista)
  const numero = atividades.proximoNumeroDeDocumentacao()
  // O diff de ANTES: o snapshot da documentação é só o que o subagente mudou (o acumulado da atividade não diria o que ele escreveu).
  let diffAntes = ''
  try {
    // A atividade relida: a branch que acabou de nascer (acima) já conta no diff de antes.
    diffAntes = diffDoProjeto(opts, atividades.obterAtiva() ?? a)
  } catch {
    diffAntes = ''
  }
  const systemPrompt =
    `${opts.contratoExecutor}\n\n---\n\nEste pedido é uma **documentação** pedida pela arquiteta (decisão 9 do Jean): NÃO é uma fase de código. Nesta sessão ${semIA ? 'os documentos da base da verdade (a \`.IA\` e o \`CLAUDE.md\` seguem PROTEGIDOS)' : 'a \`.IA\`, o \`CLAUDE.md\` e os documentos da base da verdade'} estão LIBERADOS para você, e só eles: o envelope recusa qualquer arquivo que não seja documentação e qualquer commit ou push (o commit é da arquiteta). ` +
    `Escreva só o que o pedido manda, confira cada fato no código, e termine com o resumo arquivo por arquivo.${repoDoc ? ` Você trabalha no repositório **${repoDoc.nome}** (\`${repoDoc.pasta}\`).` : ''}`
  const inicio = Date.now()
  let r: Awaited<ReturnType<typeof rodarExecutor>>
  try {
    r = await rodarExecutor(
      opts,
      pedidoDaDocumentacao({ arquivos: lista, instrucao, motivo, base, repositorio }, base, documentacaoDitada(a.pasta)),
      systemPrompt,
      modeloDoc.modelo,
      null,
      false,
      { cwd, documentacao: true, liberarIA: true, ...(semIA ? { protegerSoAIA: true } : {}), basesDasAdrs: basesDasAdrs(opts, a) },
      repoDoc ? baseDoRepositorio(a, repoDoc) : branchBaseDaAtividade(opts, a)
    )
  } catch (err) {
    return { tipo: 'erro', mensagem: `Não consegui rodar a documentação: ${String((err as Error)?.message ?? err)}` }
  }
  // O custo é da atividade, como o de toda sessão-filha (`custoFasesUsd`).
  atividades.somarCusto(r.custoUsd)
  let diffDepois = ''
  try {
    diffDepois = diffDoProjeto(opts, atividades.obterAtiva())
  } catch {
    diffDepois = ''
  }
  const mudados = arquivosTocadosNaFase(diffAntes, diffDepois)
  if (!mudados.length) return { tipo: 'nada', custoUsd: r.custoUsd, relato: r.resultado }
  const pastaFases = join(a.pasta, PASTA_FASES)
  const snapshot = blocosTocadosEntreSnapshots(diffAntes, diffDepois)
  try {
    mkdirSync(pastaFases, { recursive: true })
    writeFileSync(join(pastaFases, `doc-${numero}.diff`), snapshot, 'utf8')
  } catch (err) {
    return { tipo: 'erro', mensagem: `A documentação foi escrita (${mudados.join(', ')}), mas não consegui gravar o snapshot fases/doc-${numero}.diff: ${String((err as Error)?.message ?? err)} — nada foi registrado; confira com observar_projeto e repita se preciso.` }
  }
  const feito = atividades.registrarDocumentacao({ numero, em: new Date().toISOString(), arquivos: lista, mudados, instrucao: instrucao.trim(), motivo: motivo.trim(), base, resumo: r.resultado, custoUsd: r.custoUsd, modelo: modeloDoc.modelo, ...(origem ? { origem } : {}) })
  if (!feito) return { tipo: 'erro', mensagem: 'sem atividade ativa' }
  opts.emitir({ event: 'documentacao-feita', id: feito.registro.id, arquivos: lista, mudados, modelo: modeloDoc.modelo, custoUsd: r.custoUsd, ms: Date.now() - inicio })
  return { tipo: 'feita', feito, mudados, numero, snapshot, r, modeloDoc }
}

/**
 * 15/11: o AGENTE DE DOCUMENTAÇÃO da base da verdade, dentro de `concluir_atividade` (antes do cartão do merge). Toda a lógica é de
 * `documentacaoDaVerdade.ts`; aqui só se montam as dependências (a sessão de decisão só de leitura, a escrita por `executarDocumentacao`,
 * o git, o evento). Devolve a linha que a resposta da ferramenta leva. Nunca lança nem bloqueia: a falha vira pendência da atividade e
 * bloco do cartão do merge.
 */
async function passoDaDocumentacaoDaVerdade(opts: OpcoesArquiteta, atividades: AtividadeService, a: Atividade, notas: { paraDocumentar?: string; documentacao?: string }): Promise<string> {
  // O corpo inteiro (ler a SPEC, mapear os achados, gravar a pendência, registrar na atividade) fica sob o mesmo try: exceção em qualquer
  // ponto vira aviso no cartão e pendência, nunca erro de `concluir_atividade`.
  return executarSemLancar(a.pasta, () => passoDaDocumentacaoDaVerdadeInterno(opts, atividades, a, notas), (falha) => {
    atividades.registrar('Documentação da base da verdade', `Falhou, sem bloquear: ${falha}`)
  })
}

async function passoDaDocumentacaoDaVerdadeInterno(opts: OpcoesArquiteta, atividades: AtividadeService, a: Atividade, notas: { paraDocumentar?: string; documentacao?: string }): Promise<string> {
  const fresca = (): Atividade => atividades.obterAtiva() ?? a
  const multi = ehMultiRepo(opts.projeto)
  const tocadosPorRepo = (x: Atividade): Record<string, string[]> => {
    const mapa: Record<string, string[]> = {}
    for (const f of x.fases) {
      const nome = multi ? (f.repositorio ?? '') : opts.projeto.apelido
      if (!nome || !f.arquivosTocados?.length) continue
      mapa[nome] = [...new Set([...(mapa[nome] ?? []), ...f.arquivosTocados])]
    }
    return mapa
  }
  const tocados = tocadosPorRepo(a)
  const repositorios: RepositorioParaAVerdade[] = multi
    ? (opts.projeto.repositorios ?? []).map((r) => ({
        nome: r.nome,
        pasta: r.pasta,
        ...(r.somenteLeitura ? { somenteLeitura: true } : {}),
        ...(r.escritaSoEm?.length ? { escritaSoEm: r.escritaSoEm } : {}),
        ...(r.baseDaVerdade ? { baseDaVerdade: true } : {}),
        temIndice: existsSync(join(r.pasta, 'docs', 'README.md')),
        tocado: !!tocados[r.nome]?.length
      }))
    : [{ nome: opts.projeto.apelido, pasta: opts.projeto.pasta, temIndice: existsSync(join(opts.projeto.pasta, 'docs', 'README.md')), tocado: true }]
  const branchDe = (x: Atividade, nome: string): string | undefined => (multi ? x.branches?.[nome] : x.branch)
  const spec = lerSpec(a.pasta)
  const resultado = await rodarDocumentacaoDaVerdade(
    {
      slug: a.slug,
      titulo: a.titulo,
      objetivo: a.objetivo,
      pastaDaAtividade: a.pasta,
      criterios: spec.ok && spec.valor ? spec.valor.criterios.map((c) => ({ id: c.id, texto: c.texto })) : [],
      tocados,
      paraDocumentar: notas.paraDocumentar,
      documentacao: notas.documentacao,
      ditado: documentacaoDitada(a.pasta),
      achadosDeDocumento: (a.achadosDoFinal ?? []).filter((x) => !x.resolvido && !!x.arquivo && ehDocumentacaoDoAgente(x.arquivo)).map((x) => `${ondeDoAchado(x)}: ${x.texto.replace(/\s+/g, ' ').slice(0, 300)}`),
      repositorios,
      branches: Object.fromEntries(repositorios.flatMap((r) => (branchDe(a, r.nome) ? [[r.nome, branchDe(a, r.nome)!]] : [])))
    },
    {
      decidir: async (pedido, systemPrompt, sinal) => {
        // Sessão de OBSERVAÇÃO (só lê, eventos etiquetados, o fim não vira `fase-fim`), com Sonnet: a decisão confere fatos no código.
        const r = await rodarExecutor(opts, pedido, systemPrompt, 'claude-sonnet-5-5', null, true, { cwd: opts.projeto.pasta, observador: true, limiteDeFerramentas: 60, sinal })
        atividades.somarCusto(r.custoUsd)
        return { resultado: r.resultado, custoUsd: r.custoUsd }
      },
      escrever: async ({ repo, arquivos, instrucao, motivo }) => {
        const f = await executarDocumentacao(opts, atividades, fresca(), {
          repoDoc: multi ? (repositorioPorNome(opts.projeto, repo.nome) ?? null) : null,
          lista: arquivos,
          instrucao,
          motivo,
          base: 'verdade',
          // A `.IA` não é da verdade: o passo não a escreve (o documentador de depois do merge é quem a escreve).
          semIA: true,
          // 15/11 (rodada 2 da REIN, item 4b): o cartão do merge diz QUEM escreveu (o agente da plataforma, não a Arquiteta por `documentar`).
          origem: 'agente',
          ...(multi ? { repositorio: repo.nome } : {})
        })
        if (f.tipo === 'erro') return { ok: false, mensagem: f.mensagem }
        return f.tipo === 'nada' ? { ok: true, custoUsd: f.custoUsd, relato: f.relato } : { ok: true, custoUsd: f.r.custoUsd, relato: f.r.resultado }
      },
      git: (pasta, args) => git(pasta, args),
      branchDaAtividade: (nome) => branchDe(fresca(), nome),
      emitir: (e) => opts.emitir(e)
    }
  )
  // `a` é a foto de antes: a branch que a escrita criou (multi-repo) e o commit novo têm de estar nela quando o cartão do merge a ler.
  const nova = atividades.obterAtiva()
  if (nova) Object.assign(a, nova)
  // 15/11: a pendência da falha NÃO nasce aqui (a repetição de `concluir_atividade` poderia dar certo e deixá-la falsa); ver o registro
  // perto de `lerPendencias` em `concluir_atividade`.
  if (resultado.estado !== 'pulado' && !resultado.reaproveitado) {
    atividades.registrar('Documentação da base da verdade', resultado.estado === 'falhou' ? `Falhou, sem bloquear: ${resultado.falha}` : resultado.estado === 'escrito' ? `O agente de documentação escreveu ${resultado.escritos.join(', ')} (commit ${resultado.commit?.slice(0, 9) ?? '?'}).` : `Nada a mudar: ${resultado.nada}`)
  }
  return linhaDaDocumentacaoDaVerdade(resultado)
}

/** Os números de fase que já têm um snapshot `fases/fase-<N>.diff` gravado, em ordem crescente. */
function numerosComSnapshot(pastaFases: string): number[] {
  if (!existsSync(pastaFases)) return []
  return readdirSync(pastaFases)
    .map((nome) => /^fase-(\d+)\.diff$/.exec(nome))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b)
}

/**
 * Pura: separa um `git diff` em blocos por arquivo (`diff --git a/X b/Y` até
 * o próximo `diff --git`, ou o fim do texto). A chave é o caminho DEPOIS
 * (`b/…`) — só importa o "antes" num rename, e mesmo aí o destino é o que
 * existe hoje.
 */
function blocosPorArquivo(diffTexto: string): Map<string, string> {
  const mapa = new Map<string, string>()
  const blocos = diffTexto.split(/(?=^diff --git )/m).filter((b) => b.trim())
  for (const bloco of blocos) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/m.exec(bloco)
    const caminho = m ? m[2] || m[1] : null
    if (caminho) mapa.set(caminho, bloco)
  }
  return mapa
}

/**
 * G.25 §7 — quais arquivos mudaram do snapshot ANTERIOR para o ATUAL: pura,
 * usada tanto para focar o review parcial (o que a fase que acabou de passar
 * tocou) quanto o delta do review final (o que mudou depois do último
 * parcial). Compara o BLOCO inteiro, não só o nome do arquivo — um arquivo
 * que já aparecia no snapshot anterior mas ganhou uma hunk nova entre um
 * marco e o outro também conta como "tocado agora".
 *
 * G.25 §15, rodada 4i (ajuste) — `gitDiffCompleto` usa `git()`, que dá
 * `.trim()` na saída inteira; sobra sem `\n` final só o ÚLTIMO bloco de cada
 * snapshot. Um arquivo cujo bloco é idêntico de um snapshot pro outro, mas
 * deixou de ser o último (porque um arquivo novo entrou depois dele), muda
 * de string por causa dessa borda — não porque o conteúdo mudou — e entrava
 * em `tocados` por engano. Compara com o fim (`\s+$`) aparado dos dois
 * lados: a posição do bloco no diff para de importar.
 */
export function arquivosTocadosEntreSnapshots(diffAnterior: string, diffAtual: string): string[] {
  const antes = blocosPorArquivo(diffAnterior || '')
  const agora = blocosPorArquivo(diffAtual || '')
  const tocados: string[] = []
  for (const [caminho, bloco] of agora) {
    const blocoAnterior = antes.get(caminho)
    const iguais = blocoAnterior !== undefined && blocoAnterior.replace(/\s+$/, '') === bloco.replace(/\s+$/, '')
    if (!iguais) tocados.push(caminho)
  }
  return tocados
}

// Decisão do Jean (2026-10-24) — pura: a linha (sem o sinal do diff) é comentário em PHP ou TS/JS? Começa, depois de
// espaços, com duas barras, barra-asterisco, asterisco (continuação de bloco), asterisco-barra ou # (como diz o pedido);
// linha em branco também vale, porque não muda nada. Duas apertadas além da regra crua, porque o custo de um falso
// "é comentário" é código passando por comentário: #[ é atributo do PHP 8 (código), e uma linha que fecha o bloco e
// continua com código ("asterisco-barra chamada()") só passa se o que sobra depois do fechamento também for comentário.
// Texto solto dentro de um bloco, sem o asterisco na frente, não passa (falso positivo aceito: a mensagem de recusa
// manda começar a linha com asterisco).
function ehLinhaDeComentario(texto: string): boolean {
  const t = texto.trim()
  if (!t) return true
  if (t.startsWith('//')) return true
  if (t.startsWith('#')) return !t.startsWith('#[')
  if (t.startsWith('/*') || t === '*' || /^\*[\s/*]/.test(t)) {
    const fim = t.indexOf('*/', t.startsWith('/*') ? 2 : 0)
    // Sem fechamento na linha: o bloco segue aberto, a linha toda é comentário.
    if (fim === -1) return true
    return ehLinhaDeComentario(t.slice(fim + 2))
  }
  return false
}

/** Uma linha que a fase `so_comentario` mudou e que NÃO é comentário. `linha` já vem com o sinal do diff (`+`/`-`). */
export type LinhaForaDeComentario = { arquivo: string; linha: string }

/**
 * Arquivo de documentação, cuja mudança inteira cabe numa fase `so_comentario`: markdown, texto e o que mora em `docs/`
 * sem ser código. Pura; o caminho vem do cabeçalho do diff.
 */
export function ehArquivoDeDocumentacao(arquivo: string): boolean {
  const caminho = arquivo.replace(/\\/g, '/').toLowerCase()
  if (/\.(md|markdown|txt|rst|adoc)$/.test(caminho)) return true
  return /(^|\/)docs\//.test(caminho) && !/\.(js|mjs|cjs|ts|tsx|php|py|json|ya?ml|sh)$/.test(caminho)
}

/**
 * Cabeçalhos de bloco do `git diff` que mudam o arquivo sem passar por hunk (modo, rename, binário, arquivo criado
 * ou apagado): numa fase de só-comentário, nenhum deles é aceitável — são tratados como "linha" que não é comentário.
 */
const CABECALHO_QUE_MUDA_ARQUIVO = /^(old mode|new mode|deleted file mode|new file mode|rename from|rename to|copy from|copy to|Binary files|GIT binary patch)/

/** Pura: as linhas `+`/`-` de cada arquivo do diff (e os cabeçalhos que mudam o arquivo), contadas como multiconjunto. */
function linhasDoDiffPorArquivo(diff: string): Map<string, { arquivo: string; linha: string; n: number }> {
  const contagem = new Map<string, { arquivo: string; linha: string; n: number }>()
  const soma = (arquivo: string, linha: string) => {
    const chave = `${arquivo}\u0000${linha}`
    const atual = contagem.get(chave)
    if (atual) atual.n++
    else contagem.set(chave, { arquivo, linha, n: 1 })
  }
  for (const [arquivo, bloco] of blocosPorArquivo(diff || '')) {
    let emHunk = false
    for (const l of bloco.split('\n')) {
      if (l.startsWith('@@')) {
        emHunk = true
        continue
      }
      if (!emHunk) {
        // Antes do primeiro hunk: cabeçalho. `---`/`+++` ali são os nomes dos arquivos, não conteúdo.
        if (CABECALHO_QUE_MUDA_ARQUIVO.test(l)) soma(arquivo, l.replace(/\r$/, ''))
        continue
      }
      if (l.startsWith('+') || l.startsWith('-')) soma(arquivo, l.replace(/\r$/, ''))
    }
  }
  return contagem
}

/**
 * Decisão do Jean (2026-10-24) — a garantia por máquina da fase `so_comentario` (achado do review final que é só
 * comentário errado em código que a própria atividade mudou): o que ela mudou tem de ser SÓ comentário.
 *
 * Pura. `diffAntes` é o `git diff HEAD` (com arquivos novos) tirado ao INICIAR a fase, `diffDepois` o de agora: a fase
 * mudou as linhas `+`/`-` cuja contagem difere entre os dois (inclusive as que ela desfez). Como os dois são relativos
 * ao `HEAD`, o que a atividade já tinha mudado antes da fase se cancela, e uma linha de comentário que a atividade
 * escreveu e a fase só reescreveu aparece como um `-` e um `+` de comentário. Com `diffAntes` vazio, `diffDepois` é
 * tratado como o diff da própria fase. Cada linha mudada, ignorando as em branco, tem de passar em `ehLinhaDeComentario`.
 *
 * Limite conhecido: a conta é por multiconjunto de linhas, então só reordenar linhas de código dentro de uma região que
 * já estava no diff não é visto. O executor de uma fase de comentário não é adversário; o alvo é o erro honesto (mexer
 * numa condição "de passagem").
 */
export function conferirSoComentario(
  diffAntes: string,
  diffDepois: string
): { ok: boolean; ofensoras: LinhaForaDeComentario[]; arquivos: string[] } {
  const antes = linhasDoDiffPorArquivo(diffAntes)
  const depois = linhasDoDiffPorArquivo(diffDepois)
  const ofensoras: LinhaForaDeComentario[] = []
  // 26/10: os arquivos que a fase mudou — `concluir_atividade` os cruza com o arquivo citado pelo achado de comentário.
  const arquivos = new Set<string>()
  for (const chave of new Set([...antes.keys(), ...depois.keys()])) {
    const a = antes.get(chave)
    const d = depois.get(chave)
    if ((a?.n ?? 0) === (d?.n ?? 0)) continue
    const { arquivo, linha } = (d ?? a)!
    arquivos.add(arquivo)
    const meta = CABECALHO_QUE_MUDA_ARQUIVO.test(linha)
    if (!meta && ehLinhaDeComentario(linha.slice(1))) continue
    // G.29 (contrato da arquiteta, fechamento): `so_comentario` cobre "comentário OU documentação em arquivos da
    // atividade". Numa fase assim, prosa de README/markdown não é lógica — recusá-la prendeu a fase 12 da primeira
    // atividade real com agentes (27/10 20:32): a triagem decidiu, e a guarda seguiu recusando.
    if (!meta && ehArquivoDeDocumentacao(arquivo)) continue
    ofensoras.push({ arquivo, linha })
  }
  return { ok: ofensoras.length === 0, ofensoras, arquivos: [...arquivos] }
}

/** O diff de uma fase `so_comentario` ao ser iniciada: guardado em `fases/inicio-fase-<N>.diff`, ponto de comparação de `conferirSoComentario`. */
function nomeInicioFase(numero: number): string {
  return `inicio-fase-${numero}.diff`
}

/** O commit em que o diff de antes da fase `so_comentario` foi medido (ao lado do `inicio-fase-<N>.diff`). */
function nomeInicioFaseHead(numero: number): string {
  return `inicio-fase-${numero}.head`
}

/**
 * O `git diff HEAD` do projeto para conferir uma fase `so_comentario`. Diferente de `gitDiffCompleto` (que devolve
 * vazio quando o git falha), aqui falhar é ERRO: um diff vazio por falha de git faria a conferência passar sem ter
 * olhado nada.
 */
function diffParaConferirFase(opts: OpcoesArquiteta, a: Atividade, ref = 'HEAD'): { ok: true; diff: string } | { ok: false; mensagem: string } {
  try {
    if (ehMultiRepo(opts.projeto)) return { ok: true, diff: diffDoProjeto(opts, a) }
    const r = gitDiffHead(opts.projeto.pasta, undefined, [], ref)
    return r.ok ? { ok: true, diff: r.saida } : { ok: false, mensagem: `git diff falhou: ${r.saida}` }
  } catch (err) {
    return { ok: false, mensagem: String((err as Error)?.message ?? err) }
  }
}

/**
 * Ao iniciar uma fase `so_comentario`: guarda o diff de antes. Só grava se ainda não existe — a 2ª tentativa depois de
 * um "falhou" mantém o ponto de partida da 1ª, para as linhas de código que a tentativa anterior deixou na árvore não
 * virarem "estado de antes" e escaparem da conferência.
 */
function guardarInicioDaFaseSoComentario(opts: OpcoesArquiteta, a: Atividade, numero: number): { ok: boolean; mensagem: string } {
  const pastaFases = join(a.pasta, PASTA_FASES)
  const arquivo = join(pastaFases, nomeInicioFase(numero))
  if (existsSync(arquivo)) return { ok: true, mensagem: '' }
  const d = diffParaConferirFase(opts, a)
  if (!d.ok) return { ok: false, mensagem: `não consegui medir o diff antes da fase ${numero} (${d.mensagem}) — sem ele a plataforma não tem como conferir que só comentário mudou` }
  try {
    mkdirSync(pastaFases, { recursive: true })
    writeFileSync(arquivo, d.diff, 'utf8')
    // 06/11 (segunda atividade teste): o commit de onde o diff de antes foi medido. Se um commit acontecer no meio (o techlead
    // publicou as outras fases), o diff de agora é medido contra ESTE commit, não contra o HEAD novo — senão o código já
    // commitado some do "depois" e a conferência o conta como mudança desta fase (206 linhas, 4 tentativas, 2 triagens).
    const head = ehMultiRepo(opts.projeto) ? null : git(opts.projeto.pasta, ['rev-parse', 'HEAD'])
    if (head?.ok && head.saida.trim()) writeFileSync(join(pastaFases, nomeInicioFaseHead(numero)), head.saida.trim(), 'utf8')
  } catch (err) {
    return { ok: false, mensagem: `não consegui gravar o diff de antes da fase ${numero}: ${String((err as Error)?.message ?? err)}` }
  }
  return { ok: true, mensagem: '' }
}

/** Ao fechar "ok" uma fase `so_comentario`: confere que o diff mudou só em comentário desde o início dela. `mensagem` é a recusa. */
function conferirFaseSoComentarioAoFechar(
  opts: OpcoesArquiteta,
  a: Atividade,
  numero: number
): { ok: boolean; mensagem: string; arquivos?: string[] } {
  const arquivo = join(a.pasta, PASTA_FASES, nomeInicioFase(numero))
  if (!existsSync(arquivo)) {
    return {
      ok: false,
      mensagem: `a fase ${numero} é de só-comentário e não tem o diff de antes (${nomeInicioFase(numero)}): ela precisa ter sido aberta por executar_fase para a plataforma conferir o que mudou. Rode executar_fase ${numero}.`
    }
  }
  let base = 'HEAD'
  try {
    const salvo = readFileSync(join(a.pasta, PASTA_FASES, nomeInicioFaseHead(numero)), 'utf8').trim()
    if (/^[0-9a-f]{7,40}$/.test(salvo)) base = salvo
  } catch {
    // fase aberta antes de 06/11: compara contra o HEAD, como antes
  }
  const agora = diffParaConferirFase(opts, a, base)
  if (!agora.ok) return { ok: false, mensagem: `não consegui medir o diff para conferir a fase ${numero} (${agora.mensagem}) — ela não fecha sem essa conferência.` }
  const r = conferirSoComentario(readFileSync(arquivo, 'utf8'), agora.diff)
  if (r.ok) return { ok: true, mensagem: '', arquivos: r.arquivos }
  const mostradas = r.ofensoras.slice(0, 10).map((o) => `- ${o.arquivo}: ${o.linha.length > 160 ? `${o.linha.slice(0, 160)}…` : o.linha}`)
  const resto = r.ofensoras.length > mostradas.length ? `\n(e mais ${r.ofensoras.length - mostradas.length})` : ''
  return {
    ok: false,
    mensagem:
      `a fase ${numero} é de só-comentário, mas mudou ${r.ofensoras.length} linha(s) que não são comentário — ela não fecha como ok:\n${mostradas.join('\n')}${resto}\n\n` +
      'Mudança de lógica não cabe aqui: desfaça essas linhas e marque a fase de novo (ou marque "falhou" e reexecute só com comentário), e leve a mudança de código para uma atividade nova (registrar_sub_atividade). ' +
      'Se a linha É continuação de um bloco /* ... */, comece-a com `*`.'
  }
}

/**
 * G.27 §3 — os níveis de achado que o contrato do revisor pede em cada
 * linha (`[bloqueia]`/`[corrige]`/`[endurece]`/`[nit]`, `ponte/metodologia.md`,
 * o parágrafo do teto de 1.500 caracteres): `bloqueia` quebra o objetivo da
 * SPEC ou um fluxo comum, perde dado, é inseguro ou contradiz a SPEC/`.IA`;
 * `corrige` é certo mas abaixo do padrão da casa, no que a atividade tocou.
 * Os dois vão (nunca como fase) para UMA atividade nova, depois de uma
 * pergunta ao Jean. `endurece` (2026-10-24) é caso raro — nunca vira fase
 * nem pergunta: a própria ferramenta guarda no backlog da atividade
 * (`AtividadeService.registrarEndurecimento`). `nit` é polimento — idem
 * (`registrarPolimento`). `nota` é linha sem marcador: contexto.
 */
export type GravidadeDeAchado = 'bloqueia' | 'corrige' | 'endurece' | 'nit' | 'nota'

/** Um achado extraído de um review PARCIAL de fundo (G.25 §7) — uma linha de `fases/achados.jsonl`. */
export type AchadoDeFundo = {
  fase: number
  arquivo: string | null
  linha: number | null
  texto: string
  gravidade: GravidadeDeAchado
}

/**
 * G.25 §13 (rodada 4g, item 2) — o veredito de antes desta etapa, e mesmo o
 * de agora quando o revisor devolve a linha vazia de qualquer jeito ("sem
 * achados", "nenhum achado", com ou sem pontuação/plural), sem começar com
 * "- ": nada disso é achado, então nem chega a passar por
 * `classificarGravidadeAchado` — `extrairAchados`, abaixo, descarta ANTES.
 */
const RE_SEM_ACHADOS = /^[*_`\s]*(sem achados?|nenhum achado)\b/i

/**
 * Decisão do Jean (2026-10-25), o contador do review final: o formato que o contrato pede é `- [bloqueia] texto`,
 * mas o revisor escreve do jeito dele. No review final de 22/10 do REIN as linhas vieram `- **[bloqueia]** \`arq:12\` — …`
 * (marcador em negrito), `extrairAchados`/`contarMarcadoresDeNivel` só viam `[bloqueia]` COLADO ao começo da linha,
 * e o evento `review-veredito` saiu com bloqueia: 0 e 19 notas — quando a Arquiteta levou 2 bloqueios ao Jean (as 19
 * eram os 9 achados + as 10 linhas de critério). Agora o marcador vale em qualquer destas formas: `**[bloqueia]**`,
 * `[**bloqueia**]`, `__[bloqueia]__`, `` `[bloqueia]` ``, `[bloqueia]:`, depois do bullet (`-`, `*`, `•`, `1.`, `1)`)
 * ou depois de um trecho de texto curto (`` `a.php:3` — [bloqueia] … ``).
 */
const RE_MARCADOR_DE_NIVEL = /(?:\*{1,2}|_{1,2}|`)?\[\s*(?:\*{1,2}|_{1,2})?(bloqueia|corrige|endurece|nit)(?:\*{1,2}|_{1,2})?\s*\](?:\*{1,2}|_{1,2}|`)?\s*:?\s*/i
/** Quantos caracteres do achado ainda contam como "começo": o marcador depois de um caminho curto vale, citado no meio da prosa não. */
const ALCANCE_DO_MARCADOR = 100
/** Bullet de lista markdown: `- `, `* `, `• `, `+ `, `– `, `1. `, `1) `, `(1) `. Exige espaço depois, para `**negrito**` não ser bullet. */
const RE_BULLET_DE_ACHADO = /^(?:[-*•+–]\s+|\d{1,3}[.)]\s+|\(\d{1,3}\)\s+)/
/** A linha de critério do review final (`- **C3 ATENDIDO** — …`): é o placar da SPEC, não achado nem nota. */
const RE_LINHA_DE_CRITERIO = /^[*_`\s]*C\d+\b[^\n]{0,60}?\b(ATENDIDO|PARCIAL|N[ÃA]O\s+ATENDIDO|N[ÃA]O\s+VERIFICADO|FALHOU)\b/i

/**
 * 15/11 (avaliação de 14/11, item A3): o resultado do revisor TEM a forma de um veredito? Na atividade 2 de 14/11 o hook de parada do
 * repositório bloqueou o fim da sessão e o texto final virou "Não consegui cumprir o hook de parada": gravado como veredito, contou
 * zero achados e a web mostrou "Review final aprovou". Largo de propósito (o contrato pede achados com marcador de nível e a linha
 * "Suíte:", não a palavra "Veredito"): "Veredito" no início de linha ou em negrito, marcador `[bloqueia|corrige|endurece|nit]`, a linha
 * "Suíte:", uma linha de critério ("C3 ATENDIDO") ou "sem/nenhum achado". Gêmea de `temFormaDeVeredito` em ponte/provas-e-conteineres.mjs.
 */
export function temFormaDeVeredito(resultado: string): boolean {
  if (!resultado.trim()) return false
  return (
    /^[\s#>*_-]*veredito\b/im.test(resultado) ||
    /\*\*[^*\n]*veredito[^*\n]*\*\*/i.test(resultado) ||
    /\[(?:bloqueia|corrige|endurece|nit)\]/i.test(resultado) ||
    /^[\s#>*_-]*su[ií]te\s*:/im.test(resultado) ||
    /\b(?:sem|nenhum)\s+achados?\b/i.test(resultado) ||
    resultado.split('\n').some((l) => RE_LINHA_DE_CRITERIO.test(l.replace(/^\s*(?:[-*•+]\s+|\d{1,3}[.)]\s+)/, '')))
  )
}

/**
 * O corpo de uma linha do veredito SE ela é um item de lista (ou uma linha solta que já começa pelo marcador), sem o
 * bullet; `null` quando é prosa. Vazio (`''`) é bullet sem texto — quem chama pula, como sempre.
 */
function corpoDoItemDoVeredito(linhaCrua: string): string | null {
  const linha = linhaCrua.trim()
  const bullet = RE_BULLET_DE_ACHADO.exec(linha)
  if (bullet) return linha.slice(bullet[0].length).trim()
  const solto = RE_MARCADOR_DE_NIVEL.exec(linha)
  return solto && solto.index === 0 ? linha : null
}

/**
 * G.27 §3 — lê o marcador `[bloqueia]`/`[corrige]`/`[nit]` de um
 * achado (o contrato pede que cada linha comece assim; ver `RE_MARCADOR_DE_NIVEL` para o que se tolera) e devolve a
 * gravidade mais o texto SEM o marcador. Sem marcador nenhum — veredito de
 * antes desta etapa, o revisor esqueceu, ou é só contexto/prosa que ele
 * escreveu como "- " por hábito (G.25 §13, achado 2: "Vi: …", "a ordem
 * título→etiquetas bate…", linhas que não são achado nenhum) —, cai na
 * heurística ANTIGA (`crítico`/`bloqueante`/`grave`/`alta` → `bloqueia`,
 * compatibilidade com o campo `gravidade: 'alta'` que existia antes) e, sem
 * nenhuma palavra dessas, a gravidade é `nota` (rodada 4g): NUNCA `bloqueia`
 * por omissão (não inventa gravidade que o revisor não disse), e a partir
 * desta rodada também NUNCA `corrige` por omissão — sem marcador não é uma
 * decisão pendente para a Arquiteta, é contexto (`agruparAchadosPorNivel`
 * trata `nota` à parte, sem levar à Arquiteta).
 */
function classificarGravidadeAchado(corpo: string): { gravidade: GravidadeDeAchado; corpo: string; comMarcador: boolean } {
  const marcador = RE_MARCADOR_DE_NIVEL.exec(corpo)
  if (marcador && marcador.index <= ALCANCE_DO_MARCADOR) {
    let sem = `${corpo.slice(0, marcador.index)}${corpo.slice(marcador.index + marcador[0].length)}`.trim()
    // `**[bloqueia] texto**` (negrito aberto no marcador e fechado no fim): sobraria um `**` solto.
    if ((sem.match(/\*\*/g) ?? []).length % 2 === 1) sem = sem.replace(/\s*\*\*\s*$/, '').replace(/^\*\*\s*/, '')
    return { gravidade: marcador[1].toLowerCase() as GravidadeDeAchado, corpo: sem, comMarcador: true }
  }
  // 08/11 (Laboratório, comando resumo): "C3 ATENDIDO: … o teste "alta 2, media 0, baixa 1"" virou [bloqueia] pela palavra "alta" (a
  // PRIORIDADE das tarefas) e travou o concluir. "alta" sozinha não é mais gravidade: só "gravidade/severidade/prioridade do achado alta".
  const graveNoTextoAntigo = /\b(cr[ií]tico|bloqueante|grave)\b|\b(?:gravidade|severidade)\s*:?\s*alta\b/i.test(corpo)
  return { gravidade: graveNoTextoAntigo ? 'bloqueia' : 'nota', corpo, comMarcador: false }
}

/**
 * Extrai achados de UM veredito de review parcial — heurística simples:
 * linhas que começam com "- " (a lista que o prompt do parcial pede), com
 * `arquivo:linha` quando o texto citar um caminho reconhecível, e a
 * gravidade pelo marcador `[bloqueia]/[corrige]/[nit]` (G.27 §3,
 * `classificarGravidadeAchado`). Sem NENHUMA linha nesse formato, o veredito
 * inteiro vira UM achado só (degrau seguro: nunca perder o que o revisor
 * disse por a heurística não bater no formato) — exceto quando ele já
 * respondeu "sem achados"/"nenhum achado" (`RE_SEM_ACHADOS`, G.25 §13 rodada
 * 4g item 2), que não é achado nenhum: nem a linha "- " isolada, nem o
 * veredito inteiro no fallback.
 */
export function extrairAchados(veredito: string, fase: number): AchadoDeFundo[] {
  const reArquivoLinha = /([\w./-]+\.\w+):(\d+)/
  const achados: AchadoDeFundo[] = []
  // G.25 §13 (rodada 4g, item 2) — precisa distinguir "não achei NENHUMA
  // linha '- '" (aí sim o fallback abaixo entra: veredito em prosa solta)
  // de "achei linha(s) '- ', mas todas eram 'sem achados'/vazias" (aí o
  // fallback NÃO pode reviver o veredito CRU inteiro — incluindo o "- " que
  // acabou de ser descartado — como se fosse achado de novo).
  let houveLinhaDeLista = false
  for (const linhaCrua of veredito.split('\n')) {
    const bruto = corpoDoItemDoVeredito(linhaCrua)
    if (bruto === null) continue
    houveLinhaDeLista = true
    if (!bruto) continue
    const { gravidade, corpo, comMarcador } = classificarGravidadeAchado(bruto)
    if (RE_SEM_ACHADOS.test(corpo)) continue
    if (!comMarcador && RE_LINHA_DE_CRITERIO.test(corpo)) continue
    const m = reArquivoLinha.exec(corpo)
    achados.push({
      fase,
      arquivo: m ? m[1] : null,
      linha: m ? Number(m[2]) : null,
      texto: corpo.slice(0, 500),
      gravidade
    })
  }
  if (!achados.length && !houveLinhaDeLista) {
    const resumo = veredito.trim()
    if (resumo && !RE_SEM_ACHADOS.test(resumo)) {
      const { gravidade, corpo } = classificarGravidadeAchado(resumo)
      if (!RE_SEM_ACHADOS.test(corpo)) {
        achados.push({ fase, arquivo: null, linha: null, texto: corpo.slice(0, 1500), gravidade })
      }
    }
  }
  return achados
}

/**
 * G.25 §14, rodada 4h (item a) — o juiz (`ponte/juiz.mjs`) conta achados a
 * partir do `resumo` do `ferramenta-resultado`, que a ponte trunca em 300
 * caracteres: o veredito real começa por "**Suíte:** … **Por critério** …"
 * e os marcadores `[bloqueia]/[corrige]/[nit]` vêm depois do corte, então o
 * juiz sempre via "0/0/0 achados" (§14, achado 2). Esta função conta no
 * VEREDITO INTEIRO — não no `resumo` truncado — reaproveitando a MESMA
 * heurística linha-a-linha de `extrairAchados`/`classificarGravidadeAchado`
 * (cada linha "- " do veredito, marcador no início ou não; sem marcador é
 * `nota`; "sem achados"/"nenhum achado" não conta). `revisar_mudanca` emite
 * o resultado dela no evento `review-veredito` — só números, nunca o texto
 * do veredito. Pura: só conta, não decide destino nenhum.
 */
export function contarMarcadoresDeNivel(
  veredito: string
): { bloqueia: number; corrige: number; endurece: number; nit: number; nota: number } {
  // `endurece` (2026-10-24) é chave nova: o juiz (`ponte/juiz.mjs`) lê `achados.<nível>` com `paraNumero`, então
  // um evento antigo sem a chave continua valendo zero e um evento novo não quebra quem só conhece as outras.
  const contagem = { bloqueia: 0, corrige: 0, endurece: 0, nit: 0, nota: 0 }
  for (const linhaCrua of veredito.split('\n')) {
    const bruto = corpoDoItemDoVeredito(linhaCrua)
    if (!bruto) continue
    const { gravidade, corpo, comMarcador } = classificarGravidadeAchado(bruto)
    if (RE_SEM_ACHADOS.test(corpo)) continue
    if (!comMarcador && RE_LINHA_DE_CRITERIO.test(corpo)) continue
    contagem[gravidade]++
  }
  return contagem
}

/**
 * G.27 §3 (item 3, "Destino") — agrupa achados por NÍVEL e monta a instrução
 * que `revisar_mudanca` devolve à Arquiteta: quem DECIDE o destino de
 * `bloqueia`/`corrige` continua sendo ela (item 5 da metodologia — "simples"
 * ou não é julgamento, o código só AJUDA agrupando); `nit` e `endurece` já
 * estão resolvidos quando esta função devolve — quem grava é quem a invoca
 * (`AtividadeService.registrarPolimento` e `registrarEndurecimento`), com os
 * arrays `nits` e `endurecimentos` que ela separa.
 * Pura: não grava nada sozinha, só separa TEXTO (para a resposta) de NITS e
 * ENDURECIMENTOS (crus, para quem chamar gravar).
 *
 * Decisão do Jean (2026-10-24), o ponto de parada: `profundidade` é quantas
 * atividades a cadeia "nasceu de" tem ACIMA da ativa (`AtividadeService.profundidadeDaCadeia`).
 * Com 0, a pergunta ao Jean é a de sempre ("Atacar agora" / "Deixar para depois"). Com 1 ou mais, a atividade
 * ativa já nasceu de achado, e a próxima seria a 2ª da cadeia (ou além): a primeira opção, e a recomendada, passa
 * a ser "Parar aqui". O texto da pergunta é FIXO, com rótulos exatos — a Arquiteta não o reescreve, e por isso
 * não dá para ela inventar uma opção que pule hook, teste ou verificação, nem "corrigir antes de fechar esta
 * atividade" (a plataforma não faz isso: achado nunca vira fase).
 */
export function agruparAchadosPorNivel(
  achados: AchadoDeFundo[],
  profundidade = 0
): { instrucao: string; nits: string[]; endurecimentos: string[] } {
  // Decisão 9 do Jean (G29, 27/10): achado cujo arquivo é DOCUMENTAÇÃO vira nota em `para_documentar` (agente de documentação, no concluir_atividade) — não vira fase
  // (techlead e dev não documentam), não vira pendência nem pergunta ao Jean e não pede segunda rodada de review. O achado sem arquivo
  // (`onde` vazio) segue como código: sem saber onde está, a máquina não decide por ela.
  const ehDeDocumentacao = (a: AchadoDeFundo): boolean => !!a.arquivo && ehDocumentacaoDoAgente(a.arquivo)
  const deDocumentacao = achados.filter((a) => (a.gravidade === 'bloqueia' || a.gravidade === 'corrige') && ehDeDocumentacao(a))
  const bloqueiam = achados.filter((a) => a.gravidade === 'bloqueia' && !ehDeDocumentacao(a))
  const corrigem = achados.filter((a) => a.gravidade === 'corrige' && !ehDeDocumentacao(a))
  const endurecem = achados.filter((a) => a.gravidade === 'endurece')
  const nits = achados.filter((a) => a.gravidade === 'nit')
  // G.25 §13 (rodada 4g, item 2) — `nota` é linha sem marcador: contexto do
  // revisor ("Vi: …", "não consegui verificar X"), nunca uma decisão. Não
  // entra em nenhum dos três blocos abaixo, não vai à Arquiteta como algo
  // para decidir — só a CONTAGEM aparece, para ela saber que sobrou algo em
  // achados.jsonl sem ser achado de verdade.
  const notas = achados.filter((a) => a.gravidade === 'nota')
  const blocos: string[] = []
  // Decisão do Jean (2026-10-22): nenhum achado vira fase. Todos vão, com arquivo e linha, para UMA atividade
  // nova vinculada a esta; antes de documentar, uma pergunta ao Jean decide se ela começa agora ou depois.
  if (bloqueiam.length) {
    blocos.push(
      `**[bloqueia] (${bloqueiam.length})** — NÃO vira fase; vai para a atividade dos achados (abaixo), e na pergunta ao Jean diga que há bloqueio:`,
      ...bloqueiam.map((a) => `- ${a.texto}`)
    )
  }
  if (corrigem.length) {
    blocos.push(
      `**[corrige] (${corrigem.length})** — NÃO vira fase; vai para a atividade dos achados (abaixo). NÃO pergunte ao Jean sobre nit nem sobre endurece — eles não entram nesta lista, já foram tratados sozinhos:`,
      ...corrigem.map((a) => `- ${a.texto}`)
    )
  }
  if (deDocumentacao.length) {
    blocos.push(
      `**[bloqueia]/[corrige] de DOCUMENTAÇÃO (${deDocumentacao.length})** — destino: documentação (decisão 9 do Jean): não é do techlead. NÃO vira fase, pendência nem pergunta ao Jean e NÃO pede novo review — ponha em \`para_documentar\` do \`concluir_atividade\`, onde o agente de documentação o trata (\`documentar\` só depois que o Jean devolver o merge apontando erro no documento):`,
      ...deDocumentacao.map((a) => `- ${a.texto}`)
    )
  }
  if (bloqueiam.length || corrigem.length) {
    blocos.push(textoDaPerguntaDosAchados(profundidade, bloqueiam.length > 0))
  }
  if (endurecem.length) {
    blocos.push(
      `**[endurece] (${endurecem.length})** já registrado em REVIEW.md, seção "Endurecimento (para depois)" — caso raro: ` +
        'não vira fase, não vira pergunta e não segura o concluir_atividade. Cite essa contagem no resultado do concluir_atividade.'
    )
  }
  if (nits.length) {
    blocos.push(
      `**[nit] (${nits.length})** já gravado em REVIEW.md, seção "Polimento (nits guardados)" — não vira fase, ` +
        'não vira pergunta, não precisa de nada de você.'
    )
  }
  if (notas.length) {
    blocos.push(
      `${notas.length} nota(s) de contexto dos parciais ficaram em achados.jsonl — linha sem marcador de nível, ` +
        'não é achado; não precisa de nada com elas.'
    )
  }
  return { instrucao: blocos.join('\n\n'), nits: nits.map((a) => a.texto), endurecimentos: endurecem.map((a) => a.texto) }
}

/**
 * Decisão do Jean (2026-10-24) — o texto FIXO da pergunta sobre os achados [bloqueia]/[corrige] do review final,
 * com os rótulos exatos das opções. Mora numa função própria porque dois lugares o usam: a instrução que
 * `revisar_mudanca` devolve (`agruparAchadosPorNivel`) e a recusa do `concluir_atividade` — o mesmo texto nos
 * dois, para a Arquiteta nunca ver duas versões da regra. Em 24/10 a busca de cliente virou sete atividades em
 * cadeia porque cada review final achava mais um caso raro e a pergunta só oferecia "atacar agora" ou "depois".
 *
 * `profundidade` 0: a atividade ativa não nasceu de achado. `profundidade` >= 1: ela já nasceu, e atacar agora
 * seria a 2ª da cadeia ou além — "Parar aqui" vem primeiro e é a recomendada, salvo [bloqueia] que quebre o
 * objetivo da SPEC ou um fluxo comum. "Parar aqui" é registrar_sub_atividade SEM assumir: o achado não se perde,
 * só espera. As duas variantes pedem o "Risco:" de cada achado na pergunta (é o que deixa o Jean decidir pelo
 * dano e pela frequência, não pelo susto do marcador), e proíbem oferecer qualquer saída que pule hook, teste ou
 * verificação.
 */
export function textoDaPerguntaDosAchados(profundidade: number, haBloqueia?: boolean): string {
  // `haBloqueia` ausente = quem chama não sabe (a recusa do `concluir_atividade` só guarda a contagem dos abertos): a frase não afirma nada.
  const aviso = haBloqueia === undefined ? '' : haBloqueia ? ' — há [bloqueia] aqui' : ' — não há [bloqueia] aqui'
  const regrasComuns =
    'Liste cada achado na pergunta, com o "Risco:" dele. Nunca ofereça "corrigir antes de fechar esta atividade" ' +
    '(a plataforma não faz isso: achado não vira fase) nem qualquer opção que pule hook, teste ou verificação.'
  // Decisão do Jean (2026-10-24): a única exceção à regra de que achado não vira fase. Um comentário errado no código
  // que a própria atividade mudou ("fase 1 desta atividade") gerou uma atividade inteira (gate, review, merge) por uma
  // linha. A fase `so_comentario` é conferida por máquina ao fechar (`conferirSoComentario`), então a palavra da
  // Arquiteta sobre "é só comentário" não é o que segura; se ela errar, a fase não fecha e a regra de baixo vale.
  const excecaoSoComentario =
    '**Exceção — achado só de comentário:** se TODOS os achados [corrige] forem só de comentário em CÓDIGO, em arquivos que a própria atividade mudou, ' +
    'corrija com UMA fase `so_comentario` por `acrescentar_fase`, ANTES de concluir, sem perguntar ao Jean e sem novo review (achado de DOCUMENTAÇÃO não entra aqui: vira nota em `para_documentar`, sem fase). ' +
    'A plataforma confere no fechamento que só comentário mudou e dá baixa SOZINHA nos achados de comentário dos arquivos que a fase mudou (nada de sub-atividade para eles); ' +
    'o que não for só comentário segue a regra abaixo (atividade nova). Achado de outro tipo que você JÁ resolveu aqui (medição registrada em `provas/`, por exemplo) ' +
    'vai em `achados_resolvidos` do `concluir_atividade`, com o `como` — sem atividade nova.\n\n'
  if (profundidade >= 1) {
    return (
      excecaoSoComentario +
      '**O que fazer com eles, antes de documentar:** UMA `perguntar_ao_jean`. A pergunta diz ' +
      `"Esta cadeia já tem ${profundidade === 1 ? '1 atividade nascida' : `${profundidade} atividades nascidas`} de achado" e as opções são, nesta ordem: ` +
      '"Parar aqui" (a primeira e a recomendada, a menos que haja [bloqueia] que quebre o objetivo da SPEC ou um fluxo comum — ' +
      `${haBloqueia ? 'há [bloqueia] aqui: confira se é esse o caso antes de recomendar' : haBloqueia === false ? 'não há [bloqueia] aqui' : 'confira se algum é esse o caso'}) e "Atacar agora". ` +
      `${regrasComuns} ` +
      'Nos dois casos, `registrar_sub_atividade` UMA vez, com todos os achados (arquivo:linha e Risco) no objetivo — ela nasce vinculada a esta ("nasceu de"). ' +
      '"Parar aqui" é só isso: registrar, SEM assumir (fica registrada para depois). Depois documente e conclua esta atividade; se o Jean escolheu "Atacar agora", ao concluir chame `assumir_atividade` com o slug dela.'
    )
  }
  return (
    excecaoSoComentario +
    '**O que fazer com eles, antes de documentar:** UMA `perguntar_ao_jean`, com as opções "Atacar agora" ' +
    `(recomendada só se houver [bloqueia]${aviso}) e "Deixar para depois". ${regrasComuns} ` +
    'Nos dois casos, `registrar_sub_atividade` UMA vez, com todos os achados (arquivo:linha e Risco) no objetivo — ela nasce vinculada a esta ("nasceu de"). ' +
    'Depois documente e conclua esta atividade; se o Jean escolheu "Atacar agora", ao concluir chame `assumir_atividade` com o slug dela.'
  )
}

/** A assinatura de `rodarExecutor` — exportada só para o teste seco injetar um dublê em `criarRevisorDeFundo`. */
export type RodarExecutorFn = typeof rodarExecutor

/**
 * G.25 §9 (R4d, item 7) — o desfecho de UMA fase para o revisor de fundo,
 * usado por `podeSintetizarFinal` para decidir se o PRÓXIMO final pode virar
 * síntese em vez de abrir uma sessão Opus nova: `'concluido'` (o parcial
 * rodou e gravou `review-N.md`) e `'sem-mudanca'` (a fase não tocou código,
 * nada para revisar) contam como cobertas; `'erro'` (a sessão do revisor
 * caiu) e `'coberto'` (cancelada por um final ANTERIOR — nunca chegou a
 * rodar) NÃO contam, porque nenhum julgamento de verdade foi feito.
 * `'pendente'` (G.25 §13, rodada 4g item 1) — fase marcada "ok" desde o
 * último final, mas cujo parcial ainda está na FILA ou EM ANDAMENTO: o §13
 * achou a síntese disparando com o parcial da fase 7 ainda rodando, porque
 * `resultadoDesdeUltimoFinal` só ganhava uma entrada quando o parcial
 * TERMINAVA — fase em andamento ficava fora do Map, e `[].every(...)` dava
 * `true` por vacuidade. `'pendente'` fecha esse buraco: também NÃO conta
 * como coberta.
 */
export type ResultadoFaseDeFundo = 'concluido' | 'sem-mudanca' | 'erro' | 'coberto' | 'pendente'

export type RevisorDeFundo = {
  /** Chamado por `marcar_fase` (fire-and-forget, SEM await) quando uma fase fecha "ok". */
  aoFaseOk: (numero: number) => void
  /**
   * Chamado por `revisar_mudanca` tipo "final": CANCELA os parciais que
   * ainda não começaram (emite `review-fundo { fase, estado: 'coberto' }`
   * para cada um — o final cobre o diff deles de qualquer jeito) e espera,
   * com teto, só pelo único que já estava rodando. Devolve `false` quando
   * esse único parcial em andamento não terminou dentro do teto.
   */
  aguardarPendentes: (timeoutMs?: number) => Promise<boolean>
  /**
   * G.25 §9 (R4d, item 7) — o resultado de cada fase desde o último final,
   * mais se alguma delas tem achado de gravidade alta na fila: a
   * matéria-prima de `podeSintetizarFinal`. G.25 §13 (rodada 4g, item 3):
   * `numeros` expõe os NÚMEROS de fase, na mesma ordem de `resultados`
   * (`resultados[i]` é o desfecho de `numeros[i]`) — é o conjunto que a
   * síntese usa para filtrar `achados.jsonl` (`lerAchadosDeFundo`) só pelas
   * fases desde o último final, e para achar quais delas ficaram
   * `'pendente'`.
   */
  estadoDesdeUltimoFinal: () => {
    resultados: ResultadoFaseDeFundo[]
    achadosAltaGravidade: boolean
    numeros: number[]
  }
  /** Chamado por `revisar_mudanca` DEPOIS de qualquer final (síntese ou sessão Opus de verdade) — reseta a fronteira para a PRÓXIMA checagem de `estadoDesdeUltimoFinal`. */
  marcarFinalConcluido: () => void
}

/**
 * G.25 §9 (R4d, item 7) — puro: dado o resultado de cada fase desde o
 * último final e se há achado de gravidade ALTA na fila, decide se o
 * PRÓXIMO final pode virar SÍNTESE (sem abrir sessão Opus nova) em vez do
 * review de verdade. Achado do ctrle2 (2026-09-14): 2 fases → final → achado
 * de doc → fase de 1 linha → final INTEIRO de novo — 3 finais, US$ 7,70 por
 * uma linha na tela. Só pode sintetizar quando TODA fase desde o último
 * final já foi coberta por um parcial de verdade (`'concluido'`/
 * `'sem-mudanca'`) e nenhuma tem achado de gravidade alta pendente — uma
 * fase com erro, ainda em andamento ou na fila (`'pendente'`, G.25 §13
 * rodada 4g), ou cancelada (`'coberto'`, por um final anterior que não
 * chegou a rodar o parcial) bloqueia a síntese, e "nenhuma fase desde o
 * último final" (lista vazia) também sintetiza — não há nada novo para
 * revisar de verdade.
 */
export function podeSintetizarFinal(resultados: ResultadoFaseDeFundo[], achadosAltaGravidade: boolean): boolean {
  if (achadosAltaGravidade) return false
  return resultados.every((r) => r === 'concluido' || r === 'sem-mudanca')
}

/**
 * G.27 §1 — a RÉGUA DE PARADA que completa `podeSintetizarFinal`: a 4b já faz
 * o SEGUNDO final virar síntese quando os parciais cobrem tudo e não há
 * achado grave pendente. Esta função cobre o que faltava — depois de uma
 * fase que NASCEU de achado de review (uma fase com `acrescentadaEm`
 * POSTERIOR ao primeiro review final desta atividade), NUNCA há um TERCEIRO
 * review final com sessão Opus: o terceiro em diante é SEMPRE síntese, mesmo
 * com achado de gravidade `bloqueia` novo na fila (esse achado vai ao Jean
 * pela pergunta do G.23, não a mais um review — item 5 da metodologia).
 *
 * Pura: `totalReviewsFinaisAntes` é quantos finais (reais OU síntese; os dois
 * contam — `registrarReview('final', ...)` incrementa os dois casos igual)
 * já rodaram nesta atividade ANTES desta chamada — a que está prestes a
 * rodar seria a `totalReviewsFinaisAntes + 1`-ésima, e o alvo é bloquear a
 * partir da TERCEIRA (ou seja, quando já houve 2 antes desta). Sem primeiro
 * final gravado (`primeiroReviewFinalEm` ausente), ou sem nenhuma fase
 * nascida depois dele, a régua não se aplica — quem decide continua sendo
 * `podeSintetizarFinal`.
 */
export function deveForcarSinteseNoTerceiroFinal(
  totalReviewsFinaisAntes: number,
  primeiroReviewFinalEm: string | undefined,
  fases: Array<Pick<Fase, 'acrescentadaEm' | 'documentacao' | 'so_comentario'>>
): boolean {
  if (totalReviewsFinaisAntes < 2) return false
  if (!primeiroReviewFinalEm) return false
  // Idem para a fase `so_comentario` (decisão do Jean, 2026-10-24): é o ajuste de comentário que o próprio review final
  // apontou, conferido por máquina no fechamento (`conferirSoComentario`) — não muda lógica, então não há o que
  // revisar de novo e ela também não conta como cadeia de achados.
  // Decisão do Jean (2026-10-24): fase de DOCUMENTAÇÃO acrescentada depois do final é a etapa Documentar, que vem
  // depois do review final por desenho — não nasceu de achado, então não conta como evidência de cadeia de
  // achados e não aciona a régua (nem reabre review nenhum: nada exige um final novo por causa dela).
  return fases.some((f) => f.documentacao !== true && f.so_comentario !== true && f.acrescentadaEm && f.acrescentadaEm > primeiroReviewFinalEm)
}

/**
 * G.25 §7 — o REVISOR DE FASE EM SEGUNDO PLANO, disparado por `marcar_fase`
 * a cada fase que fecha "ok", em paralelo com a fase seguinte.
 *
 * Molde de `ponte/historiador.mjs`: fila de UM POR VEZ (nunca duas sessões
 * de review ao mesmo tempo, nunca duas escritas pisando o mesmo
 * `achados.jsonl`), erro NUNCA derruba a atividade (`review-fundo-erro`,
 * sem o texto que estava sendo revisado — a mesma régua de privacidade do
 * historiador).
 *
 * `rodar` é injetável só para o teste seco (`scripts/testar-review-fundo.mjs`)
 * — produção sempre passa `rodarExecutor` (o parâmetro default).
 */
export function criarRevisorDeFundo(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  rodar: RodarExecutorFn = rodarExecutor
): RevisorDeFundo {
  /**
   * G.25 §9 (R4d, item 4) — fila EXPLÍCITA (não mais uma promise encadeada):
   * precisa dar para CANCELAR o que ainda não começou quando o final chega
   * (`aguardarPendentes`, abaixo). Fases aqui ainda não têm sessão de
   * revisor aberta — no máximo UMA fase roda por vez (`emAndamento`), mesma
   * garantia serial de antes.
   */
  const filaDeEspera: number[] = []
  let emAndamento: { numero: number; promessa: Promise<void> } | null = null
  /** G.25 §9 (R4d, item 7): o desfecho de cada fase desde o último final — ver `estadoDesdeUltimoFinal`/`marcarFinalConcluido`. */
  const resultadoDesdeUltimoFinal = new Map<number, ResultadoFaseDeFundo>()
  /**
   * G.25 §13 (rodada 4g, item 1b) — toda fase que `aoFaseOk` recebeu desde o
   * último final, na ORDEM em que fechou "ok" — o conjunto que
   * `estadoDesdeUltimoFinal` percorre para montar `resultados`/`numeros`.
   * Uma fase entra aqui na hora de `aoFaseOk` (antes até de entrar na fila),
   * e só sai em `marcarFinalConcluido`; enquanto `resultadoDesdeUltimoFinal`
   * não tiver uma entrada para ela (fila, em andamento, ou — degrau de
   * segurança — o processamento nem chegou a gravar o resultado),
   * `estadoDesdeUltimoFinal` a lê como `'pendente'`.
   */
  const fasesDesdeUltimoFinal: number[] = []

  function processarProximoDaFila(): void {
    if (emAndamento) return
    const numero = filaDeEspera.shift()
    if (numero === undefined) return
    const promessa = processarFase(numero)
      .then((resultado) => {
        resultadoDesdeUltimoFinal.set(numero, resultado)
      })
      .catch(() => {
        resultadoDesdeUltimoFinal.set(numero, 'erro')
      })
      .finally(() => {
        emAndamento = null
        processarProximoDaFila()
      })
    emAndamento = { numero, promessa }
  }

  async function processarFase(numero: number): Promise<ResultadoFaseDeFundo> {
    const a = atividades.obterAtiva()
    if (!a) return 'erro'
    const pastaFases = join(a.pasta, PASTA_FASES)
    // G.25 §13 (rodada 4g, item 4) — o snapshot `fase-<numero>.diff` já foi
    // GRAVADO por `aoFaseOk`, na hora em que a fase fechou "ok" (não mais
    // aqui, quando a fila serial finalmente tira este número dela — a
    // medição do §13 achou "fase-2.diff" gravado 90s depois do
    // `marcar_fase`, com o diff da fase 4 já dentro, porque o revisor
    // anterior ainda estava rodando). Sem o arquivo — `aoFaseOk` não
    // conseguiu gravar, ou não havia atividade ativa naquela hora — é o
    // MESMO degrau seguro de sempre: este parcial vira `'erro'`, nunca
    // derruba a fase (que já fechou "ok" de verdade em `marcar_fase`).
    let diffAtual: string
    try {
      diffAtual = readFileSync(join(pastaFases, nomeDiffFase(numero)), 'utf8')
    } catch {
      return 'erro'
    }
    const anteriores = numerosComSnapshot(pastaFases).filter((n) => n !== numero)
    const ultimoAnterior = anteriores[anteriores.length - 1]
    let diffAnterior = ''
    if (ultimoAnterior !== undefined) {
      try {
        diffAnterior = readFileSync(join(pastaFases, nomeDiffFase(ultimoAnterior)), 'utf8')
      } catch {
        diffAnterior = ''
      }
    }
    const tocados = arquivosTocadosEntreSnapshots(diffAnterior, diffAtual)
    // Nada de código mudou nesta fase (ex.: ela só leu/observou, ou o diff é
    // idêntico ao snapshot anterior) — não gasta uma sessão de revisor à toa.
    if (!tocados.length) return 'sem-mudanca'

    // G.25 §15 item 2 (rodada 4i, item a): antes daqui o PEDIDO ao revisor
    // levava `diffAtual` inteiro — o ACUMULADO desde o início da atividade —
    // e só dizia "foque nestes arquivos". Na fase 5 do §15 (456 linhas
    // acumuladas) o parcial levou 159s, além da espera de 90s. O diff
    // acumulado inteiro não muda o resultado (o revisor ia ignorar o que já
    // não está em `tocados` mesmo lendo), só o tempo — então o pedido passa
    // a levar SÓ os blocos `diff --git a/X b/X …` de `diffAtual` cujo
    // arquivo está em `tocados` (`blocosPorArquivo`, o mesmo helper puro que
    // `arquivosTocadosEntreSnapshots`, acima, já usa — não duplicado aqui).
    // O snapshot gravado em `fases/fase-N.diff` continua o ACUMULADO: só o
    // PEDIDO fica enxuto, `deltaDesdeUltimoParcial`/`numerosComSnapshot`
    // continuam lendo o arquivo cheio.
    const blocosAtual = blocosPorArquivo(diffAtual)
    const diffDaFase = tocados
      .map((caminho) => blocosAtual.get(caminho))
      .filter((bloco): bloco is string => Boolean(bloco))
      .join('')

    opts.emitir({ event: 'review-fundo', fase: numero, estado: 'iniciado' })
    try {
      const pedido = [
        'Revise, EM SEGUNDO PLANO, a mudança de UMA fase de uma atividade de código — isto roda em PARALELO com a fase seguinte, então seja objetivo e direto.',
        '',
        `**Arquivos que mudaram nesta fase (desde o marco anterior):** ${tocados.map((c) => `\`${c}\``).join(', ')}.`,
        '',
        'O diff abaixo é SÓ dos arquivos que esta fase tocou — o resto do trabalho já foi ou será revisado em outra passada.',
        '',
        // docs/PLANO-IA-ENXUTA.md (decisão do Jean, 2026-10-19): o review por fase
        // é SÓ técnico — o checklist completo da casa custou US$ 13 em dois reviews
        // de fundo na terceira rodada da atividade da versão. O resto é do final.
        'Este review é SÓ TÉCNICO e SÓ sobre este diff: sintaxe, se o código segue o padrão do projeto (o `CLAUDE.md` e a skill `skills/dev-*/SKILL.md` do repositório), legibilidade e erro técnico evidente. NÃO rode testes (o teste da fase já rodou), NÃO aplique o checklist completo do code review da casa, NÃO confira regra de negócio, tela ou conferência visual, e NÃO leia além do necessário para entender o trecho — isso tudo é do review final.',
        '',
        '```diff',
        diffDaFase.slice(0, 60_000),
        '```',
        '',
        'Devolva os achados como uma lista, um por linha, começando com "- " seguido do marcador de nível (abaixo) e citando "arquivo:linha" quando houver um lugar exato para apontar. Sem achado nenhum, responda só "sem achados".',
        '',
        // G.27 §3 (item 1) — a mesma frase do pedido de `revisar_mudanca`,
        // repetida aqui (constante `FRASE_NIVEIS_DE_ACHADO`): é dela que
        // `extrairAchados`/`classificarGravidadeAchado` leem `gravidade`.
        FRASE_NIVEIS_DE_ACHADO,
        '',
        // G.25 §13 (rodada 4g, item 2) — achado do §13: linhas de contexto
        // ("Vi: …", "não consegui verificar X") viravam achado `[corrige]`
        // por omissão de marcador. Diz ANTES do revisor escrever, não só
        // depois de classificar em silêncio.
        'Linha sem marcador de nível é DESCARTADA — contexto, o que você leu e o que não conseguiu verificar não ' +
          'são achados; se quiser registrar isso, não comece a linha com "- ".',
        '',
        // G.25 §9 (R4d, item 5) — repete o teto do contrato do revisor
        // (`metodologia.md`) aqui: este parcial nem sempre lê o contrato de
        // novo (sessão nova, mas o mesmo `opts.contratoRevisor` de sempre já
        // carrega o teto — esta frase é reforço no PEDIDO em si, para não
        // depender só de o modelo ter absorvido o contrato inteiro).
        'Veredito até 1.500 caracteres: achados em lista, arquivo:linha — o que está errado — por que importa. Sem narrar como revisou, sem repetir o diff.'
      ].join('\n')
      // Fase 4 do plano multi-repo: o revisor de fundo roda dentro do
      // repositório da fase, com a base e os comandos de teste dele.
      const repoDaFase = ehMultiRepo(opts.projeto) ? repositorioPorNome(opts.projeto, a.fases.find((f) => f.numero === numero)?.repositorio) : null
      const comandosDeTeste = comandosDeTesteDaAtividade(opts, atividades, repoDaFase?.pasta)
      const pedidoFinal = repoDaFase
        ? `${pedido}\n\nEste projeto tem vários repositórios: os caminhos do diff começam pelo nome do repositório (\`${repoDaFase.nome}/…\`). Você está dentro de \`${repoDaFase.nome}\` (\`${repoDaFase.pasta}\`) — leia os arquivos sem esse prefixo.`
        : pedido
      const r = await rodar(
        opts,
        pedidoFinal,
        opts.contratoRevisor,
        MODELO_REVISOR_FUNDO,
        // Sessão NOVA, sempre — mesmo motivo do review final: quem escreveu
        // o código não pode ser quem o julga.
        null,
        true,
        // `revisorFundo: true` (G.25 §9, R4d) — etiqueta o eco desta sessão
        // para `ouvinteGeral` (`ponte-arquiteta.mjs`) não confundir o
        // `fase-fim` de um parcial de fundo com o do review final: os dois
        // chegam sem `fase` (nenhum dos dois é uma fase do plano).
        { revisorFundo: true, ...(repoDaFase ? { cwd: repoDaFase.pasta } : {}) },
        repoDaFase ? baseDoRepositorio(a, repoDaFase) : branchBaseDaAtividade(opts, a),
        comandosDeTeste
      )
      atividades.somarCusto(r.custoUsd)
      try {
        writeFileSync(join(pastaFases, nomeReviewFase(numero)), r.resultado, 'utf8')
        const achados = extrairAchados(r.resultado, numero)
        if (achados.length) {
          appendFileSync(
            join(pastaFases, ARQUIVO_ACHADOS_FUNDO),
            `${achados.map((ac) => JSON.stringify(ac)).join('\n')}\n`,
            'utf8'
          )
        }
      } catch {
        // Gravar é conveniência — o review já rodou e já custou o que custou; erro de disco aqui não é falha do review em si.
      }
      opts.emitir({ event: 'review-fundo', fase: numero, estado: 'concluido' })
      return 'concluido'
    } catch (err) {
      // "sem texto" (mesma régua do historiador, G.25 §8): só o marco, nunca o conteúdo que estava sendo revisado.
      void err
      opts.emitir({ event: 'review-fundo-erro' })
      opts.emitir({ event: 'review-fundo', fase: numero, estado: 'erro' })
      return 'erro'
    }
  }

  return {
    aoFaseOk(numero: number) {
      // G.25 §13 (rodada 4g, item 1b): entra no conjunto "desde o último
      // final" AQUI, antes até de entrar na fila — é o que faz
      // `estadoDesdeUltimoFinal` enxergar esta fase como `'pendente'` (não
      // "não existe") enquanto o parcial dela não terminar.
      fasesDesdeUltimoFinal.push(numero)
      // G.25 §13 (rodada 4g, item 4): o snapshot `fase-<numero>.diff` sai
      // AQUI, síncrono, na hora em que a fase fecha "ok" — não mais quando a
      // fila (serial, atrasada pelo review anterior) finalmente tira este
      // número dela. A medição do §13 achou o rótulo MENTINDO: "fase-2.diff"
      // gravado ~90s depois do `marcar_fase`, já com o diff da fase 4 dentro
      // porque o revisor da fase 2 ainda não tinha começado. `processarFase`
      // (acima) só LÊ o arquivo que este bloco grava. Nunca lança — sem
      // atividade ativa, ou erro de disco, o arquivo simplesmente não existe
      // e `processarFase` degrada para `'erro'` sozinho (o mesmo degrau
      // seguro de sempre: a fase real, já fechada em `marcar_fase`, nunca é
      // afetada por isto).
      try {
        const a = atividades.obterAtiva()
        if (a) {
          const pastaFases = join(a.pasta, PASTA_FASES)
          mkdirSync(pastaFases, { recursive: true })
          writeFileSync(join(pastaFases, nomeDiffFase(numero)), diffDoProjeto(opts, a), 'utf8')
        }
      } catch (err) {
        // Degrau seguro — ver o comentário acima: `processarFase` cobre a ausência do arquivo.
        // Num projeto multi o git falhar não fica calado (fase 4 do plano).
        if (ehMultiRepo(opts.projeto)) {
          opts.emitir({ event: 'aviso', tipo: 'snapshot-falhou', texto: `não consegui gravar o diff da fase ${numero}: ${String((err as Error)?.message ?? err)}` })
        }
      }
      filaDeEspera.push(numero)
      processarProximoDaFila()
    },
    async aguardarPendentes(timeoutMs = TIMEOUT_ESPERA_PARCIAIS_MS): Promise<boolean> {
      // G.25 §9 (R4d, item 4): cancela tudo que ainda não começou — o final
      // cobre o diff delas de qualquer jeito (`deltaDesdeUltimoParcial`,
      // chamado por `revisar_mudanca`). `splice` esvazia o array na hora,
      // então uma fase que chegar DEPOIS deste ponto (não deveria — o final
      // roda depois de todas as fases marcarem "ok" — mas por segurança)
      // não é afetada.
      for (const numero of filaDeEspera.splice(0, filaDeEspera.length)) {
        resultadoDesdeUltimoFinal.set(numero, 'coberto')
        opts.emitir({ event: 'review-fundo', fase: numero, estado: 'coberto' })
      }
      if (!emAndamento) return true
      // Só o ÚNICO parcial que já estava rodando (a fila é serial — nunca
      // mais que um) — teto (`TIMEOUT_ESPERA_PARCIAIS_MS`, 90s desde a
      // rodada 4h, G.25 §14): o que não terminar dentro dele entra no
      // pedido do final como "parcial pendente, não sintetizado"
      // (`revisar_mudanca`, mais abaixo).
      // 10/11: o relógio do teto é desligado quando o parcial termina antes (pendente, segurava o processo até o fim do teto).
      let relogio: ReturnType<typeof setTimeout> | undefined
      return Promise.race([
        emAndamento.promessa.then(() => true).catch(() => true),
        new Promise<boolean>((resolve) => {
          relogio = setTimeout(() => resolve(false), timeoutMs)
        })
      ]).finally(() => clearTimeout(relogio))
    },
    estadoDesdeUltimoFinal() {
      // G.25 §13 (rodada 4g, item 1a/1b): percorre `fasesDesdeUltimoFinal`
      // (toda fase que fechou "ok" desde o último final — fila, em
      // andamento, ou já concluída), não `resultadoDesdeUltimoFinal.keys()`
      // (só as que JÁ terminaram): é essa troca que faz uma fase em
      // andamento ou ainda na fila virar `'pendente'` em vez de sumir da
      // lista (`[].every(...) === true` era o defeito do §13).
      const numeros = [...fasesDesdeUltimoFinal]
      const resultados = numeros.map((numero) => resultadoDesdeUltimoFinal.get(numero) ?? 'pendente')
      const a = atividades.obterAtiva()
      const numerosSet = new Set(numeros)
      const achadosAltaGravidade = a
        ? itensDeAchadosDeFundo(a.pasta).some((ac) => numerosSet.has(ac.fase) && ac.gravidade === 'bloqueia')
        : false
      return { resultados, achadosAltaGravidade, numeros }
    },
    marcarFinalConcluido() {
      resultadoDesdeUltimoFinal.clear()
      fasesDesdeUltimoFinal.length = 0
    }
  }
}

/**
 * `fases/achados.jsonl` PARSEADO (uma linha por achado de review parcial) —
 * extraído de `lerAchadosDeFundo` (G.25 §9, R4d) para `estadoDesdeUltimoFinal`
 * (`criarRevisorDeFundo`, abaixo) também usar: ela precisa saber se há
 * achado de gravidade ALTA, não só o texto formatado. `[]` sem arquivo ou em
 * qualquer falha de leitura/parse — mesmo degrau seguro de sempre.
 */
function itensDeAchadosDeFundo(pastaAtividade: string): AchadoDeFundo[] {
  const caminho = join(pastaAtividade, PASTA_FASES, ARQUIVO_ACHADOS_FUNDO)
  if (!existsSync(caminho)) return []
  let conteudo: string
  try {
    conteudo = readFileSync(caminho, 'utf8')
  } catch {
    return []
  }
  return conteudo
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l) as AchadoDeFundo
      } catch {
        return null
      }
    })
    // G.29: o arquivo é COMPARTILHADO com a fila de achados da triagem (`agentes/estado.ts`: { id, origem, nivel, oQue, onde,
    // destino }, sem `texto` nem `gravidade`). Uma linha dessas não é achado de review parcial e não pode entrar no pedido do
    // revisor nem na síntese ("(fase 2) undefined"): só entra a que tem o formato do revisor de fundo.
    .filter((x): x is AchadoDeFundo => x !== null && typeof x.texto === 'string')
}

/**
 * O conteúdo de `fases/achados.jsonl`, formatado para o review FINAL: cada
 * linha do arquivo é um achado de um review PARCIAL — o final recebe a
 * lista pronta em vez de reler o diff inteiro (síntese, não releitura —
 * G.25 §7). `''` quando não há arquivo (nenhuma fase gerou
 * review parcial, ou nenhuma teve achado) — o review final se comporta como
 * antes desta rodada.
 *
 * `fases` (G.25 §13, rodada 4g item 3) — opcional: quando presente, filtra
 * só os achados das fases NESSE conjunto (o `numeros` de
 * `estadoDesdeUltimoFinal`) antes de formatar. O §13 achou a SÍNTESE
 * reapresentando achado de fases já julgadas num final anterior — o arquivo
 * inteiro é lido de novo a cada final, e sem filtro os achados das fases 1–3
 * (já cobertas pelo primeiro final) reapareciam no segundo. SEM este
 * parâmetro, comportamento antigo: todos os achados do arquivo — é o que o
 * review final DE VERDADE (sessão Opus, não síntese) continua usando, de
 * propósito (ele relê tudo, a síntese é que precisa do delta).
 */
export function lerAchadosDeFundo(pastaAtividade: string, fases?: Set<number>): string {
  const todos = itensDeAchadosDeFundo(pastaAtividade)
  const itens = fases ? todos.filter((ac) => fases.has(ac.fase)) : todos
  if (!itens.length) return ''
  return itens
    .map(
      (ac) =>
        `- (fase ${ac.fase}${ac.arquivo ? `, ${ac.arquivo}${ac.linha ? `:${ac.linha}` : ''}` : ''}) ${ac.texto}`
    )
    .join('\n')
}

/**
 * O delta desde o último review parcial — os arquivos que mudaram DEPOIS do
 * último snapshot em `fases/`, para o review final revisar por inteiro só o
 * que ainda não passou por uma passada parcial. `null` sem snapshot nenhum
 * (nenhuma fase rodou revisão de fundo ainda nesta atividade) — o final se
 * comporta como sempre, sem essa instrução extra.
 */
export function deltaDesdeUltimoParcial(
  pastaAtividade: string,
  pastaProjeto: string,
  /** O diff atual já calculado (num projeto multi, `diffDoProjeto`); sem ele, o `git diff` da pasta. */
  diffAtualPronto?: string
): { ultimoNumero: number; arquivos: string[] } | null {
  const pastaFases = join(pastaAtividade, PASTA_FASES)
  const numeros = numerosComSnapshot(pastaFases)
  if (!numeros.length) return null
  const ultimoNumero = numeros[numeros.length - 1]
  let diffAnterior: string
  try {
    diffAnterior = readFileSync(join(pastaFases, nomeDiffFase(ultimoNumero)), 'utf8')
  } catch {
    return null
  }
  const diffAtual = diffAtualPronto ?? gitDiffCompleto(pastaProjeto)
  return { ultimoNumero, arquivos: arquivosTocadosEntreSnapshots(diffAnterior, diffAtual) }
}

/**
 * O bloco de ambiente/branch/base que `estado_da_atividade` e
 * `concluir_atividade` mostram IGUAL — extraído para não haver dois textos
 * que podem divergir (§0.3.2). Vazio quando a atividade não tem `ambiente`.
 */
/**
 * docs/PLANO-IA-ENXUTA.md (2026-10-19): o que a `.IA` protege do executor — a
 * `docs/.IA` (e a `.IA` antiga na raiz), o `CLAUDE.md` e o `AGENTS.md` de cada
 * pasta do projeto (a do projeto e a de cada repositório). Só a fase de
 * documentação escreve ali; as partes locais (`environment/`, `state/`,
 * `rascunho/`) o envelope continua deixando.
 */
/** As ADRs que já existem — nas duas bases: `docs/.IA/decisoes` e `docs/decisoes` (a base da verdade). */
const NOME_DE_ADR = /^\d{4}-\d{2}-\d{2}-.+\.md$/

function adrsExistentes(opts: OpcoesArquiteta): string[] {
  const pastas = [opts.projeto.pasta, ...(opts.projeto.repositorios ?? []).map((r) => r.pasta)]
  return [...new Set(pastas)].flatMap((p) =>
    [join(p, 'docs', '.IA', 'decisoes'), join(p, 'docs', 'decisoes')].flatMap((dir) => {
      try {
        // Só o nome de ADR (`AAAA-MM-DD-titulo.md`, padrao-ia §7): o `docs/decisoes/` do Ctrle7Api
        // também guarda documentos longos de decisão (produto.md, integracao.md…) que não são ADR
        // e se editam — a fase 2 da migração das duas bases parou neles (2026-10-20).
        return readdirSync(dir).filter((n) => NOME_DE_ADR.test(n)).map((n) => join(dir, n))
      } catch {
        return []
      }
    })
  )
}

/**
 * O repositório aderiu às duas bases (padrao-ia, 2026-10-19): `docs/` inteiro é
 * documentação (a base da verdade fora da `.IA`). O sinal é o próprio hook dele,
 * que barra as sessões interativas; sem o hook, só a `.IA` é protegida — outros
 * projetos podem ter um `docs/` comum (site, conteúdo) que uma fase escreve.
 */
function temDuasBases(pasta: string): boolean {
  return existsSync(join(pasta, '.claude', 'hooks', 'docs-protegidos.sh'))
}

/** Só a base de conhecimento (sem o `docs/` da verdade), para a documentação que escreve a verdade e não pode tocar a `.IA`. */
function caminhosSoDaIA(opts: OpcoesArquiteta): string[] {
  const pastas = [opts.projeto.pasta, ...(opts.projeto.repositorios ?? []).map((r) => r.pasta)]
  return [...new Set(pastas)].flatMap((p) => [join(p, 'docs', '.IA'), join(p, '.IA'), join(p, 'CLAUDE.md'), join(p, 'AGENTS.md')])
}

function caminhosDaIA(opts: OpcoesArquiteta): string[] {
  const pastas = [opts.projeto.pasta, ...(opts.projeto.repositorios ?? []).map((r) => r.pasta)]
  return [...new Set(pastas)].flatMap((p) => [temDuasBases(p) ? join(p, 'docs') : join(p, 'docs', '.IA'), join(p, '.IA'), join(p, 'CLAUDE.md'), join(p, 'AGENTS.md')])
}

/** Fase 6 do plano multi-repo: o que o envelope do executor precisa saber dos repositórios. */
function regrasDosRepositorios(opts: OpcoesArquiteta): {
  multiRepo: true
  raizesSomenteLeitura: string[]
  protegidos: { absoluto: string; relativo: string }[]
  escritaRestrita: { raiz: string; nome: string; pastas: string[] }[]
  basesDosRepositorios: string[]
} {
  const repos = opts.projeto.repositorios ?? []
  return {
    multiRepo: true,
    // 2026-10-25: push na base de QUALQUER repositório é recusado a todas as sessões, de qualquer pasta (o envelope só
    // conhecia a base do ambiente da atividade; a do Ctrle, 6.6.0.1, ficava só no gancho).
    basesDosRepositorios: [...new Set(repos.map((r) => r.branchBase).filter((b): b is string => !!b))],
    raizesSomenteLeitura: repos.filter((r) => r.somenteLeitura).map((r) => r.pasta),
    protegidos: repos.flatMap((r) => (r.protegidos ?? []).map((p) => ({ absoluto: join(r.pasta, p), relativo: p }))),
    escritaRestrita: repos.filter((r) => r.escritaSoEm?.length).map((r) => ({ raiz: r.pasta, nome: r.nome, pastas: r.escritaSoEm!.map((p) => join(r.pasta, p)) }))
  }
}

/**
 * Decisão do Jean (2026-10-26), item 5 da reavaliação: o que a Arquiteta precisa para escrever um plano que o envelope não
 * vá recusar no meio da fase — saber ANTES. Os quatro papéis que o envelope distingue hoje.
 */
const PAPEIS_DA_GUARDA = ['executor', 'documentacao', 'revisor', 'observador'] as const
type PapelDaGuarda = (typeof PAPEIS_DA_GUARDA)[number]

/**
 * A base de cada pasta com ADRs — a do projeto (ambiente da atividade) e a de cada repositório (`baseDoRepositorio`): o mapa
 * que a ponte recebe como `basesDasAdrs` e que `adrsQueJaEstavamNoGit` usa. Num projeto com vários repositórios a base é de
 * cada um; uma pasta sem base declarada fica de fora (e cai no HEAD).
 */
function basesDasAdrs(opts: OpcoesArquiteta, a: Atividade | null | undefined): Record<string, string> {
  const mapa: Record<string, string> = {}
  const doProjeto = a ? branchBaseDaAtividade(opts, a) : undefined
  if (doProjeto) mapa[opts.projeto.pasta] = doProjeto
  for (const r of opts.projeto.repositorios ?? []) {
    const b = a ? baseDoRepositorio(a, r) : r.branchBase
    if (b) mapa[r.pasta] = b
  }
  return mapa
}

/**
 * "ADR que já existe" é a que já está na BASE do repositório no remoto (`origin/<base>`), não a que está só no HEAD da branch da
 * atividade. É a mesma lista que `ponte/ponte-trabalho.mjs` (`adrsQueJaEstavamNoGit`) entrega ao envelope da fase de
 * documentação: copiada aqui porque aquele arquivo roda como processo e não se importa — quem muda uma muda a outra.
 *
 * Caso real (REIN, 26/10): a ADR `2026-10-24-busca-leve-de-cliente.md` (`Status: aceita`) foi escrita numa branch de atividade,
 * o review achou erros e o Jean recusou o merge; a atividade nova, aberta com `partir_de` nessa branch, tinha a ADR no HEAD e a
 * guarda a tratava como aceita e imutável, embora nunca tivesse chegado à base. A base de cada pasta vem de `basesPorPasta`
 * (ver `basesDasAdrs`); sem base conhecida, ou sem a ref `origin/<base>` no clone, vale o HEAD de antes. Fora de git, a lista
 * fica como veio.
 */
function adrsQueJaEstavamNoGit(lista: string[], basesPorPasta: Record<string, string> = {}): string[] {
  const topos = new Map<string, string | null>()
  const topoDe = (dir: string): string | null => {
    if (!topos.has(dir)) {
      try {
        topos.set(dir, execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim())
      } catch {
        topos.set(dir, null)
      }
    }
    return topos.get(dir) ?? null
  }
  const chave = (p: string): string => {
    const n = resolve(p).replace(/\\/g, '/').replace(/\/+$/, '')
    return process.platform === 'win32' ? n.toLowerCase() : n
  }
  const porPasta = new Map(Object.entries(basesPorPasta).map(([p, b]) => [chave(p), b]))
  const refs = new Map<string, string | null>()
  const refDaBase = (topo: string, base: string): string | null => {
    const k = `${topo} ${base}`
    if (!refs.has(k)) {
      try {
        execFileSync('git', ['-C', topo, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}^{commit}`], { stdio: 'ignore' })
        refs.set(k, `origin/${base}`)
      } catch {
        refs.set(k, null)
      }
    }
    return refs.get(k) ?? null
  }
  return lista.filter((caminho) => {
    const topo = existsSync(dirname(caminho)) ? topoDe(dirname(caminho)) : null
    if (!topo) return true
    const base = porPasta.get(chave(topo))
    const ref = (base && refDaBase(topo, base)) || 'HEAD'
    try {
      execFileSync('git', ['-C', topo, 'cat-file', '-e', `${ref}:${relative(topo, caminho).split(sep).join('/')}`], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })
}

/**
 * O contexto que `ctxDoEnvelope` (ponte/ponte-trabalho.mjs) monta para uma sessão daquele papel, montado a partir dos
 * mesmos dados que a Arquiteta entrega à ponte em `rodarExecutor` (`regrasDosRepositorios`, `caminhosDaIA`, `adrsExistentes`,
 * `comandosDeTesteDaAtividade`, `branchBaseDaAtividade`/`baseDoRepositorio`). Quem muda um muda o outro: a simulação só vale
 * enquanto os dois contam a mesma história — o teste (`scripts/testar-publicacao.mjs`) confere os dois contra `decidir`.
 */
function contextoDoEnvelopeParaOPapel(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  papel: PapelDaGuarda,
  repo: RepositorioDoProjeto | null,
  comandoDeShell: string | undefined
): { ctx: Parameters<typeof decidir>[2]; resumo: string[] } {
  const a = atividades.obterAtiva()
  const cwd = repo?.pasta ?? opts.projeto.pasta
  const multi = ehMultiRepo(opts.projeto)
  // Fase 6 do plano multi-repo: fase num repositório só leitura só lê (`executar_fase` passa `somenteLeitura`).
  const somenteLeitura = papel === 'revisor' || papel === 'observador' || repo?.somenteLeitura === true
  const comandosDeTeste: readonly string[] =
    papel === 'revisor' || papel === 'observador'
      ? repo || !multi
        ? comandosDeTesteDaAtividade(opts, atividades, cwd)
        : [...new Set((opts.projeto.repositorios ?? []).flatMap((r) => comandosDeTesteDaAtividade(opts, atividades, r.pasta)))]
      : []
  // `branchAtualSeRelevante`: o git só é perguntado quando o comando tem cara de `git push`/`git merge`.
  const temPushOuMerge = !!comandoDeShell && /\bgit\b[^|;&\n]*\b(?:push|merge)\b/i.test(comandoDeShell)
  const branchAtualLida = temPushOuMerge ? git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']) : null
  const branchAtual = branchAtualLida?.ok ? branchAtualLida.saida.trim() : undefined
  const branchBase = papel === 'observador' ? undefined : papel === 'revisor' ? (repo && a ? baseDoRepositorio(a, repo) : undefined) : repo ? (a ? baseDoRepositorio(a, repo) : repo.branchBase) : a ? branchBaseDaAtividade(opts, a) : undefined
  const protegerIA = !somenteLeitura && papel !== 'documentacao' ? caminhosDaIA(opts) : []
  const adrs = papel === 'documentacao' ? adrsQueJaEstavamNoGit(adrsExistentes(opts), basesDasAdrs(opts, a)) : []
  const raizesExtras = papel === 'observador' ? [join(opts.home, 'atividades'), join(opts.home, 'backlog')] : []
  const ctx: Parameters<typeof decidir>[2] = {
    raiz: opts.home,
    somenteLeitura,
    ...(papel === 'observador' ? { papel: 'observador' as const } : papel === 'documentacao' ? { papel: 'documentacao' as const } : {}),
    comandosDeTeste,
    branchAtual,
    branchBase,
    ...(multi ? { ...regrasDosRepositorios(opts), cwd } : {}),
    ...(protegerIA.length ? { protegerIA, cwd } : {}),
    ...(raizesExtras.length ? { raizesExtras } : {}),
    ...(adrs.length ? { adrsExistentes: adrs, cwd } : {})
  }
  const resumo = [
    `raiz do envelope: ${opts.home}`,
    `pasta de trabalho da sessão: ${cwd}`,
    `sessão ${somenteLeitura ? 'SÓ LEITURA' : 'que escreve'}${repo?.somenteLeitura ? ' (o repositório é só leitura)' : ''}`,
    `${protegerIA.length ? 'a .IA e o CLAUDE.md estão protegidos' : papel === 'documentacao' ? 'a .IA está liberada (fase de documentação)' : 'a .IA não entra na proteção'}${adrs.length ? `; ${adrs.length} ADR(s) existente(s) na base, que não se editam` : ''}`,
    `comandos de teste aceitos: ${comandosDeTeste.length ? comandosDeTeste.join(' · ') : 'nenhum declarado'}`,
    `branch atual: ${branchAtual ?? (temPushOuMerge ? 'não consegui ler' : 'não lida (o comando não é push/merge)')}; base protegida: ${branchBase ?? 'nenhuma declarada'}`
  ]
  return { ctx, resumo }
}

/** Os repositórios com branch da atividade (projeto multi), na ordem da lista do projeto. */
function repositoriosComBranch(opts: OpcoesArquiteta, a: Atividade): { repo: RepositorioDoProjeto; branch: string }[] {
  return (opts.projeto.repositorios ?? [])
    .filter((r) => !r.somenteLeitura && a.branches?.[r.nome])
    .map((r) => ({ repo: r, branch: a.branches![r.nome] }))
}

/** O remoto é Azure DevOps? (lá a ponte ainda não abre PR — docs/PLANO-MULTI-REPO.md §5). */
function remotoAzure(pasta: string): boolean {
  const u = git(pasta, ['remote', 'get-url', 'origin'])
  return u.ok && /dev\.azure\.com|visualstudio\.com/i.test(u.saida)
}

/**
 * Fase 5 do plano multi-repo: publica a branch da atividade em cada repositório
 * que a tem. Devolve o texto de cada um e se TODOS saíram — num projeto multi,
 * publicação que falha bloqueia a conclusão (aqui o silêncio custaria um
 * repositório sem a metade do trabalho).
 */
export function publicarPorRepositorio(opts: OpcoesArquiteta, a: Atividade): { ok: boolean; texto: string } {
  const itens = repositoriosComBranch(opts, a)
  if (!itens.length) return { ok: true, texto: '' }
  // 15/11 (rodada 3 da REIN): rodada de teste nunca publica. Os `git push` do concluir_atividade foram recusados (non-fast-forward) porque as
  // rodadas 0 e 1 já tinham deixado a branch no Azure da REIN, e a Arquiteta entrou num laço de cartões. A branch fica só no clone da VPS.
  if (a.teste) return { ok: true, texto: itens.map(({ repo, branch }) => `- ${repo.nome}: \`${branch}\` — rodada de teste, só no clone da VPS (sem push)`).join('\n') }
  const linhas: string[] = []
  let ok = true
  for (const { repo, branch } of itens) {
    // Branch sem commit não vai para o remoto: as atividades só de leitura deixaram branches vazias no Azure da
    // Rein, ruído no repositório de outra equipe (21/10).
    // Com `partir_de` a régua é a ref de onde ela nasceu: o que vem dela não é desta atividade.
    if (semCommitAlemDaBase(repo.pasta, branch, origemDaBranch(a, repo))) {
      linhas.push(`- ${repo.nome}: \`${branch}\` sem commit além ${a.partirDe?.[repo.nome] ? `de \`${a.partirDe[repo.nome]}\`, de onde nasceu` : 'da base'} — não publicada`)
      continue
    }
    const push = git(repo.pasta, ['push', '-u', 'origin', branch])
    if (!push.ok) ok = false
    // 01/11: com o merge pelo cartão (`mergeComGate`) a plataforma mergeia — dizer "o PR é do Jean" fez a Arquiteta escrever isso na conclusão.
    const azure = push.ok && remotoAzure(repo.pasta) && !mergeComGate(opts) ? ' — no Azure DevOps a ponte não abre PR: o PR é do Jean' : ''
    linhas.push(push.ok ? `- ${repo.nome}: \`git push -u origin ${branch}\` — ok${azure}` : `- ${repo.nome}: ⚠ FALHOU — \`git push -u origin ${branch}\`: ${push.saida || '(sem saída)'}`)
  }
  return { ok, texto: linhas.join('\n') }
}

/** A branch não tem commit além de `origin/<base>` (sem base conhecida, ou erro do git: publica como antes). */
function semCommitAlemDaBase(pasta: string, branch: string, base: string | undefined): boolean {
  if (!base) return false
  const n = git(pasta, ['rev-list', '--count', `origin/${base}..${branch}`])
  return n.ok && n.saida.trim() === '0'
}

/**
 * Leva um clone LIMPO (quem chama já conferiu a árvore) para a branch `base`. O hook `post-checkout` pode sair com erro
 * DEPOIS de a troca acontecer (o CaptainHook do Ctrle7Api): vale o que o HEAD diz, não o código de saída. HEAD solto só
 * sai se algum ref guarda o commit dele — senão a troca deixaria commits sem nome (o `partir_de` posiciona o clone assim).
 */
function irParaABase(pasta: string, base: string): { ok: boolean; saida: string } {
  const atual = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (atual.ok && atual.saida === 'HEAD') {
    const guardado = git(pasta, ['for-each-ref', '--contains', 'HEAD', '--count=1', '--format=%(refname)'])
    if (!guardado.ok || !guardado.saida) return { ok: false, saida: 'o HEAD solto tem commit que nenhuma branch guarda' }
  }
  const co = git(pasta, ['checkout', '-q', base])
  const agora = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
  return agora.ok && agora.saida === base ? { ok: true, saida: '' } : { ok: false, saida: co.saida }
}

/**
 * 15/11 (plano de performance, item 2.1): o MERGE DE ENSAIO de uma rodada de teste que chegou ao cartão do merge. Monta, do projeto e da
 * atividade, o que `rodarMergeDeEnsaio` (`mergeDeEnsaio.ts`) precisa — os repositórios com branch e a base de cada um (os mesmos do `planoDeMerge`),
 * os ambientes que a ficha publica depois do merge e a ficha deles — e o roda sobre cópias locais. Não toca no clone do projeto nem no registro
 * de ambientes. Quem chama é `fimDaRodada` (ponte), ANTES de derrubar o ambiente e de devolver os clones à base. Nunca lança.
 */
export async function mergeDeEnsaioDaAtividade(
  opts: OpcoesArquiteta,
  a: Atividade,
  extras: Pick<EntradaDoEnsaio, 'raiz' | 'documentador' | 'pastaDaAtividade' | 'pastasDoRelatorio' | 'emitir'> & Partial<Pick<EntradaDoEnsaio, 'tetoMs' | 'git' | 'rodarShell'>>
): Promise<RelatorioDoEnsaio> {
  let repositorios: RepoParaEnsaio[] = []
  try {
    repositorios = ehMultiRepo(opts.projeto)
      ? repositoriosComBranch(opts, a).map(({ repo, branch }) => ({ nome: repo.nome, pasta: repo.pasta, branch, base: baseDoRepositorio(a, repo) }))
      : a.branch
        ? [{ nome: basename(opts.projeto.pasta), pasta: opts.projeto.pasta, branch: a.branch, base: branchBaseDaAtividade(opts, a) }]
        : []
  } catch {
    repositorios = []
  }
  return rodarMergeDeEnsaio({
    ...extras,
    // 16/11 (rodada 7 da REIN): encerrada sem código não tem commit; o ensaio não roda e diz por quê (`rodou: false`).
    ...(a.encerradaSemCodigo ? { semCodigo: `encerrada sem código pela triagem ${a.encerradaSemCodigo.triagem}: não há branch com commit a mergear` } : {}),
    slug: a.slug,
    repositorios,
    publicacoes: (mergeados) => {
      const cobertura = coberturaDoAmbienteDe(opts)
      return cobertura ? publicacoesDepoisDoMerge(mergeados, cobertura.cobertos, lerAmbientes(opts.projeto.pasta)) : []
    },
    ficha: (ambiente) => fichaDoAmbiente(opts, ambiente),
    // 16/11 (rodada 10, item 10): o ensaio nunca é mais permissivo que a publicação de verdade: o plano passa pela mesma guarda antes de qualquer passo.
    guarda: async (alvo) => {
      const g = await avaliarPlanoDaPublicacaoPosMerge(opts, alvo, fichaDoAmbiente(opts, alvo.ambiente))
      return g.ok ? { ok: true } : { ok: false, motivo: g.motivo, correcao: g.correcao, porPasso: g.porPasso, porConferencia: g.porConferencia }
    }
  })
}

/**
 * Ao fechar a atividade (concluir E cancelar), TODO clone do projeto — o que a atividade mexeu, o que ela só leu e o que
 * ninguém tocou — volta à sua base atualizada. Casos reais: a 1.0b e a 1.1 da REIN (22/10) e o Ctrle7Api (23/10) fecharam
 * com o clone na branch da atividade e a base local atrasada; o Ctrle7Mobile ficou em `docs/migracao-final` (25/10), porque
 * a versão anterior só devolvia os repositórios com branch da atividade, e nunca os de leitura.
 *
 * Clone SUJO não é tocado, só avisado (mudança sem commit é do Jean ou da atividade). Só fast-forward, sem prompt de senha
 * e sem ficar pendurado na rede. Falha de qualquer um vira linha do relato, nunca bloqueia o fechamento. Clone que já está
 * na base e em dia não gera linha; pasta que não é repositório, ou sem `origin`, é ignorada em silêncio.
 */
export function devolverClonesABase(opts: OpcoesArquiteta, a: Atividade): string[] {
  const multi = ehMultiRepo(opts.projeto)
  const alvos = multi
    ? (opts.projeto.repositorios ?? []).map((repo) => ({ nome: repo.nome, pasta: repo.pasta, base: baseDoRepositorio(a, repo) }))
    : [{ nome: 'projeto', pasta: opts.projeto.pasta, base: branchBaseDaAtividade(opts, a) }]
  const linhas: string[] = []
  for (const { nome, pasta, base } of alvos) {
    if (!git(pasta, ['rev-parse', '--is-inside-work-tree']).ok || !git(pasta, ['remote', 'get-url', 'origin']).ok) continue
    if (!base) {
      // Uma pasta só sem ambiente não declara base (e a atividade não criou branch): nada a devolver.
      if (multi) linhas.push(`- ⚠ ${nome}: não sei qual é a branch base dele (nem no ambientes.json, nem na ficha), não mexi`)
      continue
    }
    const atual = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
    const onde = atual.ok ? (atual.saida === 'HEAD' ? 'HEAD solto' : atual.saida) : '?'
    const sujo = git(pasta, ['status', '--porcelain'])
    if (!sujo.ok) {
      linhas.push(`- ⚠ ${nome}: não consegui ler o estado da árvore, não toquei (está em \`${onde}\`)`)
      continue
    }
    const mudados = sujo.saida.split('\n').filter((l) => l.trim()).length
    if (mudados) {
      linhas.push(`- ⚠ ${nome}: ${mudados} ${mudados === 1 ? 'arquivo modificado' : 'arquivos modificados'}, não toquei (está em \`${onde}\`, a base é \`${base}\`)`)
      continue
    }
    const busca = git(pasta, ['fetch', '-q', 'origin'], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 60_000 })
    const semRede = busca.ok ? '' : `; não consegui buscar o remoto (${busca.saida.split('\n')[0] || 'sem resposta'}), a base pode estar atrasada`
    const voltar = atual.ok && atual.saida === base ? { ok: true, saida: '' } : irParaABase(pasta, base)
    if (!voltar.ok) {
      linhas.push(`- ⚠ ${nome}: não voltou à \`${base}\` (está em \`${onde}\`) — ${voltar.saida.split('\n')[0] || 'erro do git'}`)
      continue
    }
    const faltam = busca.ok ? git(pasta, ['rev-list', '--count', `HEAD..origin/${base}`]) : { ok: false, saida: '' }
    const n = faltam.ok ? Number(faltam.saida) : 0
    let andou = ''
    if (n) {
      const anda = avancarParaOrigin(pasta, base)
      if (!anda.ok) {
        linhas.push(`- ⚠ ${nome}: na \`${base}\`, mas ela não dá fast-forward com \`origin/${base}\` (${anda.saida.split('\n')[0] || 'erro do git'})`)
        continue
      }
      andou = `${n} ${n === 1 ? 'commit trazido' : 'commits trazidos'}`
    }
    if (atual.ok && atual.saida === base) {
      if (andou || semRede) linhas.push(`- ${nome}: \`${base}\`${andou ? `, ${andou}` : ''}${semRede}`)
    } else {
      linhas.push(`- ${nome}: de volta à \`${base}\` (estava em \`${onde}\`)${andou ? `, ${andou}` : busca.ok ? ', em dia' : ''}${semRede}`)
    }
  }
  return linhas
}

/** O passo comum de quem atualiza um clone: fast-forward da branch atual até `origin/<base>` — nunca `pull`, nunca `reset`. */
function avancarParaOrigin(pasta: string, base: string): { ok: boolean; saida: string } {
  return git(pasta, ['merge', '-q', '--ff-only', `origin/${base}`])
}

/**
 * Decisão do Jean (2026-10-24): ao iniciar ou assumir uma atividade, ANTES do discovery, a plataforma traz a base do remoto
 * para TODOS os clones do projeto. O caso real: o clone do Ctrle (repositório só leitura, em que nenhuma atividade conclui e
 * por isso nada o atualizava) estava 54 commits atrás na VPS; a Arquiteta leu código velho e chegou a uma hipótese errada.
 *
 * Só toca no clone limpo, e só por fast-forward (`fetch` + `merge --ff-only`). Clone limpo FORA da base volta para ela antes
 * (25/10, `irParaABase`). Clone sujo, na branch da própria atividade ou que não avança vira AVISO — a leitura pode estar
 * velha e ela precisa saber. Falha de rede também: não bloqueia
 * a atividade. Pasta que não é repositório, ou sem `origin`, é ignorada em silêncio (nada a atualizar, nada a avisar).
 */
export function atualizarClonesDoProjeto(opts: OpcoesArquiteta, a: Atividade): string[] {
  const alvos = ehMultiRepo(opts.projeto)
    ? (opts.projeto.repositorios ?? []).map((repo) => ({ nome: repo.nome, pasta: repo.pasta, declarada: baseDoRepositorio(a, repo), multi: true }))
    : [{ nome: 'projeto', pasta: opts.projeto.pasta, declarada: branchBaseDaAtividade(opts, a), multi: false }]
  const linhas: string[] = []
  for (const { nome, pasta, declarada, multi } of alvos) {
    if (!git(pasta, ['rev-parse', '--is-inside-work-tree']).ok) continue
    // Decisão do Jean (06/11, terceira atividade teste): TODA atividade abre na branch padrão, em dia. O Laboratório não declara
    // base nem tem remoto, e a atividade `duplicar` nasceu em cima da branch da `repetir`, onde o clone tinha ficado. Sem base
    // declarada vale a branch padrão do clone; sem `origin`, só o checkout (não há o que puxar).
    const temOrigin = git(pasta, ['remote', 'get-url', 'origin']).ok
    const base = declarada ?? branchPadraoDoClone(pasta)
    // Bloco 6: repositório com `partir_de` — o discovery lê o código da branch de onde a da atividade vai nascer, não o da base
    // (23/10: uma sub-atividade leu o arquivo da base e concluiu "falso-positivo" porque o código estava na branch do PR).
    const refPartirDe = multi ? a.partirDe?.[nome] : undefined
    if (refPartirDe) {
      linhas.push(posicionarClonePorRef(nome, pasta, refPartirDe))
      continue
    }
    // 02/11: rodada de teste com ponto de partida — o clone vai para o commit da referência (a PO lê o código daquele dia, não o de
    // hoje, que já tem a funcionalidade). A próxima atividade de verdade traz o clone de volta à base (clone limpo fora da base, abaixo).
    const shaDoInicio = opts.teste?.inicio?.[nome]
    if (shaDoInicio) {
      linhas.push(posicionarCloneNoCommit(nome, pasta, shaDoInicio))
      continue
    }
    if (!base) {
      // Uma pasta só sem ambiente não declara base: nada a avisar. Num projeto com vários, o clone sem base é um buraco na leitura.
      if (multi) linhas.push(`⚠ ${nome}: não sei qual é a branch base dele (nem no ambientes.json, nem na ficha), não atualizei; a leitura pode estar velha`)
      continue
    }
    const atual = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (!atual.ok || atual.saida !== base) {
      const onde = atual.ok && atual.saida === 'HEAD' ? 'com o HEAD solto, sem branch' : `na branch \`${atual.ok ? atual.saida : '?'}\``
      // 25/10: o Ctrle7Mobile ficou em `docs/migracao-final` e a atividade seguinte leu a branch errada. Clone LIMPO fora da base
      // volta sozinho (a branch fica no clone, nada se perde); sujo, ou na branch da própria atividade (assumir de novo), só avisa.
      const sujoFora = git(pasta, ['status', '--porcelain'])
      const daAtividade = atual.ok && (a.branches?.[nome] === atual.saida || (!multi && a.branch === atual.saida))
      if (!atual.ok || !sujoFora.ok || sujoFora.saida.trim() || daAtividade) {
        linhas.push(`⚠ ${nome}: está ${onde} (a base é \`${base}\`), não atualizei; a leitura pode estar velha`)
        continue
      }
      if (temOrigin) git(pasta, ['fetch', '-q', 'origin'], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 60_000 })
      const volta = irParaABase(pasta, base)
      if (!volta.ok) {
        linhas.push(`⚠ ${nome}: está ${onde} (a base é \`${base}\`), não consegui voltar à base (${volta.saida.split('\n')[0] || 'erro do git'}); a leitura pode estar velha`)
        continue
      }
      linhas.push(`${nome}: estava ${onde}, voltou à \`${base}\``)
    }
    const sujo = git(pasta, ['status', '--porcelain'])
    if (!sujo.ok) {
      linhas.push(`⚠ ${nome}: não consegui ler o estado da árvore, não atualizei; a leitura pode estar velha`)
      continue
    }
    const mudados = sujo.saida.split('\n').filter((l) => l.trim()).length
    if (mudados) {
      linhas.push(`⚠ ${nome}: ${mudados} ${mudados === 1 ? 'arquivo modificado' : 'arquivos modificados'}, não atualizei; a leitura pode estar velha`)
      continue
    }
    if (!temOrigin) continue
    // Sem prompt de senha e sem ficar pendurado: rede ruim vira aviso em um minuto, não uma atividade parada.
    const busca = git(pasta, ['fetch', '-q', 'origin'], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 60_000 })
    if (!busca.ok) {
      linhas.push(`⚠ ${nome}: não consegui buscar o remoto (${busca.saida.split('\n')[0] || 'sem resposta'}), não atualizei; a leitura pode estar velha`)
      continue
    }
    const faltam = git(pasta, ['rev-list', '--count', `HEAD..origin/${base}`])
    if (!faltam.ok) {
      linhas.push(`⚠ ${nome}: \`origin/${base}\` não existe no remoto, não atualizei; a leitura pode estar velha`)
      continue
    }
    const n = Number(faltam.saida)
    if (!n) continue
    const anda = avancarParaOrigin(pasta, base)
    if (!anda.ok) {
      linhas.push(`⚠ ${nome}: a \`${base}\` local não dá fast-forward com \`origin/${base}\` (${anda.saida.split('\n')[0] || 'erro do git'}), não atualizei; a leitura pode estar velha`)
      continue
    }
    const sha = git(pasta, ['rev-parse', '--short', 'HEAD'])
    linhas.push(`${nome}: ${n} ${n === 1 ? 'commit trazido' : 'commits trazidos'}, agora em ${sha.ok ? sha.saida : '?'}`)
  }
  return linhas
}

/**
 * A branch padrão de um clone que não declara base: a do `origin/HEAD` e, sem ela (clone sem remoto, como o Laboratório), a
 * `main` ou a `master` local que existir. `undefined` quando nenhuma responde: aí o clone fica onde está.
 */
export function branchPadraoDoClone(pasta: string): string | undefined {
  const remota = git(pasta, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  if (remota.ok && remota.saida.startsWith('origin/')) return remota.saida.slice('origin/'.length)
  for (const nome of ['main', 'master']) if (git(pasta, ['rev-parse', '--verify', '--quiet', `refs/heads/${nome}`]).ok) return nome
  return undefined
}

/** Rodada de teste (02/11): o clone vai para um commit fixo, com o HEAD solto. Só com a árvore limpa; o commit precisa existir. */
function posicionarCloneNoCommit(nome: string, pasta: string, sha: string): string {
  const aviso = (motivo: string): string => `⚠ ${nome}: ${motivo}, não coloquei no commit de início da referência (${sha.slice(0, 7)}); a leitura é do que o clone tem agora`
  const sujo = git(pasta, ['status', '--porcelain'])
  if (!sujo.ok) return aviso('não consegui ler o estado da árvore')
  if (sujo.saida.trim()) return aviso('a árvore tem mudança sem commit')
  git(pasta, ['fetch', '-q', 'origin'], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 60_000 })
  if (!git(pasta, ['cat-file', '-e', `${sha}^{commit}`]).ok) return aviso('o commit não existe neste clone')
  const co = git(pasta, ['checkout', '-q', '--detach', sha])
  const agora = git(pasta, ['rev-parse', 'HEAD'])
  if (!(agora.ok && agora.saida.startsWith(sha))) return aviso(`o checkout falhou (${co.saida.split('\n')[0] || 'erro do git'})`)
  return `${nome}: no commit de início da referência (${sha.slice(0, 7)}), HEAD solto — rodada de teste`
}

/**
 * O clone de um repositório com `partir_de` vai para `origin/<ref>` com o HEAD solto (sem criar branch local: a da atividade
 * só nasce no ok do plano, de `origin/<ref>`). Só com a árvore limpa — arquivo mexido à mão é do Jean, e vira aviso. O hook
 * `post-checkout` pode sair com erro DEPOIS de a troca acontecer (o CaptainHook do Ctrle7Api): vale o que o HEAD diz.
 */
function posicionarClonePorRef(nome: string, pasta: string, ref: string): string {
  const aviso = (motivo: string): string => `⚠ ${nome}: ${motivo}, não coloquei na \`origin/${ref}\` (partir_de); a leitura é do que o clone tem agora`
  const sujo = git(pasta, ['status', '--porcelain'])
  if (!sujo.ok) return aviso('não consegui ler o estado da árvore')
  const mudados = sujo.saida.split('\n').filter((l) => l.trim()).length
  if (mudados) return aviso(`${mudados} ${mudados === 1 ? 'arquivo modificado' : 'arquivos modificados'}`)
  const busca = git(pasta, ['fetch', '-q', 'origin', `+refs/heads/${ref}:refs/remotes/origin/${ref}`], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 60_000 })
  if (!busca.ok) return aviso(`não consegui buscar a branch (${busca.saida.split('\n')[0] || 'sem resposta'})`)
  const alvo = git(pasta, ['rev-parse', `refs/remotes/origin/${ref}`])
  if (!alvo.ok) return aviso(`\`origin/${ref}\` não existe no remoto`)
  const co = git(pasta, ['checkout', '-q', '--detach', `origin/${ref}`])
  const agora = git(pasta, ['rev-parse', 'HEAD'])
  if (!co.ok && !(agora.ok && agora.saida === alvo.saida)) return aviso(`o checkout falhou (${co.saida.split('\n')[0] || 'erro do git'})`)
  return `${nome}: no \`origin/${ref}\` (partir_de), agora em ${alvo.saida.slice(0, 7)} — a branch da atividade nasce dali; o merge continua indo para a base`
}

/**
 * Bloco 6: as branches da atividade que ainda podem não estar na base quando uma sub-atividade for assumida — a sugestão de
 * `partir_de` dela. Caso real de 24/10: a atividade publicou no Ctrle a `mikoshi/rein-…-corrigir-a-rota-…`, o merge é do Jean,
 * e a seguinte precisava corrigir um comentário no mesmo arquivo. Entram os repositórios em que a Mikoshi NÃO leva a branch à
 * base sozinha (`mergeDoJean`, ou projeto sem o gate de merge) e que a atividade já mexeu (commit além da ref de onde nasceu);
 * fora os que ela mesma mergeou e os que o git mostra já dentro da base. Sem rede, vale o último `origin/<base>` que o clone viu.
 */
function branchesSemMergeNaBase(opts: OpcoesArquiteta, a: Atividade): Record<string, string> {
  const achadas: Record<string, string> = {}
  if (!ehMultiRepo(opts.projeto)) return achadas
  for (const { repo, branch } of repositoriosComBranch(opts, a)) {
    // O merge pela plataforma (Ctrle, 25/10) também é a Mikoshi quem leva à base, com o ok do Jean no concluir.
    if ((!repo.mergeDoJean || mergePelaPlataforma(repo)) && mergeComGate(opts)) continue
    if (a.merges?.[repo.nome]) continue
    if (semCommitAlemDaBase(repo.pasta, branch, origemDaBranch(a, repo))) continue
    const base = baseDoRepositorio(a, repo)
    if (base) {
      git(repo.pasta, ['fetch', '-q', 'origin', base], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 30_000 })
      if (git(repo.pasta, ['merge-base', '--is-ancestor', branch, `origin/${base}`]).ok) continue
    }
    achadas[repo.nome] = branch
  }
  return achadas
}

/** O texto de `registrar_sub_atividade` e da SPEC da filha para as branches de `branchesSemMergeNaBase`. */
function textoDoPartirDeSugerido(sugerido: Record<string, string>): string {
  const itens = Object.entries(sugerido)
  const exemplo = JSON.stringify(Object.fromEntries(itens))
  return (
    `\n\n⚠ A branch ${itens.map(([repo, b]) => `\`${b}\` (${repo})`).join(', ')} desta atividade ainda pode não estar na base: o merge é do Jean. ` +
    `Se esta sub-atividade mexe no que ela mudou e o Jean ainda não mergeou, ao assumi-la passe \`partir_de: ${exemplo}\` — a branch dela nasce dali, em vez de da base sem a mudança. ` +
    'Pergunte ao Jean se já mergeou antes de assumir (uma pergunta só); se mergeou, não passe nada.'
  )
}

/**
 * Bloco 6: ao assumir uma sub-atividade que guarda `partirDeSugerido` sem o `partir_de` ter sido pedido, diz o que o git vê
 * hoje de cada branch — já na base (nada a fazer), sumida do remoto (mergeada e apagada) ou ainda fora da base (o clone foi
 * lido na base e o discovery pode estar sem a mudança; o remédio é assumir de novo com o `partir_de`, ver `assumir_atividade`).
 */
function avisoDoPartirDeSugerido(opts: OpcoesArquiteta, a: Atividade): string {
  if (!a.partirDeSugerido || !ehMultiRepo(opts.projeto)) return ''
  const linhas: string[] = []
  let foraDaBase = false
  for (const [nome, ref] of Object.entries(a.partirDeSugerido)) {
    const repo = repositorioPorNome(opts.projeto, nome)
    if (!repo) continue
    const base = baseDoRepositorio(a, repo)
    git(repo.pasta, ['fetch', '-q', 'origin', `+refs/heads/${ref}:refs/remotes/origin/${ref}`], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 30_000 })
    if (base) git(repo.pasta, ['fetch', '-q', 'origin', base], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 30_000 })
    if (!git(repo.pasta, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${ref}`]).ok) {
      linhas.push(`- ${nome}: \`${ref}\` não está mais no remoto (provavelmente mergeada e apagada) — parta da base, como sempre`)
    } else if (base && git(repo.pasta, ['merge-base', '--is-ancestor', `origin/${ref}`, `origin/${base}`]).ok) {
      linhas.push(`- ${nome}: \`${ref}\` já está dentro de \`origin/${base}\` — parta da base, como sempre`)
    } else {
      foraDaBase = true
      linhas.push(`- ${nome}: \`${ref}\` AINDA NÃO está em \`origin/${base ?? '?'}\` (merge por squash também aparece assim)`)
    }
  }
  if (!linhas.length) return ''
  return (
    `\n\n**Branch da atividade de origem, na base?**\n${linhas.join('\n')}` +
    (foraDaBase
      ? '\nSe o Jean ainda não mergeou e a atividade depende dessa mudança, chame assumir_atividade de novo com este mesmo slug e `partir_de` (vale enquanto a atividade está na SPEC e sem branch): o clone passa a ler a branch e ela nasce dali. Se ele já mergeou (squash), siga normal.'
      : '')
  )
}

/** O bloco que `iniciar_atividade` e `assumir_atividade` acrescentam ao resultado: vazio quando todos os clones já estavam em dia. */
function blocoDosClonesAtualizados(opts: OpcoesArquiteta, a: Atividade | undefined): string {
  if (!a) return ''
  // 2026-10-25: com os clones já em dia, a plataforma gera o `.env` de teste de quem declara `envDeTeste` (src/main/envDeTeste.ts).
  const linhas = [
    ...atualizarClonesDoProjeto(opts, a),
    ...prepararEnvDeTesteDosClones(ehMultiRepo(opts.projeto) ? (opts.projeto.repositorios ?? []) : [{ nome: 'projeto', pasta: opts.projeto.pasta }], a.ambiente)
  ]
  if (!linhas.length) return ''
  opts.emitir({ event: 'clones-atualizados', linhas })
  return `\n\n**Clones do projeto, atualizados antes do discovery:**\n${linhas.map((l) => `- ${l}`).join('\n')}`
}

// ------------------------------------------------------------------ merge na base com o ok do Jean
// docs/PLANO-MERGE-MULTI-REPO.md. Projeto de deploy autônomo com vários
// repositórios, ou de uma pasta só no Azure DevOps (onde a ponte não abre PR):
// o concluir pede o ok do Jean (`gate-merge`, como o ok do plano) listando o
// que entra em cada base, e só então faz o merge — por fast-forward, com
// `git push origin <sha>:refs/heads/<base>`, que o remoto recusa se não for.

/**
 * `pelaPlataforma`: o repositório de outra equipe (Ctrle), cujo merge a plataforma faz com o ok do Jean (ver
 * `mergePelaPlataforma`). Aí a base anda sozinha e o merge NÃO precisa ser fast-forward: `arquivos` são os que a branch
 * muda e `baseAndou` quantos commits a base tem que a branch não tem.
 */
type AlvoDoMerge = RepositorioDoMerge & { pasta: string; sha: string; pelaPlataforma?: { arquivos: string[]; baseAndou: number } }

/** O que a segunda linha do `pre-push` que a mikoshi-web instala diz (`servidor/protecao.ts`, `MARCA_GANCHO_PASTAS`). */
const MARCA_DO_GANCHO_DA_MIKOSHI_WEB = '# mikoshi-web: escrita só em algumas pastas'

/**
 * O `pre-push` que o git rodaria neste clone é, de fato, o que a mikoshi-web instalou? Só então o push do merge da plataforma
 * usa `--no-verify`: o gancho DELA é a trava que barra os agentes, e é o único que o merge autorizado pelo Jean pula. Qualquer
 * outro gancho (do time, `core.hooksPath` para outra pasta) ou nenhum gancho: o push é comum e o gancho que houver roda.
 */
function ganchoDePushEDaMikoshiWeb(pasta: string): boolean {
  const caminho = git(pasta, ['rev-parse', '--git-path', 'hooks/pre-push'])
  if (!caminho.ok || !caminho.saida) return false
  try {
    return readFileSync(resolve(pasta, caminho.saida), 'utf8').split('\n').slice(0, 3).some((l) => l.trim() === MARCA_DO_GANCHO_DA_MIKOSHI_WEB)
  } catch {
    return false
  }
}

type MesclaSemClone = { ok: true; arvore: string } | { ok: false; conflitos: string[]; motivo: string }

/**
 * Junta `sha` em `baseSha` SEM tocar no clone (`git merge-tree --write-tree`, git 2.38+): nenhum checkout, nenhum arquivo
 * mexido, nenhum merge a abortar — conflito é só uma resposta, e o clone fica exatamente como estava. Decisão do Jean
 * (2026-10-25): o merge do Ctrle é "o que ele faz à mão" (`git merge`, sem `--squash` nem rebase); montar a árvore assim dá
 * o mesmo resultado e a recusa por conflito sai com os arquivos, sem deixar o clone num meio-merge.
 */
function mesclarSemTocarNoClone(pasta: string, baseSha: string, sha: string): MesclaSemClone {
  const r = git(pasta, ['merge-tree', '--write-tree', '--name-only', baseSha, sha])
  const linhas = r.saida.split('\n')
  const primeira = (linhas[0] ?? '').trim()
  const ehArvore = /^[0-9a-f]{40,64}$/.test(primeira)
  if (r.ok && ehArvore) return { ok: true, arvore: primeira }
  if (!r.ok && ehArvore) {
    // Conflito: depois da árvore vêm os nomes dos arquivos, até a linha em branco (e só então as mensagens do git).
    const conflitos: string[] = []
    for (const l of linhas.slice(1)) {
      if (!l.trim()) break
      conflitos.push(l.trim())
    }
    return { ok: false, conflitos, motivo: 'conflito' }
  }
  return { ok: false, conflitos: [], motivo: r.saida.split('\n')[0] || 'erro do git' }
}

/** A mensagem de recusa por conflito: os arquivos, e a certeza de que nada foi empurrado nem mexido. */
function recusaPorConflito(nome: string, branch: string, base: string, m: Extract<MesclaSemClone, { ok: false }>): string {
  if (m.motivo !== 'conflito') {
    return `${nome}: não consegui simular o merge de \`${branch}\` em \`origin/${base}\` (${m.motivo}) — o git desta máquina precisa do \`merge-tree --write-tree\` (2.38 ou mais novo). Nada foi empurrado e o clone não foi tocado; o merge deste repositório fica com o Jean.`
  }
  const lista = m.conflitos.slice(0, 15).join(', ') + (m.conflitos.length > 15 ? ` e mais ${m.conflitos.length - 15}` : '')
  return `${nome}: o merge de \`${branch}\` em \`origin/${base}\` dá CONFLITO em ${lista || '(arquivos não listados)'}. Nada foi empurrado e o clone não foi tocado (o merge é simulado fora da árvore de trabalho). A base de ${nome} anda por conta de outra equipe: resolver o conflito é do Jean, à mão — a atividade continua aberta e a branch está publicada.`
}

/** O merge desta conclusão passa pelo `gate-merge`? */
function mergeComGate(opts: OpcoesArquiteta): boolean {
  if (opts.integracoes?.politica.deploy !== 'autonomo') return false
  return ehMultiRepo(opts.projeto) || remotoAzure(opts.projeto.pasta)
}

/** Até quantos commits por repositório o cartão do merge lista. */
const LIMITE_COMMITS_NO_GATE = 10

/**
 * §2.2: para cada repositório com branch da atividade, o que entra na base.
 * Recusa (D1, decisão do Jean) quando a base andou e não dá fast-forward:
 * a Arquiteta atualiza a branch numa fase antes, e só então o Jean é perguntado.
 */
function planoDeMerge(opts: OpcoesArquiteta, a: Atividade): { ok: true; alvos: AlvoDoMerge[]; fora: string[] } | { ok: false; mensagem: string } {
  const candidatos = ehMultiRepo(opts.projeto)
    ? repositoriosComBranch(opts, a).map(({ repo, branch }) => ({ nome: repo.nome, pasta: repo.pasta, branch, base: baseDoRepositorio(a, repo) }))
    : a.branch
      ? [{ nome: basename(opts.projeto.pasta), pasta: opts.projeto.pasta, branch: a.branch, base: branchBaseDaAtividade(opts, a) }]
      : []
  const alvos: AlvoDoMerge[] = []
  const fora: string[] = []
  const atrasados: string[] = []
  const doJean = new Set((opts.projeto.repositorios ?? []).filter((r) => r.mergeDoJean && !mergePelaPlataforma(r)).map((r) => r.nome))
  const pelaPlataforma = new Set((opts.projeto.repositorios ?? []).filter(mergePelaPlataforma).map((r) => r.nome))
  for (const c of candidatos) {
    // O merge deste é do Jean, por PR (2026-10-22): a branch já foi publicada no concluir; aqui só se diz.
    if (doJean.has(c.nome)) {
      fora.push(`${c.nome}: o merge é seu, por PR — a branch \`${c.branch}\` está publicada para você abrir o PR na \`${c.base ?? '?'}\``)
      continue
    }
    // 06/11: a branch de atividade sem ambiente nasce local, de onde o clone estava (`criarBranchSemAmbiente`): não há base
    // declarada para o merge, e ela fica fora dele, como antes, quando essa atividade não tinha branch nenhuma.
    if (!c.base && !a.ambiente && !ehMultiRepo(opts.projeto)) {
      fora.push(`${c.nome}: a branch \`${c.branch}\` é local (o projeto não tem ambiente com base declarada) — o merge não passa por aqui`)
      continue
    }
    if (!c.base) return { ok: false, mensagem: `${c.nome}: não sei a branch base para o merge (nem no ambiente da atividade, nem na ficha).` }
    const fetch = git(c.pasta, ['fetch', 'origin', c.base])
    if (!fetch.ok) return { ok: false, mensagem: `${c.nome}: "git fetch origin ${c.base}" falhou: ${fetch.saida}` }
    const log = git(c.pasta, ['log', '--format=%h%x09%s', `origin/${c.base}..${c.branch}`])
    if (!log.ok) return { ok: false, mensagem: `${c.nome}: não consegui comparar ${c.branch} com origin/${c.base}: ${log.saida}` }
    const commits = log.saida
      .split('\n')
      .filter(Boolean)
      .map((l) => ({ sha: l.split('\t')[0] ?? '', assunto: l.split('\t').slice(1).join('\t') }))
    if (!commits.length) {
      fora.push(`${c.nome}: nada a mergear (\`${c.branch}\` não tem commit à frente de \`${c.base}\`)`)
      continue
    }
    // Decisão do Jean (2026-10-25): no repositório de outra equipe (Ctrle) a base anda sem pedir licença, então exigir
    // fast-forward travaria quase toda conclusão. Ali a plataforma faz o merge de verdade (sem squash, sem rebase) e já
    // simula o resultado AGORA: conflito vira recusa com os arquivos antes de o Jean ser perguntado.
    if (pelaPlataforma.has(c.nome)) {
      const sha = git(c.pasta, ['rev-parse', c.branch])
      const baseSha = git(c.pasta, ['rev-parse', `origin/${c.base}`])
      if (!sha.ok || !baseSha.ok) return { ok: false, mensagem: `${c.nome}: não consegui ler os commits de ${c.branch} e de origin/${c.base}: ${sha.saida || baseSha.saida}` }
      if (!git(c.pasta, ['merge-base', '--is-ancestor', `origin/${c.base}`, c.branch]).ok) {
        const mescla = mesclarSemTocarNoClone(c.pasta, baseSha.saida, sha.saida)
        if (!mescla.ok) return { ok: false, mensagem: recusaPorConflito(c.nome, c.branch, c.base, mescla) }
      }
      const andou = git(c.pasta, ['rev-list', '--count', `${c.branch}..origin/${c.base}`])
      const arquivos = git(c.pasta, ['diff', '--name-only', `origin/${c.base}...${c.branch}`])
      alvos.push({
        nome: c.nome,
        pasta: c.pasta,
        branch: c.branch,
        base: c.base,
        sha: sha.saida,
        commits: commits.slice(0, LIMITE_COMMITS_NO_GATE),
        pelaPlataforma: { arquivos: arquivos.ok ? arquivos.saida.split('\n').filter(Boolean) : [], baseAndou: andou.ok ? Number(andou.saida) || 0 : 0 }
      })
      continue
    }
    if (!git(c.pasta, ['merge-base', '--is-ancestor', `origin/${c.base}`, c.branch]).ok) {
      atrasados.push(`${c.nome} (\`${c.base}\`)`)
      continue
    }
    const sha = git(c.pasta, ['rev-parse', c.branch])
    if (!sha.ok) return { ok: false, mensagem: `${c.nome}: não consegui ler o commit de ${c.branch}: ${sha.saida}` }
    alvos.push({ nome: c.nome, pasta: c.pasta, branch: c.branch, base: c.base, sha: sha.saida, commits: commits.slice(0, LIMITE_COMMITS_NO_GATE) })
  }
  if (atrasados.length) {
    return {
      ok: false,
      mensagem: `a base andou depois que a branch nasceu em: ${atrasados.join(', ')} — o merge só é feito por fast-forward. Antes de concluir, abra uma fase em cada um desses repositórios para trazer a base para dentro da branch (\`git fetch origin\` e \`git merge origin/<base>\`), resolver conflitos se houver e rodar os testes; consolide e chame concluir_atividade de novo. O Jean só é perguntado sobre o merge quando todos os repositórios dão fast-forward.`
    }
  }
  return { ok: true, alvos, fora }
}

/** O docker desta máquina conhece a imagem? (`docker image inspect`; sem docker, ou sem daemon, é "não".) */
function imagemDockerExiste(imagem: string): boolean {
  try {
    execFileSync('docker', ['image', 'inspect', imagem], { stdio: 'ignore', timeout: 30_000 })
    return true
  } catch {
    return false
  }
}

/** O texto dos hooks do repositório: `captainhook.json`, `.husky/*` e os hooks do git (sem os `.sample`). */
function textosDosHooks(pasta: string): string[] {
  const arquivos: string[] = [join(pasta, 'captainhook.json')]
  const lista = (dir: string, sufixosFora: string[] = []): void => {
    try {
      for (const n of readdirSync(dir)) if (!sufixosFora.some((s) => n.endsWith(s))) arquivos.push(join(dir, n))
    } catch {
      /* a pasta não existe: sem hooks ali */
    }
  }
  lista(join(pasta, '.husky'))
  // Onde o git guarda os hooks DESTE clone (vale também com `core.hooksPath` e com worktree).
  const hooks = git(pasta, ['rev-parse', '--git-path', 'hooks'])
  lista(hooks.ok && hooks.saida ? resolve(pasta, hooks.saida) : join(pasta, '.git', 'hooks'), ['.sample'])
  const textos: string[] = []
  for (const arq of arquivos) {
    try {
      if (statSync(arq).isFile() && statSync(arq).size < 256 * 1024) textos.push(readFileSync(arq, 'utf8'))
    } catch {
      /* sem o arquivo, ou ilegível: não tem imagem para conferir ali */
    }
  }
  return textos
}

/**
 * Decisão do Jean (2026-10-24): antes de fazer o merge, confere as imagens docker que o repositório precisa. O hook de
 * pre-push da Ctrle7Api (CaptainHook) roda dentro de `ctrle7-php85-test-git:latest`, e a limpeza diária do docker tinha apagado
 * a tag: o merge falhou DEPOIS do ok do Jean, com um erro de hook difícil de ler. Aqui a falta vira uma mensagem que diz o que
 * reconstruir. Olha as imagens do comando de teste do `ambientes.json` e as dos hooks. `null` quando nenhuma falta.
 */
function imagensQueFaltamParaOMerge(opts: OpcoesArquiteta, atividades: AtividadeService, alvos: readonly AlvoDoMerge[]): string | null {
  const existe = opts.imagemDockerExiste ?? imagemDockerExiste
  const dockerfiles = (() => {
    try {
      return readdirSync(opts.base)
    } catch {
      return []
    }
  })()
  const linhas: string[] = []
  for (const m of alvos) {
    const dosHooks = textosDosHooks(m.pasta).flatMap(imagensDockerDoTexto)
    const doTeste = comandosDeTesteDaAtividade(opts, atividades, m.pasta).flatMap(imagensDockerDoTexto)
    const porImagem = new Map<string, string>()
    for (const i of doTeste) porImagem.set(i, `o teste de ${m.nome}`)
    for (const i of dosHooks) porImagem.set(i, `o hook de ${m.nome}`)
    for (const imagem of imagensFaltando([...porImagem.keys()], existe)) {
      const receita = dockerfilesParaImagem(imagem, dockerfiles)
      const reconstruir = receita.length
        ? `Reconstrua com ${receita.map((d) => `~/mikoshi-ponte/${d}`).join(' ou ')}`
        : 'Reconstrua a imagem (não achei um Dockerfile em ~/mikoshi-ponte)'
      linhas.push(`A imagem \`${imagem}\` não existe nesta máquina (${porImagem.get(imagem)} precisa dela). ${reconstruir} e repita o merge.`)
    }
  }
  return linhas.length ? `nada foi mergeado. ${linhas.join(' ')}` : null
}

/**
 * §2.4: confere tudo de novo (a base pode ter andado enquanto o Jean lia) e
 * só então faz o push de cada um. Falha no meio: diz o que entrou e o que não.
 */
function fazerMerge(
  alvos: AlvoDoMerge[],
  titulo = ''
): { ok: true; feitos: Record<string, { base: string; sha: string; em: string }>; modos: Record<string, 'fast-forward' | 'merge'> } | { ok: false; mensagem: string } {
  for (const m of alvos) {
    const fetch = git(m.pasta, ['fetch', 'origin', m.base])
    const agora = git(m.pasta, ['rev-parse', m.branch])
    // No merge pela plataforma a base PODE ter andado (é o caso normal do Ctrle): o que não pode é a branch mudar.
    const baseOk = m.pelaPlataforma ? true : git(m.pasta, ['merge-base', '--is-ancestor', `origin/${m.base}`, m.sha]).ok
    if (!fetch.ok || !agora.ok || agora.saida !== m.sha || !baseOk) {
      return { ok: false, mensagem: `nada foi mergeado: ${m.nome} mudou desde o pedido de ok (a base andou ou a branch ganhou commit). Chame concluir_atividade de novo para o Jean ver a lista atual.` }
    }
  }
  const feitos: Record<string, { base: string; sha: string; em: string }> = {}
  const modos: Record<string, 'fast-forward' | 'merge'> = {}
  const parou = (i: number, m: AlvoDoMerge, porque: string): { ok: false; mensagem: string } => {
    const entraram = Object.keys(feitos)
    const faltaram = alvos.slice(i + 1).map((x) => x.nome)
    return {
      ok: false,
      mensagem: `o merge de ${m.nome} em \`${m.base}\` falhou: ${porque}.${entraram.length ? ` Já entraram: ${entraram.join(', ')}.` : ' Nenhum repositório foi mergeado.'}${faltaram.length ? ` Não tentados: ${faltaram.join(', ')}.` : ''} A atividade continua aberta; relate ao Jean — se o remoto exige PR na base (política de branch), o merge é dele.`
    }
  }
  for (const [i, m] of alvos.entries()) {
    let aEmpurrar = m.sha
    let modo: 'fast-forward' | 'merge' = 'fast-forward'
    const extra: Parameters<typeof git>[2] = {}
    if (m.pelaPlataforma) {
      // O merge de verdade (decisão do Jean, 2026-10-25), refeito AGORA sobre a base de agora — a que o Jean viu pode ter
      // andado enquanto ele lia o cartão. Nada de `checkout`: o commit do merge nasce de `commit-tree`, sem tocar no clone.
      const baseSha = git(m.pasta, ['rev-parse', `origin/${m.base}`])
      if (!baseSha.ok) return parou(i, m, `não consegui ler origin/${m.base}: ${baseSha.saida}`)
      if (!git(m.pasta, ['merge-base', '--is-ancestor', baseSha.saida, m.sha]).ok) {
        // Já dentro da base (ninguém tem o que mergear) não é o caso aqui: o plano já excluiu quem não tem commit à frente.
        const mescla = mesclarSemTocarNoClone(m.pasta, baseSha.saida, m.sha)
        if (!mescla.ok) return { ok: false, mensagem: `${recusaPorConflito(m.nome, m.branch, m.base, mescla)}${Object.keys(feitos).length ? ` Já entraram: ${Object.keys(feitos).join(', ')}.` : ''}` }
        // 02/11 (decisão do Jean): o repositório do projeto não fala da plataforma — a mensagem diz o merge e o assunto, só.
        const mensagem = `Merge branch '${m.branch}' into ${m.base}${titulo ? `\n\n${titulo}` : ''}`
        const commit = git(m.pasta, ['commit-tree', mescla.arvore, '-p', baseSha.saida, '-p', m.sha, '-m', mensagem])
        if (!commit.ok || !/^[0-9a-f]{40,64}$/.test(commit.saida)) return parou(i, m, `não consegui criar o commit do merge: ${commit.saida || '(sem saída)'}`)
        aEmpurrar = commit.saida
        modo = 'merge'
      }
      extra.env = { GIT_TERMINAL_PROMPT: '0' }
      extra.timeoutMs = 300_000
    }
    // `--no-verify` SÓ aqui: no push da plataforma, depois do ok do Jean no cartão, para a base declarada do repositório,
    // e só quando o gancho que o git rodaria é o da mikoshi-web (que existe para barrar os agentes). Gancho de outra
    // origem roda como sempre. Nenhuma variável de ambiente abre o gancho: não há trinco para um agente descobrir.
    const pulaOGanchoDaMikoshiWeb = m.pelaPlataforma !== undefined && ganchoDePushEDaMikoshiWeb(m.pasta)
    const push = git(m.pasta, ['push', ...(pulaOGanchoDaMikoshiWeb ? ['--no-verify'] : []), 'origin', `${aEmpurrar}:refs/heads/${m.base}`], extra)
    if (!push.ok) return parou(i, m, push.saida || '(sem saída)')
    feitos[m.nome] = { base: m.base, sha: aEmpurrar, em: new Date().toISOString() }
    modos[m.nome] = modo
  }
  return { ok: true, feitos, modos }
}

/**
 * VPN da atividade (decisão do Jean, 09/11): o preview com `"vpn": true` no preview.json liga a VPN do projeto antes do
 * comando — sem timer, até o fim da atividade (`garantirVpnDaAtividade`, ponte/ambiente.mjs). Na atividade do preview ctrle
 * (08/11) as rodadas da QA caíram porque a VPN estava fora e só o Jean a ligava. Devolve o motivo quando não subiu, '' quando
 * subiu ou não precisa. Sem a ponte de ambientes (PC, teste), nada: o comando do preview diz se não alcançou.
 */
async function garantirVpnDoPreview(opts: OpcoesArquiteta, config: ReturnType<typeof lerConfigPreview>): Promise<string> {
  if (!config?.vpn) return ''
  let mod: { garantirVpnDaAtividade?: (pasta: string) => Promise<{ ok: boolean; saida: string }> }
  try {
    mod = await import(CAMINHO_AMBIENTE_MJS)
  } catch {
    return ''
  }
  if (typeof mod.garantirVpnDaAtividade !== 'function') return ''
  const r = await mod.garantirVpnDaAtividade(opts.projeto.pasta)
  return r.ok ? '' : `a VPN do projeto não subiu: ${truncarNaFrase(r.saida, 200)}`
}

/**
 * VPN da atividade: cai no fim dela (decisão do Jean, 09/11). Chamado depois que a atividade fechou (concluída ou cancelada):
 * `vpnFimDaAtividade` só derruba se o projeto não tem mais atividade viva. Falha não segura o fechamento — o vigia de 5 min
 * (`fecharVpnsSemAtividade`) derruba no tique seguinte.
 */
async function derrubarVpnDaAtividade(opts: OpcoesArquiteta): Promise<void> {
  // Só projeto com ficha de VPN: carregar o ambiente.mjs à toa fixa as variáveis dele cedo demais (ele as lê na carga).
  const fichaDaVpn = join(process.env.AMBIENTE_ACESSOS_DIR || join(opts.home, 'acessos'), opts.projeto.apelido, 'vpn', 'config.json')
  if (!existsSync(fichaDaVpn)) return
  try {
    const mod = (await import(CAMINHO_AMBIENTE_MJS)) as { vpnFimDaAtividade?: (pasta: string) => Promise<unknown> }
    if (typeof mod.vpnFimDaAtividade === 'function') await mod.vpnFimDaAtividade(opts.projeto.pasta)
  } catch {
    // sem a ponte de ambientes (PC, teste) ou falha da VPN: o vigia garante
  }
}

/**
 * docs/PLANO-PREVIEW-DA-ATIVIDADE.md: sobe o preview das branches da atividade
 * e devolve a linha do cartão — o link, ou por que não subiu. Sem
 * `preview.json` no projeto, nada (a linha some). Nunca impede o merge.
 */
export async function previewParaOGate(opts: OpcoesArquiteta, a: Atividade, esperaDoAmbienteMs?: number): Promise<string> {
  let config: ReturnType<typeof lerConfigPreview>
  try {
    config = lerConfigPreview(opts.projeto.pasta)
  } catch (err) {
    return `\n\n**Preview:** não subiu — ${String(err)}`
  }
  if (!config) return ''
  // 16/11 (rodada 9, item 7a): atividade sem quem use o ambiente (só documentação) tira o cartão do merge SEM subir nem esperar nada: o cartão da atividade real
  // de documentação esperou 10 min (a subida do cartão derrubou o pré-aquecimento e refez o banco do zero) por um preview de texto.
  if (config.ambienteDaAtividade?.repositorios.length) {
    const semUso = ambienteDaAtividadeTemQuemUse(opts, a)
    if (!semUso.usa) return `\n\n**Preview:** ${semUso.motivo}.`
  }
  // 10/11: com a homologação já no código final desta atividade, o preview (341 s a cada cartão) não mostra nada que ela não mostre.
  if (opts.base) {
    let entradas: EntradaDoIndice[] = []
    try {
      entradas = entradasDaAtividade(opts.base, opts.projeto.apelido, a.slug, { existsSync, readFileSync })
    } catch {
      entradas = []
    }
    const emDia = ambienteDeTesteEmDia({ entradasDoIndice: entradas, fases: a.fases, slug: a.slug, ambientesDosRepositorios: ambientesDosRepositoriosDaFicha(opts.projeto.pasta) })
    if (emDia) return `\n\n**Preview:** não subi — \`${emDia.ambiente}\` já tem o código final desta atividade (publicação das ${horaLocal(emDia.em)}); teste lá.`
  }
  // 15/11 (ambiente por atividade): com o ambiente da atividade de pé, o cartão do merge usa ELE — varrer e subir de novo derrubaria o que a QA provou.
  if (config.ambienteDaAtividade?.repositorios.length) {
    const espera = await esperarAmbiente(a.pasta, esperaDoAmbienteMs ? { tetoMs: esperaDoAmbienteMs } : {})
    const noAr = previewDePe(a.pasta)
    if (noAr && lerRegistroDoAmbiente(a.pasta)?.estado === 'de-pe') return `\n\n**Preview:** [abrir o sistema desta branch](${urlDoPreviewParaOCartao(noAr.url)}) — pelo túnel da plataforma; cai quando você responder.`
    // 16/11 (rodada 9, itens 7a e 7b): o ambiente ainda MONTA (a primeira subida, com a cópia do banco, passa dos 150 s de espera): o cartão sai sem o link e diz o
    // motivo. NÃO varre nem sobe outro: foi o que derrubou o pré-aquecimento a 6 min de dump e refez tudo do zero (13:37:30Z), com o cartão preso 10 min.
    if (espera.esgotou) {
      return `\n\n**Preview:** o ambiente da atividade ainda está sendo montado (${lerRegistroDoAmbiente(a.pasta)?.estado ?? 'subindo'}; a primeira subida monta a cópia do banco e passa dos ${Math.round(ESPERA_DO_AMBIENTE_MS / 1000)} s que o cartão espera) — sem o link por ora; a plataforma não o derruba nem sobe outro.`
    }
  }
  const repo = config.repositorio ? repositorioPorNome(opts.projeto, config.repositorio) : undefined
  if (config.repositorio && !repo) return `\n\n**Preview:** não subiu — o repositório "${config.repositorio}" do preview.json não existe neste projeto`
  // Cada repositório na branch da atividade; o que ela não tocou, na base dele.
  const refs: Record<string, string> = ehMultiRepo(opts.projeto)
    ? Object.fromEntries((opts.projeto.repositorios ?? []).map((r) => [r.nome, a.branches?.[r.nome] ?? baseDoRepositorio(a, r) ?? 'HEAD']))
    : { [basename(opts.projeto.pasta)]: a.branch ?? 'HEAD' }
  // Um preview por projeto: o que sobrou de outra atividade ou sessão cai antes, INCLUSIVE o preview manual (`subir_preview`) desta atividade (rodada 9, 7b: a
  // pasta dela NÃO é poupada aqui, senão o processo vaza depois da conclusão). O ambiente do ciclo que ainda monta não chega até esta linha: o ramo do
  // `ambienteDaAtividade` acima já devolveu o cartão (de pé, ou sem o link se ainda monta) sem varrer nada.
  await varrerPreviews(join(opts.home, 'atividades'), opts.projeto.apelido)
  const semVpn = await garantirVpnDoPreview(opts, config)
  if (semVpn) return `\n\n**Preview:** não subiu — ${semVpn}`
  const r = await subirPreview({ config, cwd: repo?.pasta ?? opts.projeto.pasta, pastaAtividade: a.pasta, slug: a.slug, refs })
  if (!r.ok) return `\n\n**Preview:** não subiu — ${r.motivo} (log: \`${join(a.pasta, 'preview.log')}\`)`
  const horas = Math.round(r.preview.ttlMin / 60)
  return `\n\n**Preview:** [abrir o sistema desta branch](${urlDoPreviewParaOCartao(r.preview.url)}) — pelo túnel da plataforma; cai quando você responder (ou em ${horas} h).`
}

/**
 * Decisão do Jean (2026-10-25, item 2 da reavaliação): o preview também sobe DURANTE as fases, sobre a árvore de
 * trabalho — a tela da mudança era vista só no fim, e os problemas de interface apareciam no review ou depois do merge.
 * Aqui só se decide DE ONDE sai cada repositório: os da atividade, da árvore de trabalho (commitada ou não); o que ela
 * não tocou, da base, como no preview do merge. Quem sobe, derruba e registra é `subirPreviewDaArvore`.
 */
function repositoriosDoPreviewDaArvore(opts: OpcoesArquiteta, a: Atividade): RepoParaOPreview[] {
  if (!ehMultiRepo(opts.projeto)) return [{ nome: basename(opts.projeto.pasta), pasta: opts.projeto.pasta }]
  const daAtividade = new Set(repositoriosDoDiff(opts, a).map((r) => r.nome))
  return (opts.projeto.repositorios ?? []).map((r) => (daAtividade.has(r.nome) ? { nome: r.nome, pasta: r.pasta } : { nome: r.nome, ref: a.branches?.[r.nome] ?? baseDoRepositorio(a, r) ?? 'HEAD' }))
}

/** O que `subir_preview` devolve à Arquiteta: o estado ("de pé" ou "falhou: motivo curto") e a URL. */
async function subirPreviewParaAArquiteta(opts: OpcoesArquiteta, a: Atividade): Promise<{ ok: boolean; texto: string }> {
  const log = join(a.pasta, 'preview.log')
  let config: ReturnType<typeof lerConfigPreview>
  try {
    config = lerConfigPreview(opts.projeto.pasta)
  } catch (err) {
    return { ok: false, texto: `Preview: falhou: ${truncarNaFrase(String(err), 300)}` }
  }
  if (!config) return { ok: false, texto: 'Preview: este projeto não declarou como sobe o sistema (`<.IA>/environment/preview.json`). Sem isso não há preview — prove a mudança pelos testes e diga ao Jean que a tela não foi vista.' }
  const repo = config.repositorio ? repositorioPorNome(opts.projeto, config.repositorio) : undefined
  if (config.repositorio && !repo) return { ok: false, texto: `Preview: falhou: o repositório "${config.repositorio}" do preview.json não existe neste projeto` }
  // 15/11: passa pelo mesmo ciclo do ambiente automático (um subidor só por atividade): se um reinício da plataforma está em curso, este espera por ele.
  const r = await ambienteDaSessao(opts).subirAgora(a)
  if (!r.ok) return { ok: false, texto: `Preview: falhou: ${truncarNaFrase(r.motivo, 300)}\nLog: \`${log}\`` }
  const horas = Math.round(r.preview.ttlMin / 60)
  // PENDENCIAS-V2 D1 (rodada 0 da REIN, 28/10): a QA foi parar na tela "Entrar" do Ctrl-e porque o comoProvar mandava o login da ficha e o
  // preview só abre pela entrada de demonstração. O registro vai em `preview-ativo.json` da pasta da atividade (a ponte lê o mesmo nome):
  // `url` é a raiz do preview, `entrada` a URL de demonstração completa, e o login `preview` ("abrir <entrada>; esperar 'Início'") passa a
  // existir na ficha DA ATIVIDADE para testar_na_tela/ver_tela. Rastro, não condição: falhar aqui não derruba o preview.
  // 15/11: quem grava agora é o ciclo (`ambienteDaAtividade.ts`), com o estado `de-pe` e a foto das árvores.
  const previewAtivo = lerRegistroDoAmbiente(a.pasta) ? { entrada: r.preview.url } : null
  return {
    ok: true,
    texto:
      `Preview: de pé${r.reiniciado ? ' (reiniciado sobre o código atual)' : ''}\nURL: ${r.preview.url}\n` +
      (previewAtivo
        ? `Entrada de demonstração: ${previewAtivo.entrada}\nLOGIN DO PREVIEW: a ficha desta atividade ganhou o login "${LOGIN_DO_PREVIEW}" (abre a entrada acima e espera "${TEXTO_DE_ENTRADA_DO_PREVIEW}"; sem usuário nem senha). Numa URL do preview ele é o padrão de testar_na_tela/ver_tela, e o login da ficha hospedada é recusado lá — o preview não é o sistema de teste. Registrado em ${ARQUIVO_PREVIEW_ATIVO}.\n\n`
        : '\n') +
      `Sobe da ÁRVORE DE TRABALHO de agora, com o que ainda não foi commitado:\n${r.origens.map((o) => `- ${o}`).join('\n')}\n\n` +
      `Dados: só os de demonstração (DemoSeeder), em portas locais da VPS; nada do banco do cliente nem da VPN. ` +
      `Cai sozinho em ${horas} h, no merge, na conclusão ou no cancelamento. Mudou código depois disto? Chame subir_preview de novo — ele reinicia sobre o código atual. Log: \`${log}\``
  }
}

/**
 * 15/11 (ambiente por atividade, etapa 1): o ambiente da atividade é da plataforma. Um controlador por sessão da Arquiteta (uma por projeto,
 * então um ambiente por projeto): sobe na primeira fase de código ok em repositório coberto, reinicia a cada fase ok e na entrega à QA,
 * e cai no fechamento. O estado vai no `preview-ativo.json` (subindo, de-pe, reiniciando, caiu, encerrado), que a web e a prova de tela leem.
 */
const AMBIENTES_DA_SESSAO = new WeakMap<OpcoesArquiteta, AmbienteDaAtividade<Atividade>>()
function ambienteDaSessao(opts: OpcoesArquiteta): AmbienteDaAtividade<Atividade> {
  let x = AMBIENTES_DA_SESSAO.get(opts)
  if (!x) {
    x = criarAmbienteDaAtividade<Atividade>({
      subir: (a) => subirAmbienteDaAtividade(opts, a),
      derrubar: (pasta, o) => {
        esquecerSessaoDoPreview(pasta)
        return derrubarPreview(pasta, opcoesDaDerrubada(opts, o))
      },
      limparCache: apagarCacheDaAtividade,
      emDia: (a) => previewEmDiaComAArvore(a.pasta)
    })
    AMBIENTES_DA_SESSAO.set(opts, x)
  }
  return x
}

/**
 * 15/11 (rodada 3 da REIN): derruba o ambiente de uma atividade SEM sessão da Arquiteta (o `npm run teste -- fechar` de uma rodada travada,
 * na VPS): o mesmo caminho do fim de qualquer atividade — para o preview, apaga a cópia do banco e a `preview-cache` e marca `encerrado`.
 */
export async function derrubarAmbienteDaAtividade(pastaDaAtividade: string, opcoes: OpcoesDaDerrubada = {}): Promise<RelatoDoFechamento> {
  const ambiente = criarAmbienteDaAtividade<{ pasta: string; slug: string }>({
    subir: async () => ({ ok: false, motivo: 'só derruba' }),
    derrubar: (pasta, o) => {
      esquecerSessaoDoPreview(pasta)
      return derrubarPreview(pasta, { ...opcoes, ...(o?.final ? { final: true } : {}) })
    },
    limparCache: apagarCacheDaAtividade
  })
  return ambiente.fechar(pastaDaAtividade)
}

/** Os prefixos de contêiner que o projeto declara (`conteineres` do preview.json) para a derrubada conferir o que o script do preview deixou. */
function opcoesDaDerrubada(opts: OpcoesArquiteta, o?: { final?: boolean }): OpcoesDaDerrubada {
  let prefixos: string[] | undefined
  try {
    prefixos = lerConfigPreview(opts.projeto.pasta)?.conteineres?.prefixos
  } catch {
    prefixos = undefined
  }
  return { ...(o?.final ? { final: true } : {}), ...(prefixos?.length ? { prefixos } : {}) }
}

/**
 * Fechamento do ambiente (merge, conclusão, cancelamento): pelo controlador, que derruba, confere e marca `encerrado`. O que sobrou vai ao diário
 * (`ambiente-derrubado`, com `limpo: false`): "derrubado" só se diz com a conferência feita. Nunca lança.
 */
async function fecharAmbienteDaAtividade(opts: OpcoesArquiteta, pasta: string): Promise<void> {
  try {
    const r = await ambienteDaSessao(opts).fechar(pasta)
    if (!r.limpo || r.resumo.includes('derrubado e conferido')) opts.emitir({ event: 'ambiente-derrubado', limpo: r.limpo, resumo: r.resumo.slice(0, 400) })
  } catch {
    // o fechamento do ambiente nunca derruba a conclusão
  }
}

/** O subidor de verdade do ambiente: derruba o de outra atividade, liga a VPN do projeto e sobe sobre a árvore de trabalho. Nunca lança. */
async function subirAmbienteDaAtividade(opts: OpcoesArquiteta, a: Atividade): Promise<ResultadoDaSubida> {
  let config: ReturnType<typeof lerConfigPreview>
  try {
    config = lerConfigPreview(opts.projeto.pasta)
  } catch (err) {
    return { ok: false, motivo: String(err) }
  }
  if (!config) return { ok: false, motivo: 'o projeto não declarou como sobe o sistema (preview.json)' }
  const repo = config.repositorio ? repositorioPorNome(opts.projeto, config.repositorio) : undefined
  if (config.repositorio && !repo) return { ok: false, motivo: `o repositório "${config.repositorio}" do preview.json não existe neste projeto` }
  // Um preview por projeto (2 CPUs não aguentam dois): o de outra atividade ou sessão cai antes.
  await varrerPreviews(join(opts.home, 'atividades'), opts.projeto.apelido, basename(a.pasta))
  const semVpn = await garantirVpnDoPreview(opts, config)
  if (semVpn) return { ok: false, motivo: semVpn }
  // 15/11 (Onda 0, item 0.2): a atividade que ainda não teve ambiente de pé monta o banco do zero (~5 min): teto de 12 min, não os 6 do reinício.
  const primeiraSubida = !ambienteJaFicouDePe(lerRegistroDoAmbiente(a.pasta))
  const r = await subirPreviewDaArvore({ config, cwd: repo?.pasta ?? opts.projeto.pasta, pastaAtividade: a.pasta, slug: a.slug, repos: repositoriosDoPreviewDaArvore(opts, a), primeiraSubida })
  return r.ok ? { ok: true, preview: r.preview, origens: r.origens, reiniciado: r.reiniciado, ...(config.repositorio ? { repositorio: config.repositorio } : {}) } : { ok: false, motivo: r.motivo }
}

/**
 * Fase de código ok: dispara o ambiente (em segundo plano) se o projeto declarou `ambienteDaAtividade` e a fase tocou um repositório coberto.
 * Fase de documentação, só de comentário, de ambiente, de medição ou que só mexeu em teste não dispara (`ehFaseDeCodigoOk`).
 */
function dispararAmbienteNaFase(opts: OpcoesArquiteta, a: Atividade, fase: Fase): void {
  // 15/11 (etapa 2): a verificação desta fase já reiniciou o ambiente sobre o código dela (para o ensaio de API); reiniciar de novo
  // ao julgar "ok" repetiria ~30 s de subida sobre a mesma árvore.
  if (REINICIO_DA_VERIFICACAO.get(a.pasta) === fase.numero) {
    REINICIO_DA_VERIFICACAO.delete(a.pasta)
    return
  }
  try {
    const cobertos = lerConfigPreview(opts.projeto.pasta)?.ambienteDaAtividade?.repositorios
    if (!cobertos?.length) return
    const tocados = repositoriosDoDiff(opts, a).map((r) => r.nome)
    if (!faseDisparaAmbiente(cobertos, fase, { multi: ehMultiRepo(opts.projeto), nomeDaPasta: basename(opts.projeto.pasta), tocadosPelaAtividade: tocados })) return
    ambienteDaSessao(opts).aoFaseDeCodigoOk(a)
  } catch {
    // o ambiente é conforto: nunca derruba o julgamento da fase
  }
}

/** Pasta da atividade -> número da fase cuja verificação reiniciou o ambiente (consumido por `dispararAmbienteNaFase`). */
const REINICIO_DA_VERIFICACAO = new Map<string, number>()

/** A sessão da Api do ambiente de pé desta atividade, no formato que o `chamar_api` da QA espera (o valor nunca sai dali). */
function sessaoDaApiDoPreviewDe(opts: OpcoesArquiteta, a: { pasta: string }): (renovar: boolean) => Promise<{ ok: true; token: string } | { ok: false; motivo: string }> {
  return async (renovar) => {
    let config: ReturnType<typeof lerConfigPreview> = null
    try {
      config = lerConfigPreview(opts.projeto.pasta)
    } catch {
      config = null
    }
    const r = await obterSessaoDoPreview(a.pasta, { renovar, ...(config?.apiDoAmbiente ? { config: config.apiDoAmbiente } : {}) })
    return r.ok ? { ok: true, token: r.token } : { ok: false, motivo: r.motivo }
  }
}

/**
 * 15/11 (ambiente por atividade, etapa 2): o ensaio de API da verificação da fase. Reinicia o ambiente sobre o código que o dev acabou de
 * escrever e chama as rotas do plano (`ensaio:` e `depois:` do comoProvar). Nunca lança: o que der errado vira linha, não derruba a fase.
 */
function ensaioDaFaseDaVerificacao(opts: OpcoesArquiteta, a: Atividade, fase: Fase): Promise<ResultadoDoEnsaio> {
  let config: ReturnType<typeof lerConfigPreview> = null
  try {
    config = lerConfigPreview(opts.projeto.pasta)
  } catch {
    config = null
  }
  const cobertos = config?.ambienteDaAtividade?.repositorios
  let semEnsaio: string | undefined
  if (!cobertos?.length) semEnsaio = 'o projeto não declara ambiente da atividade (preview.json): sem ambiente, sem ensaio'
  else {
    try {
      const tocados = repositoriosDoDiff(opts, a).map((r) => r.nome)
      semEnsaio = motivoDeNaoDispararAmbiente(cobertos, { ...fase, estado: 'ok' }, { multi: ehMultiRepo(opts.projeto), nomeDaPasta: basename(opts.projeto.pasta), tocadosPelaAtividade: tocados }) ?? undefined
    } catch (err) {
      semEnsaio = `não consegui saber se a fase toca repositório coberto (${String(err).slice(0, 120)}): sem ensaio`
    }
  }
  return rodarEnsaioDaFase({
    pasta: a.pasta,
    comoProvar: fase.comoProvar,
    ...(semEnsaio ? { semEnsaio } : {}),
    reiniciar: () => {
      REINICIO_DA_VERIFICACAO.set(a.pasta, fase.numero)
      return ambienteDaSessao(opts).reiniciarDaFase(a)
    },
    ...(config?.apiDoAmbiente ? { config: config.apiDoAmbiente } : {})
  }).catch((err): ResultadoDoEnsaio => ({ resultado: null, linha: `(ensaio de API: erro interno, nada foi conferido: ${String(err).slice(0, 160)})`, rotas: 0, verde: null }))
}

/**
 * 16/11 (rodada 9, item 7): o plano desta atividade tem quem use o ambiente (fase de repositório coberto que não é só texto, fase de ambiente, ou QA com
 * critério de tela ou API)? Vale para os três pontos que o sobem: o pré-aquecimento do ok do plano, o reinício da entrega à QA e o preview do cartão do merge.
 */
export function ambienteDaAtividadeTemQuemUse(opts: OpcoesArquiteta, a: Atividade): ReturnType<typeof ambienteTemQuemUse> {
  let provaPor: string[] = []
  try {
    const sj = lerSpec(a.pasta)
    if (sj.ok && sj.valor) provaPor = sj.valor.criterios.map((c) => c.provaPor)
  } catch {
    provaPor = []
  }
  return ambienteTemQuemUse({ fases: a.fases, cobertura: coberturaDoAmbienteDe(opts), qaExigida: a.qa?.exigida === true, provaPorDosCriterios: provaPor })
}

/**
 * 15/11 (rodada 2 da REIN, item 2): no ok do plano o ambiente sobe em segundo plano com a árvore de agora (a base). A 1ª subida levou 308 s
 * (dump do banco + build) contra 35 s do reinício com a cópia reaproveitada; assim a fase de código ok depois disso faz reinício, não subida do
 * zero. Não bloqueia nada: falha vira só o registro `caiu` (com o motivo) e um evento no diário. Projeto sem `ambienteDaAtividade` não faz nada.
 */
export function preAquecerAmbienteNoOkDoPlano(opts: OpcoesArquiteta, a: Atividade): void {
  try {
    const cobertos = lerConfigPreview(opts.projeto.pasta)?.ambienteDaAtividade?.repositorios
    if (!cobertos?.length) return
    // 16/11 (rodada 9, item 7): plano sem quem use o ambiente não o pré-aquece (a atividade de documentação gastou 6 min de dump à toa).
    if (!ambienteDaAtividadeTemQuemUse(opts, a).usa) return
    void ambienteDaSessao(opts)
      .subirAgora(a)
      .then((r) => {
        // A parada que a própria plataforma pediu não é falha do ambiente: o motivo diz isso.
        const queda = r.ok ? null : motivoDaQueda(r.motivo)
        opts.emitir({ event: 'ambiente-preaquecido', ok: r.ok, ...(queda ? { motivo: queda.motivo.slice(0, 260), ...(queda.paradaPelaPlataforma ? { paradaPelaPlataforma: true } : {}) } : {}) })
      })
      .catch(() => {})
  } catch {
    // o ambiente é conforto: nunca derruba o ok do plano
  }
}

/** Entrega à QA: o ambiente reinicia no código final (e grava a foto dele) quando o projeto declarou o ambiente e a atividade tocou um repositório coberto. */
export function reiniciarAmbienteNaEntregaAQa(opts: OpcoesArquiteta, a: Atividade): void {
  try {
    const cobertos = lerConfigPreview(opts.projeto.pasta)?.ambienteDaAtividade?.repositorios
    if (!cobertos?.length) return
    const tocados = ehMultiRepo(opts.projeto) ? repositoriosDoDiff(opts, a).map((r) => r.nome) : [basename(opts.projeto.pasta)]
    if (!faseTocaRepositorioCoberto(cobertos, undefined, tocados)) return
    if (!ambienteDaAtividadeTemQuemUse(opts, a).usa) return
    ambienteDaSessao(opts).aoEntregarParaQa(a)
  } catch {
    // idem
  }
}

/**
 * 15/11 (ambiente por atividade, etapa 3a): quais repositórios o ambiente da atividade cobre, e como a fase diz o repositório. `null` quando o
 * projeto não declarou `ambienteDaAtividade` (a simulação e os projetos de antes): nada muda para eles.
 */
function coberturaDoAmbienteDe(opts: OpcoesArquiteta): CoberturaDoAmbiente | null {
  try {
    const cobertos = lerConfigPreview(opts.projeto.pasta)?.ambienteDaAtividade?.repositorios
    return cobertos?.length ? { cobertos, multi: ehMultiRepo(opts.projeto), nomeDaPasta: basename(opts.projeto.pasta) } : null
  } catch {
    return null
  }
}

/**
 * 15/11 (etapa 3a): as provas da QA que deixaram de valer porque o código de repositório coberto mudou depois do veredito (`provasInvalidadasPelaMudanca`).
 * Vazio sem cobertura, sem veredito legível ou sem fase nova.
 */
function provasInvalidadasDaAtividade(opts: OpcoesArquiteta, a: Atividade): { ids: string[]; fases: number[] } {
  const cobertura = coberturaDoAmbienteDe(opts)
  if (!cobertura) return { ids: [], fases: [] }
  const qa = lerQa(a.pasta)
  const spec = lerSpec(a.pasta)
  return provasInvalidadasPelaMudanca({
    qa: qa.ok ? qa.valor : null,
    fases: a.fases,
    cobertura,
    idsDeCodigo: spec.ok && spec.valor ? spec.valor.criterios.filter((c) => c.provaPor === 'codigo').map((c) => c.id) : [],
    registro: lerRegistroDoAmbiente(a.pasta)
  })
}

/** 16/11 (rodada 8, item 1): a entrega toca repositório coberto? Síncrono, para as recusas baratas saberem antes da espera do ambiente. */
function entregaTocaRepositorioCoberto(opts: OpcoesArquiteta, a: Atividade): boolean {
  const cobertura = coberturaDoAmbienteDe(opts)
  if (!cobertura) return false
  let tocados: string[]
  try {
    tocados = ehMultiRepo(opts.projeto) ? repositoriosDoDiff(opts, a).map((r) => r.nome) : [basename(opts.projeto.pasta)]
  } catch {
    tocados = a.fases.map((f) => f.repositorio ?? '').filter(Boolean)
  }
  return faseTocaRepositorioCoberto(cobertura.cobertos, undefined, tocados)
}

/**
 * 15/11 (etapa 3a): a entrega à QA numa atividade que TOCA repositório coberto exige o ambiente da atividade de pé. Espera a montagem em curso
 * (um reinício da fase que acabou de fechar) antes de olhar o registro e o processo.
 */
async function situacaoDoAmbienteDaEntrega(opts: OpcoesArquiteta, a: Atividade): Promise<SituacaoDoAmbienteNaEntrega> {
  if (!entregaTocaRepositorioCoberto(opts, a)) return { coberta: false }
  await esperarAmbiente(a.pasta)
  return situacaoDoAmbienteNaEntrega(lerRegistroDoAmbiente(a.pasta), previewDePe(a.pasta) !== null, true)
}

/**
 * D1: o preview de pé desta atividade como a QA/Arquiteta o veem na ficha — só quando o processo está vivo (`previewDePe`) E o
 * `preview-ativo.json` existe; preview caído não dá login nenhum.
 */
function previewAtivoDaAtividade(pastaDaAtividade: string): PreviewAtivo | null {
  return previewDePe(pastaDaAtividade) ? lerPreviewAtivo(pastaDaAtividade) : null
}

/** D1: a atividade "tem preview" para o aviso do plano — o projeto declara `preview.json`, ou já há `preview-ativo.json` na pasta. */
export function projetoTemPreview(opts: OpcoesArquiteta, pastaDaAtividade: string): boolean {
  try {
    if (lerConfigPreview(opts.projeto.pasta)) return true
  } catch {
    // preview.json torto: conta pelo registro da atividade
  }
  return existsSync(join(pastaDaAtividade, ARQUIVO_PREVIEW_ATIVO))
}

/**
 * O lembrete do preview no fim de uma fase que mexe em interface (item 2 da reavaliação). `durante` vai no retorno de
 * `executar_fase`, antes de marcar a fase; `fechando`, no de `marcar_fase` "ok", e só se não houver preview de pé — quem
 * já subiu e provou não precisa ouvir de novo. Vazio quando a fase não toca interface ou o projeto não declarou preview.
 */
function lembreteDoPreviewNaFase(opts: OpcoesArquiteta, a: Atividade, fase: Fase, momento: 'durante' | 'fechando'): string {
  let config: ReturnType<typeof lerConfigPreview>
  try {
    config = lerConfigPreview(opts.projeto.pasta)
  } catch {
    return ''
  }
  if (!faseTocaInterface(config, fase, arquivosDaAtividade(opts, a) ?? [])) return ''
  // 15/11: repositório coberto pelo ambiente da atividade — a plataforma sobe e reinicia sozinha; ninguém precisa lembrar de subir_preview.
  if (config?.ambienteDaAtividade && faseTocaRepositorioCoberto(config.ambienteDaAtividade.repositorios, fase.repositorio, [])) return ''
  const emPe = previewDePe(a.pasta)
  if (momento === 'fechando') {
    if (emPe) return ''
    return '\n\n**Preview (tela):** esta fase mexeu na interface e não há preview de pé. Se a tela dela ainda não foi vista, suba com `subir_preview` e prove com `testar_na_tela` antes de seguir — achar o problema agora custa uma fase; achar no review ou depois do merge custa uma atividade.'
  }
  const antigo = emPe ? ` Há um preview de pé desde ${emPe.subiuEm.slice(11, 16)} UTC, de ANTES desta fase: suba de novo para ele refletir o código de agora.` : ''
  return `\n\n**Preview (tela):** esta fase mexe na interface e o projeto sabe subir o sistema. Antes de marcar_fase, você pode subir o preview com \`subir_preview\` (Web e Api da árvore de trabalho, com dados de demonstração, já com o que esta fase mudou — commitado ou não) e provar a tela com \`testar_na_tela\`.${antigo}`
}

/**
 * Os caminhos do `revisar_mudanca` em texto — ou, com a lista vazia (26/10: atividade de publicação, sem commit nem arquivo
 * tocado), o que o revisor e o REVIEW.md passam a ler no lugar: não há caminho, o que se revisa são as evidências.
 */
function listaDeCaminhos(caminhos: string[]): string {
  if (caminhos.length) return caminhos.map((c) => `\`${c}\``).join(', ')
  return 'nenhum — a atividade não tem commits nem arquivos tocados; revise as EVIDÊNCIAS (provas/, observações, publicação, consultas ao ambiente) contra a SPEC'
}

/**
 * A atividade não tem diff versionado. O que o git mede manda: zero arquivos
 * mudados, em todos os repositórios da atividade. Sem medida: num projeto com
 * vários, nenhum repositório da atividade; numa pasta só, o plano — toda fase
 * de ambiente ou já existente (ou fase nenhuma). Fase de código sem medida
 * não é "sem diff": vale a regra cheia do final.
 */
function atividadeSemDiff(opts: OpcoesArquiteta, a: Atividade): boolean {
  const mudou = arquivosDaAtividade(opts, a)
  if (mudou !== null) return mudou.length === 0
  // Sem medida num projeto com vários: sem repositório da atividade, não há o que mudou.
  if (ehMultiRepo(opts.projeto)) return repositoriosDoDiff(opts, a).length === 0
  return a.fases.every((f) => f.tipo === 'ambiente' || f.origem === 'ja-existia')
}

/**
 * O ok do Jean para fechar uma atividade que não tem merge (2026-10-22). Antes
 * ela fechava sozinha: na prova da entrada da REIN (0.3) a Arquiteta fechou o
 * C2 e o C8 por ausência no log sem conferir o nível de log, e a devolução que
 * o Jean faria não teve onde entrar. Só nos projetos em que o merge já passa
 * pelo ok dele (`mergeComGate`): nos de deploy autônomo a conclusão continua
 * sem gate, como ele decidiu.
 */
async function okDaConclusaoSemMerge(
  opts: OpcoesArquiteta,
  a: Atividade,
  resultado: string,
  roteiroTeste: string | undefined,
  bloco: string,
  porque: string,
  linha?: string
): Promise<{ ok: true; bloco: string; linha?: string } | { ok: false; mensagem: string }> {
  const resposta = await opts.perguntar({
    tipo: 'gate-conclusao',
    natureza: 'aprovacao',
    rotulo: 'Aprovação · concluir a atividade',
    texto: `**Concluir** — a atividade "${a.titulo}" está pronta para fechar, e ${porque}. Com o seu ok, eu fecho e arquivo a atividade com este resultado.${roteiroTeste?.trim() ? `\n\n**Roteiro para você conferir:**\n\n${roteiroTeste.trim()}` : ''}\n\n---\n\n**Resultado:** ${truncarNaFrase(resultado.trim(), 1500)}`,
    frase: `Posso concluir a atividade "${a.titulo}"? Não há merge.`
  })
  if (resposta.aprovado !== true) {
    return {
      ok: false,
      mensagem: `O Jean NÃO aprovou a conclusão. O que ele respondeu:\n\n${resposta.texto}\n\nA atividade continua aberta. Faça o que ele pediu (conferir de novo, completar o relato, rodar o que faltou) e chame concluir_atividade outra vez.`
    }
  }
  const comentario = resposta.texto.trim() && resposta.texto.trim() !== 'Aprovado pela tela.' ? `: "${truncarNaFrase(resposta.texto.trim(), 200)}"` : ''
  return { ok: true, bloco: `${bloco}\n\n**Conclusão:** com o ok do Jean${comentario}.`, ...(linha ? { linha } : {}) }
}

/**
 * G30 §3: o texto FIXO da recusa do merge numa rodada de teste — a ponte o reconhece no `ferramenta-resultado` de
 * `concluir_atividade` (é o sinal de que a rodada chegou ao gate do merge e o fim da §5 começa). Mudar as primeiras palavras
 * quebra esse reconhecimento: `ponte-arquiteta.mjs` procura por "rodada de teste: sem merge".
 */
export const MENSAGEM_SEM_MERGE_NO_TESTE =
  'rodada de teste: sem merge (G30 §3 — teste nunca mergeia, mesmo com "aprovado" no cartão). A PONTE fecha a rodada agora: ' +
  'mede com `medir --gabarito`, grava MEDICAO.md e a régua, marca a atividade concluída com merge "nao-feito-teste" e a arquiva; ' +
  'as branches ficam só nos clones da VPS, sem push. NÃO chame concluir_atividade de novo nem cancele: encerre o turno.'

/**
 * G30 §3: a marca de teste entra na atividade logo depois de `iniciar`/`assumir`, quando a sessão nasceu com `opts.teste`.
 * Devolve o bloco para a resposta da ferramenta (vazio fora do modo teste). Falha aqui NÃO desfaz a abertura: a atividade
 * segue aberta, sem a marca, e o aviso diz por quê — a ponte, sem a marca no disco, conduz como atividade de verdade.
 */
function blocoDaMarcaDeTeste(opts: OpcoesArquiteta, atividades: AtividadeService): string {
  if (!opts.teste) return ''
  const m = atividades.marcarTeste(opts.teste)
  return m.ok
    ? `\n\nMODO TESTE (G30): ${m.mensagem}. Conduza como numa atividade de verdade; quem responde os cartões é o dublê do Jean.`
    : `\n\n⚠ MODO TESTE (G30): não consegui marcar a rodada de teste na atividade — ${m.mensagem}. A atividade segue como atividade de verdade (com o Jean nos cartões).`
}

/** Um ambiente de teste que volta para a base depois do merge (repositório de outra equipe, merge pela plataforma). */
type PublicacaoDepoisDoMerge = { repositorio: string; base: string; sha: string; ambiente: string }

/**
 * O plano de publicação que volta o clone do ambiente para a base depois do merge: o clone ficou na branch da atividade (a prova
 * rodou nela). `checkout -B` põe a base local exatamente no origin — e aborta sem perder nada se uma mudança local conflitar.
 */
function planoDeVoltarParaABase(p: PublicacaoDepoisDoMerge): { ambiente: string; porque: string; passos: PassoDoPlano[]; conferir: ConferenciaDoPlano[] } {
  const sha7 = p.sha.slice(0, 7)
  return {
    ambiente: p.ambiente,
    porque: `O merge de ${p.repositorio} entrou em ${p.base} (${sha7 || 'sem hash'}). Volto o ${p.ambiente} da branch da atividade para a ${p.base}, onde ele fica entre atividades, e confiro que o commit de lá é o do merge.`,
    passos: [
      { tipo: 'comando', comando: `git fetch origin ${p.base}` },
      // 12/11 (7.7a da REIN): a publicação por troca de pastas deixa a árvore do ambiente "suja" (os arquivos da branch, já
      // iguais aos do merge), e o `checkout -B` sem `-f` falhava com "local changes would be overwritten" — o ambiente ficou no
      // commit antigo e um reset do lado do servidor apagou a rota nova. O `-f` troca pelos arquivos do merge, que são os mesmos.
      { tipo: 'comando', comando: `git checkout -f -B ${p.base} origin/${p.base}` }
    ],
    conferir: [{ comando: 'git log -1 --oneline', ...(sha7 ? { esperado_texto: sha7 } : {}) }]
  }
}

/** O teto de `registrar_prova` (02/11): um relatório que o Jean confere junto do ok, não um documento longo. */
const TETO_DA_PROVA = 8000

/**
 * Os repositórios onde a branch da atividade vai nascer e que estão com mudança não commitada — conferidos ANTES do cartão do plano
 * (02/11). `null` = todos limpos (ou a atividade não cria branch: sem ambiente, numa pasta só).
 */
export function arvoresSujasAntesDoPlano(opts: OpcoesArquiteta, a: Atividade): string | null {
  const alvos: { nome: string; pasta: string }[] = ehMultiRepo(opts.projeto)
    ? [...new Set(a.fases.map((f) => f.repositorio).filter((r): r is string => !!r))]
        .map((nome) => repositorioPorNome(opts.projeto, nome))
        .filter((r): r is RepositorioDoProjeto => !!r && !r.somenteLeitura)
        .map((r) => ({ nome: r.nome, pasta: r.pasta }))
    : a.ambiente
      ? [{ nome: opts.projeto.apelido, pasta: opts.projeto.pasta }]
      : []
  const sujas = alvos.map((r) => ({ ...r, s: git(r.pasta, ['status', '--porcelain']) })).filter(({ s }) => s.ok && s.saida)
  if (!sujas.length) return null
  return (
    `antes do ok: a árvore de ${sujas.map((r) => r.nome).join(', ')} tem mudança não commitada, e a branch da atividade só nasce de árvore limpa — o ok viraria um erro:\n\n` +
    sujas.map((r) => `${r.nome}:\n${r.s.saida}`).join('\n\n') +
    '\n\nNada foi perguntado ao Jean. Descubra de onde veio (git log, o historico.md da atividade anterior: documentação de fundo que abortou?) e pergunte ao Jean (perguntar_ao_jean) o que fazer — guardar num ramo à parte, descartar —, com o diff resumido. Depois chame aprovar_plano de novo.'
  )
}

/**
 * Os repositórios da atividade com arquivo fora do commit: o que o Jean provou na tela (a árvore publicada) não é o que o merge leva.
 * 04/11 (item 3): o commit da Api usava uma classe que não estava nele, e o do Ctrle deixava a rota apontando para o método removido; só
 * uma conferência manual pegou. `null` = tudo commitado. Arquivo protegido do repositório não conta.
 */
/**
 * 16/11 (rodada 6 da REIN, item 1): a assinatura da árvore de trabalho de todos os repositórios que a atividade toca (hash de cada um, juntos).
 * `null` quando algum não dá para medir: aí a fumaça gravada não é herdada, e a entrega pede de novo.
 */
function assinaturaDaArvoreDaAtividade(opts: OpcoesArquiteta, a: Atividade): string | null {
  const pastas: { nome: string; pasta: string }[] = ehMultiRepo(opts.projeto)
    ? Object.keys(a.branches ?? {})
        .map((nome) => repositorioPorNome(opts.projeto, nome))
        .filter((r): r is RepositorioDoProjeto => !!r)
        .map((r) => ({ nome: r.nome, pasta: r.pasta }))
    : [{ nome: opts.projeto.apelido, pasta: opts.projeto.pasta }]
  if (!pastas.length) return null
  const partes: string[] = []
  for (const r of pastas) {
    const h = hashDaArvoreDeTrabalho(r.pasta)
    if (!h) return null
    partes.push(`${r.nome}:${h}`)
  }
  return createHash('sha1').update(partes.join('|')).digest('hex')
}

/**
 * 16/11 (rodada 7): os commits que cada branch da atividade tem além da base (`origin/<base>`, ou a base local se não há remoto), por repositório.
 * `null` quando algum não dá para medir: o desfecho "encerrar sem código" então não vale (não se afirma zero commit sem medir). Sem branch: lista vazia.
 */
export function commitsAlemDaBaseDaAtividade(opts: OpcoesArquiteta, a: Atividade): Array<{ nome: string; commits: number }> | null {
  const alvos = ehMultiRepo(opts.projeto)
    ? repositoriosComBranch(opts, a).map(({ repo, branch }) => ({ nome: repo.nome, pasta: repo.pasta, branch, base: baseDoRepositorio(a, repo) }))
    : a.branch
      ? [{ nome: basename(opts.projeto.pasta), pasta: opts.projeto.pasta, branch: a.branch, base: branchBaseDaAtividade(opts, a) }]
      : []
  const saida: Array<{ nome: string; commits: number }> = []
  for (const r of alvos) {
    if (!r.base) continue // sem base declarada (branch local): vale o que as fases tocaram
    let n = git(r.pasta, ['rev-list', '--count', `origin/${r.base}..${r.branch}`])
    if (!n.ok) n = git(r.pasta, ['rev-list', '--count', `${r.base}..${r.branch}`])
    if (!n.ok) return null
    saida.push({ nome: r.nome, commits: Number(n.saida.trim()) || 0 })
  }
  return saida
}

function arvoresForaDoCommit(opts: OpcoesArquiteta, a: Atividade): string | null {
  const alvos: { nome: string; pasta: string; protegidos: string[] }[] = ehMultiRepo(opts.projeto)
    ? Object.keys(a.branches ?? {})
        .map((nome) => repositorioPorNome(opts.projeto, nome))
        .filter((r): r is RepositorioDoProjeto => !!r && !r.somenteLeitura)
        .map((r) => ({ nome: r.nome, pasta: r.pasta, protegidos: r.protegidos ?? [] }))
    : // 06/11: a branch local da atividade sem ambiente (`criarBranchSemAmbiente`) não vai a merge nem a publicação: a conferência
      // fica de fora, como quando essa atividade não tinha branch. O commit dela é o do fechamento.
      a.branch && a.ambiente
      ? [{ nome: opts.projeto.apelido, pasta: opts.projeto.pasta, protegidos: [] }]
      : []
  const tocados = a.fases.flatMap((f) => f.arquivosTocados ?? [])
  const multi = ehMultiRepo(opts.projeto)
  const sujas = alvos
    .map((r) => {
      const s = git(r.pasta, ['status', '--porcelain'])
      return { ...r, linhas: s.ok ? linhasForaDoCommit(s.saida, tocados, multi ? `${r.nome}/` : '', r.protegidos) : [] }
    })
    .filter((r) => r.linhas.length)
  if (!sujas.length) return null
  return (
    `a árvore tem arquivo fora do commit, e o merge levaria só o que foi commitado:\n` +
    sujas.map((r) => `${r.nome}:\n${r.linhas.join('\n')}`).join('\n\n') +
    '\n\nCommite com a lista explícita (publicar_codigo, ou consolidar no fechamento). Se a mudança não é da atividade, desfaça-a na árvore.'
  )
}

/**
 * O comentário de um ok que na verdade pede mudança ("Ajuste antes do merge", "troque", "falta o C11"). O texto padrão do ok sem
 * comentário ("Aprovado pela tela.") nunca pede. Exportada para o lab.
 */
export function comentarioPedeMudanca(texto: string): boolean {
  const t = texto.trim()
  if (!t || t === 'Aprovado pela tela.') return false
  return /\b(?:ajust\w*|corrij\w*|corrig\w*|troqu\w*|refa[cç]\w*|remov\w*|tir[ea]\b|apague|falta\w*|devolv\w*|n[aã]o\s+(?:fa[cç]a|mergei?e|aprove))\b|antes\s+do\s+merge/i.test(t)
}

/**
 * 09/11 (REIN, proteger o rascunho): num projeto com cartão de merge, `sem_producao_motivo` fechava a atividade sem merge por decisão
 * da própria Arquiteta ("a homologação já foi publicada pela fase 3") — o Jean aprovou um cartão de CONCLUSÃO, o 9d42579 ficou só na
 * branch e precisou de outra atividade para chegar ao homolog. Homologação publicada não é merge. Com commit à frente da base, o
 * motivo só vale depois de o Jean recusar o cartão de merge desta atividade. Exportada para o lab.
 */
export function recusaDoSemMergeSemRecusaDoJean(commitsAMergear: number, mergeRecusadoEm: string | undefined, rodadaDeTeste: boolean): string | null {
  if (rodadaDeTeste || !commitsAMergear || mergeRecusadoEm) return null
  return (
    'sem_producao_motivo recusado: neste projeto o merge é o cartão do Jean, e a branch tem commit à frente da base. Publicar na ' +
    'homologação (ou em teste) NÃO substitui o merge — sem ele, o código provado fica só na branch. Chame concluir_atividade SEM ' +
    'sem_producao_motivo: o cartão de merge abre, e se o Jean não quiser o merge agora ele recusa ali; só então conclua com o motivo.'
  )
}

/**
 * O concluir com `gate-merge`: o plano de merge, o ok do Jean e o merge. Devolve
 * o bloco "Produção" (o mesmo lugar do merge autônomo do GitHub) ou o motivo de
 * a atividade continuar aberta.
 */
/**
 * 10/11 (REIN, card do Cliente): o revisor roda só as ÁREAS do mapa de testes, e a fase de medição do techlead rodou filtros. O
 * `RotasFechadasTest` (fora das áreas) só saiu vermelho na suíte inteira que a plataforma roda antes do cartão de merge — depois da
 * rodada de correção, e o ajuste de uma linha virou atividade nova. A plataforma passa a rodar a suíte INTEIRA de cada repositório de
 * código EM PARALELO ao review final (a da Api leva ~5 min, o review ~9): o vermelho chega junto do veredito, a tempo da correção, e a
 * medida vale no merge se nada mudar depois (`suiteJaMedida`). Os testes rodam no contêiner de teste da ficha, com banco próprio.
 */
/** O repositório (ou o projeto, sem nome) tem comando de suíte declarado. */
function temSuiteNoRepositorio(opts: OpcoesArquiteta, atividades: AtividadeService, nome: string | undefined): boolean {
  const repo = nome ? repositorioPorNome(opts.projeto, nome) : null
  return comandosDeTesteDaAtividade(opts, atividades, repo?.pasta ?? opts.projeto.pasta).length > 0
}

/** 15/11 (rodada 2 da REIN, item 3): a suíte inteira não roda duas vezes na mesma árvore da mesma atividade (ver `suiteDaArvore.ts`). */
// 16/11 (rodada 10, item 3): uma suíte inteira por vez neste processo, e a que falha só por tempo esgotado roda mais uma vez.
const SUITE_DA_ARVORE = criarSuiteDaArvore({ hash: (pasta) => hashDaArvoreDeTrabalho(pasta), executar: (pasta, comando) => executarBruto(pasta, comando, TEMPO_DA_SUITE_NO_FECHAMENTO_MS), soTempoEsgotado })
const rodarSuiteDaArvore = (slug: string, pasta: string, comando: string) => SUITE_DA_ARVORE.rodar(slug, pasta, comando)

/** As suítes adiantadas na entrega à QA, por atividade: o merge espera por elas antes de decidir se precisa rodar de novo. */
const SUITES_ADIANTADAS = new Map<string, Promise<void>[]>()

/**
 * 10/11 (REIN, abas, fichário e Novo cliente): a suíte que envelheceu depois do review (as correções dele) rodava no fechamento, ~2,5
 * min com o Jean esperando o cartão. Na entrega à QA o código já é o final; ela começa ali, em segundo plano, e a medida vale pela hora
 * de início (`iniciadaEm`). Correção que vier no meio a deixa velha, e o merge roda de novo, como antes.
 */
function adiantarSuitesVelhas(opts: OpcoesArquiteta, atividades: AtividadeService, a: Atividade): void {
  const velha = reposComSuiteVelha(a, (nome) => temSuiteNoRepositorio(opts, atividades, nome))
  for (const nome of velha.faltam) {
    if (suiteJaMedida(a, nome, velha.ultimas[nome] ?? '')) continue
    const repo = nome ? repositorioPorNome(opts.projeto, nome) : null
    const pasta = repo?.pasta ?? opts.projeto.pasta
    const comando = comandosDeTesteDaAtividade(opts, atividades, pasta)[0]
    if (!comando) continue
    opts.emitir({ event: 'suite-medida-inicio', repositorio: nome, comando, adiantadaNaQa: true })
    const p = rodarSuiteDaArvore(a.slug, pasta, comando)
      .then(({ saida, codigo, ms, iniciadaEm, compartilhada, repetidaPorTempoEsgotado }) => {
        if (atividades.obterAtiva()?.slug !== a.slug) return
        // Medida compartilhada: quem a rodou já a registrou (a mesma hora de início); registrar de novo só duplicaria.
        const jaRegistrada = (atividades.obterAtiva()?.suitesMedidas ?? []).some((m) => m.repositorio === nome && m.em === iniciadaEm)
        if (compartilhada && jaRegistrada) return
        atividades.registrarSuiteMedida({ repositorio: nome, comando, codigo, ms, resumo: saida.split('\n').slice(-20).join('\n'), iniciadaEm, vermelhos: vermelhosDaSaida(saida), falharam: quantosFalharam(saida), ...(repetidaPorTempoEsgotado ? { repetidaPorTempoEsgotado } : {}) })
        opts.emitir({ event: 'suite-medida', repositorio: nome, comando, codigo, ms, adiantadaNaQa: true, ...(compartilhada ? { compartilhada: true } : {}), ...(repetidaPorTempoEsgotado ? { repetidaPorTempoEsgotado } : {}) })
      })
      .catch(() => undefined)
    SUITES_ADIANTADAS.set(a.slug, [...(SUITES_ADIANTADAS.get(a.slug) ?? []), p])
  }
}

/**
 * Os repositórios cuja suíte inteira a plataforma roda (e mede) em paralelo ao review final: os de fase com código e comando de suíte
 * declarado. 16/11 (rodada 9 da REIN, item 1): o pedido ao revisor precisa saber isto ANTES de a suíte começar, para dizer a ele que não
 * a rode; por isso a decisão mora aqui e serve aos dois.
 */
export function reposDaSuiteEmParaleloAoReview(opts: OpcoesArquiteta, atividades: AtividadeService, a: Atividade): Array<{ nome: string; comando: string; pasta: string }> {
  const comCodigo = a.fases.filter(
    (f) => f.tipo !== 'ambiente' && !f.documentacao && !f.medicao && (f.arquivosTocados?.length ?? 0) > 0 && !(f.arquivosTocados ?? []).every(ehDocumentacaoDeFase)
  )
  const repos = [...new Set(comCodigo.map((f) => f.repositorio ?? ''))]
  return repos.flatMap((nome) => {
    const repo = nome ? repositorioPorNome(opts.projeto, nome) : null
    const pasta = repo?.pasta ?? opts.projeto.pasta
    const comando = comandosDeTesteDaAtividade(opts, atividades, pasta)[0]
    return comando ? [{ nome, comando, pasta }] : []
  })
}

function iniciarSuitesInteiras(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  a: Atividade
): Array<Promise<{ repositorio: string; comando: string; codigo: number; ms: number; resumo: string; vermelhos: string[]; falharam: number | null; repetidaPorTempoEsgotado?: string[] }>> {
  return reposDaSuiteEmParaleloAoReview(opts, atividades, a).flatMap(({ nome, comando, pasta }) => {
    opts.emitir({ event: 'suite-medida-inicio', repositorio: nome, comando, emParaleloAoReview: true })
    return [
      rodarSuiteDaArvore(a.slug, pasta, comando).then(({ saida, codigo, ms, repetidaPorTempoEsgotado }) => ({
        repositorio: nome,
        comando,
        codigo,
        ms,
        resumo: saida.split('\n').slice(-20).join('\n'),
        vermelhos: vermelhosDaSaida(saida),
        falharam: quantosFalharam(saida),
        ...(repetidaPorTempoEsgotado ? { repetidaPorTempoEsgotado } : {})
      }))
    ]
  })
}

/**
 * FLUXO-V3 F4 (30/10, docs/FLUXO-V3.md §4): o que o fechamento deixa para o DOCUMENTADOR DE FUNDO (`observacoes/para-documentar.md`), gravado ANTES
 * de `atividades.concluir` mover a pasta ao backlog. Os repositórios tocados: num projeto com vários, os que têm branch da atividade ou fase ok
 * com arquivo medido neles (`somenteLeitura` vai marcado — o documentador não escreve lá); numa pasta só, a própria pasta do projeto com a base
 * do ambiente. Sem `para_documentar` o arquivo sai só com a parte mecânica e "(a Arquiteta não deixou notas)": o documentador decide pelo diff.
 * Falha ao gravar NÃO segura a conclusão (o merge já aconteceu): vira aviso.
 *
 * 16/11 (rodada 10 da REIN, item 5): também na rodada de teste. A conclusão dela é recusada no cartão do merge ("rodada de teste: sem merge") antes
 * de chegar aqui pelo caminho normal, e o agente de documentação do merge de ensaio rodava sem a lista de arquivos e sem as notas da Arquiteta.
 */
function gravarParaDocumentar(opts: OpcoesArquiteta, a: Atividade, paraDocumentar: string | undefined): void {
  const tocouNaFase = (nome: string): boolean => a.fases.some((f) => f.estado === 'ok' && f.repositorio === nome && (f.arquivosTocados?.length ?? 0) > 0)
  const reposParaDocumentar: RepositorioParaDocumentar[] = ehMultiRepo(opts.projeto)
    ? (opts.projeto.repositorios ?? [])
        .filter((r) => !!a.branches?.[r.nome] || tocouNaFase(r.nome))
        .map((r) => ({ nome: r.nome, pasta: r.pasta, base: baseDoRepositorio(a, r), ...(r.somenteLeitura ? { somenteLeitura: true } : {}), ...(r.escritaSoEm?.length ? { escritaSoEm: r.escritaSoEm } : {}) }))
    : [{ nome: basename(opts.projeto.pasta), pasta: opts.projeto.pasta, base: branchBaseDaAtividade(opts, a) }]
  const notas = (paraDocumentar ?? '').trim()
  try {
    mkdirSync(join(a.pasta, 'observacoes'), { recursive: true })
    writeFileSync(
      join(a.pasta, 'observacoes', ARQUIVO_PARA_DOCUMENTAR),
      textoParaDocumentar({ slug: a.slug, titulo: a.titulo, data: new Date().toISOString(), repositorios: reposParaDocumentar, fases: a.fases, notas }),
      'utf8'
    )
    opts.emitir({ event: 'para-documentar', slug: a.slug, repositorios: reposParaDocumentar.filter((r) => !r.somenteLeitura).map((r) => r.nome), caracteres: notas.length })
  } catch (err) {
    opts.emitir({ event: 'aviso', tipo: 'para-documentar', texto: `não consegui gravar observacoes/${ARQUIVO_PARA_DOCUMENTAR}: ${String((err as Error)?.message ?? err)} — a documentação de fundo desta atividade não vai rodar.` })
  }
}

async function mergeComOkDoJean(
  opts: OpcoesArquiteta,
  atividades: AtividadeService,
  a: Atividade,
  resultado: string,
  semProducaoMotivo: string | undefined,
  roteiroTeste?: string,
  suiteVermelhaAceita?: string,
  paraDocumentar?: string,
  conferencia?: string
): Promise<{ ok: true; bloco: string; linha?: string; publicarDepois?: PublicacaoDepoisDoMerge[]; publicarNaHomologacao?: PublicacaoDaHomologacao[] } | { ok: false; mensagem: string }> {
  const motivo = semProducaoMotivo?.trim()
  const plano = planoDeMerge(opts, a)
  if (motivo) {
    const recusa = recusaDoSemMergeSemRecusaDoJean(plano.ok ? plano.alvos.length : 0, atividades.obterAtiva()?.mergeRecusadoEm ?? a.mergeRecusadoEm, !!a.teste)
    if (recusa) return { ok: false, mensagem: recusa }
    return okDaConclusaoSemMerge(opts, a, resultado, roteiroTeste, `\n\n**Merge:** ⚠ NÃO foi feito. Motivo declarado: ${motivo}`, `não haverá merge: ${motivo}`, 'sem merge')
  }
  if (!plano.ok) return plano
  const notaFora = plano.fora.length ? `\n${plano.fora.map((f) => `- ${f}`).join('\n')}` : ''
  if (!plano.alvos.length) {
    // O porquê vai inteiro no cartão: com o merge de um repositório sendo do Jean (PR), é aí que ele fica sabendo.
    const porque = plano.fora.length ? `não há merge a fazer aqui:${notaFora}\n\n` : 'não há nada a mergear (nenhum commit à frente da base)'
    return okDaConclusaoSemMerge(opts, a, resultado, roteiroTeste, `\n\n**Merge:** nada a mergear.${notaFora}`, porque)
  }

  // 04/11 (itens 3, 4 e 6): o que o cartão de merge não pode esconder do Jean; a Arquiteta resolve antes de ele ver o cartão.
  const foraDoCommit = arvoresForaDoCommit(opts, a)
  if (foraDoCommit) return { ok: false, mensagem: `Antes do cartão de merge: ${foraDoCommit} A atividade continua aberta.` }
  const reloads = Object.entries(a.reloadsPendentes ?? {})
  if (reloads.length) return { ok: false, mensagem: `Antes do cartão de merge: falta o reload em ${reloads.map(([amb, cmd]) => `"${amb}" (\`${cmd}\`)`).join(', ')}, e a prova na tela não vale sem ele. Peça ao Jean por executar_no_ambiente. A atividade continua aberta.` }
  const temSuite = (nome: string | undefined): boolean => temSuiteNoRepositorio(opts, atividades, nome)
  // 10/11: a suíte adiantada na entrega à QA termina antes de decidir o que falta medir.
  const adiantadas = SUITES_ADIANTADAS.get(a.slug)
  if (adiantadas?.length) {
    await Promise.all(adiantadas)
    SUITES_ADIANTADAS.delete(a.slug)
  }
  // 08/11 (6.4 da REIN): a suíte que envelheceu depois do review é medida AQUI, pela plataforma — antes era a fase de medição (uma perna
  // de techlead e dev só para o `npm test`, mais uma perna nova de fechamento: ~9,5 min por uma medida de 2,6). Vermelha, volta à Arquiteta.
  const velha = reposComSuiteVelha(atividades.obterAtiva() ?? a, temSuite)
  for (const nome of velha.faltam) {
    const repo = nome ? repositorioPorNome(opts.projeto, nome) : null
    const pasta = repo?.pasta ?? opts.projeto.pasta
    const comando = comandosDeTesteDaAtividade(opts, atividades, pasta)[0]
    if (!comando) continue
    // Rodada 0 dos vendedores (08/11): a medida que já vale (nada mudou no código depois dela) não roda de novo — eram 4m36 a cada
    // concluir, três vezes, com o mesmo vermelho que já existia.
    let medida = suiteJaMedida(atividades.obterAtiva() ?? a, nome, velha.ultimas[nome] ?? '')
    const reaproveitada = !!medida
    if (!medida) {
      opts.emitir({ event: 'suite-medida-inicio', repositorio: nome, comando })
      const { saida, codigo, ms, repetidaPorTempoEsgotado } = await rodarSuiteDaArvore(a.slug, pasta, comando)
      const resumo = saida.split('\n').slice(-20).join('\n')
      atividades.registrarSuiteMedida({ repositorio: nome, comando, codigo, ms, resumo, vermelhos: vermelhosDaSaida(saida), falharam: quantosFalharam(saida), ...(repetidaPorTempoEsgotado ? { repetidaPorTempoEsgotado } : {}) })
      opts.emitir({ event: 'suite-medida', repositorio: nome, comando, codigo, ms, ...(repetidaPorTempoEsgotado ? { repetidaPorTempoEsgotado } : {}) })
      medida = (atividades.obterAtiva()?.suitesMedidas ?? []).slice(-1)[0] ?? { repositorio: nome, comando, codigo, ms, resumo, em: new Date().toISOString() }
    }
    if (medida.codigo === 0 || medida.aceitaPeloJean) continue
    // 11/11 (F4): os mesmos vermelhos que o Jean já aceitou neste repositório, em arquivo que a atividade não tocou, não viram cartão.
    const tocadosNoRepo = (atividades.obterAtiva() ?? a).fases.filter((f) => (f.repositorio ?? '') === nome).flatMap((f) => f.arquivosTocados ?? [])
    const conhecidos = vermelhosJaConhecidos(medida, atividades.vermelhosJaAceitos(nome), tocadosNoRepo)
    if (conhecidos) {
      const texto = `vermelhos que o Jean já aceitou antes neste repositório, em arquivos que esta atividade não tocou: ${conhecidos.join('; ')}`
      atividades.aceitarSuiteVermelha(medida.em, texto, { jaConhecidos: true })
      opts.emitir({ event: 'suite-vermelha-aceita', repositorio: nome, medidaEm: medida.em, resposta: texto.slice(0, 200), jaConhecidos: true })
      continue
    }
    const hora = medida.em.slice(11, 16)
    if (suiteVermelhaAceita?.trim()) {
      const resposta = respostaQueAceitaVermelho(atividades.obterAtiva()?.perguntasRespondidas, medida.em, suiteVermelhaAceita)
      if (resposta) {
        atividades.aceitarSuiteVermelha(medida.em, resposta)
        opts.emitir({ event: 'suite-vermelha-aceita', repositorio: nome, medidaEm: medida.em, resposta: resposta.slice(0, 200) })
        continue
      }
      return {
        ok: false,
        mensagem: `Antes do cartão de merge: "suite_vermelha_aceita" não bate com nenhuma resposta do Jean dada DEPOIS da medida das ${hora}Z de ${nome || 'o projeto'}. Cite as palavras da resposta dele (o rótulo da opção que ele escolheu basta); sem resposta, pergunte com perguntar_ao_jean. A atividade continua aberta.`
      }
    }
    return {
      ok: false,
      mensagem:
        `Antes do cartão de merge: ${reaproveitada ? `a suíte de ${nome || 'o projeto'} medida pela plataforma às ${hora}Z (nada mudou no código depois; não rodei de novo)` : `a plataforma rodou a suíte de ${nome || 'o projeto'} depois das fases ${velha.fases.join(', ')} (\`${comando}\`, ${Math.round(medida.ms / 1000)} s) e ela`} saiu ${medida.codigo}${medida.repetidaPorTempoEsgotado?.length ? ` (repetida uma vez por tempo esgotado, e o que vale é a segunda rodada; na primeira estouraram: ${medida.repetidaPorTempoEsgotado.slice(0, 8).join('; ')})` : ''}:\n\n\`\`\`\n${medida.resumo.slice(-1200)}\n\`\`\`\n\n` +
        'Compare com a linha de base do review. Falha nova é correção (acrescentar_fase). Falha que já existia vai ao Jean (perguntar_ao_jean); com o ok dele, chame concluir_atividade de novo com `suite_vermelha_aceita` = as palavras da resposta dele — a plataforma confere a resposta e não roda a suíte de novo. Não acrescente fase de medição para isso. A atividade continua aberta.'
    }
  }
  const suiteVelha = suiteVelhaNoMerge(atividades.obterAtiva() ?? a, temSuite)
  if (suiteVelha) return { ok: false, mensagem: `Antes do cartão de merge: ${suiteVelha} A atividade continua aberta.` }

  // 10/11 (REIN, card do Cliente): rota nova e serviço externo passaram pelo Documentar sem nada na base da verdade; o chat lembrou no
  // cartão e o Jean aprovou com comentário — segundo cartão. Segura UMA vez: depois do aviso, a decisão é da Arquiteta.
  const ativaAgora = atividades.obterAtiva() ?? a
  if (!ativaAgora.contratoSemDocumentoAvisadoEm) {
    const daCasa = plano.alvos.filter((m) => !m.pelaPlataforma)
    const contrato = daCasa.flatMap((m) => {
      const r = git(m.pasta, ['diff', `origin/${m.base}...${m.sha}`, '--', '.', ':(exclude)docs'])
      return r.ok ? contratoNovoNoDiff(r.saida).map((x) => `${m.nome}: ${x}`) : []
    })
    const temVerdade = daCasa.some((m) => {
      const r = git(m.pasta, ['diff', '--name-only', `origin/${m.base}...${m.sha}`, '--', 'docs', ':(exclude)docs/.IA'])
      return r.ok && r.saida.trim().length > 0
    })
    if (contrato.length && !temVerdade) {
      atividades.registrarAvisoDeContratoSemDocumento()
      return {
        ok: false,
        mensagem:
          `Antes do cartão de merge: o diff traz contrato novo e a base da verdade (\`docs/\` fora da .IA) não muda neste merge:\n${contrato.map((c) => `- ${c}`).join('\n')}\n\n` +
          'Rota nova e integração com serviço externo são da base da verdade (integracoes/, arquitetura/ do repositório-dono): documente com `documentar` (base "verdade") e chame concluir_atividade de novo. Se não muda contrato de verdade (rota interna, URL que já estava documentada), diga por quê em `documentacao` e chame de novo — este aviso vale uma vez. A atividade continua aberta.'
      }
    }
  }

  // Decisão do Jean (2026-10-24): a imagem que falta é achada ANTES do cartão — ele não aprova o merge para vê-lo falhar
  // e aprovar de novo. Há uma segunda conferência logo antes do push (a imagem pode sumir enquanto ele lê o cartão).
  const faltaImagemAntes = imagensQueFaltamParaOMerge(opts, atividades, plano.alvos)
  if (faltaImagemAntes) return { ok: false, mensagem: `${faltaImagemAntes} A atividade continua aberta.` }

  // Decisão do Jean (2026-10-25): no repositório de outra equipe o cartão diz que o merge é de verdade e mostra os
  // arquivos, além dos commits — a base dele anda sozinha, e o que a branch muda importa tanto quanto o que ela traz.
  const LIMITE_ARQUIVOS_NO_GATE = 15
  const lista = plano.alvos
    .map((m) => {
      const p = m.pelaPlataforma
      const como = p ? `, merge feito pela plataforma (${p.baseAndou ? `merge commit: a base tem ${p.baseAndou} commit(s) que a branch não tem, e o git junta sem conflito` : 'fast-forward'}; sem squash, sem rebase)` : ''
      const arquivos = p?.arquivos.length
        ? `\n  Arquivos que a branch muda (${p.arquivos.length}): ${p.arquivos.slice(0, LIMITE_ARQUIVOS_NO_GATE).map((f) => `\`${f}\``).join(', ')}${p.arquivos.length > LIMITE_ARQUIVOS_NO_GATE ? ` e mais ${p.arquivos.length - LIMITE_ARQUIVOS_NO_GATE}` : ''}`
        : ''
      return `- **${m.nome}**: \`${m.branch}\` → \`${m.base}\` — ${m.commits.length} commit(s)${como}\n${m.commits.map((c) => `  - \`${c.sha}\` ${c.assunto}`).join('\n')}${arquivos}`
    })
    .join('\n')
  const n = plano.alvos.length
  const haMergePelaPlataforma = plano.alvos.some((m) => m.pelaPlataforma)
  // O que vem depois, para o Jean saber que haverá mais um cartão dele (o "Executar" do pull no ambiente de teste).
  const depoisDoMerge = plano.alvos
    .filter((m) => m.pelaPlataforma)
    .map((m) => {
      const amb = ambientesDeTesteDaBase(opts, m.base)
      // 15/11 (3c): o texto segue a ficha de cada ambiente (ok do plano, sem cartão, ou "Executar"), não mais sempre "Executar".
      return amb.map((x) => textoDaVoltaDoTeste({ nome: m.nome, base: m.base, ambiente: x, publicaNoOkDoPlano: fichaDoAmbiente(opts, x)?.publicaNoOkDoPlano === true })).join('\n')
    })
    .filter(Boolean)
  const blocoDepois = depoisDoMerge.length ? `\n\n${depoisDoMerge.join('\n')}` : ''
  // 01/11 (REIN): o roteiro da Arquiteta disse "teste05 em 860a1dfef" quando a 2ª publicação já tinha posto e48b75911. O que está no
  // ar vem do registro (índice do ambiente), não da prosa: a última publicação desta atividade em cada ambiente de teste da base.
  // 02/11: também os repositórios da casa (a Ctrle7Api, publicada na homologação por troca de pasta), não só os de outra equipe.
  // 15/11 (etapa 3b): nos repositórios cobertos pelo ambiente da atividade a homologação é publicada DEPOIS do merge, pelo ok deste cartão.
  const aPublicarNaHomologacao = publicacoesDaHomologacaoDoMerge(opts, plano.alvos)
  // 16/11 (rodada 10, item 10): a guarda de verdade avalia o plano ANTES do ok (sem executar): recusa dela só aparecia depois do merge.
  const guardas = await Promise.all(aPublicarNaHomologacao.map((p) => avaliarPlanoDaPublicacaoPosMerge(opts, p, fichaDoAmbiente(opts, p.ambiente))))
  const blocoPublicacaoDoMerge = blocoDoCartaoDoMergeComAPublicacao(
    aPublicarNaHomologacao.map((p, i) => {
      const ficha = fichaDoAmbiente(opts, p.ambiente)
      const g = guardas[i]
      return { publicacao: p, plano: planoDePublicarDepoisDoMerge(p, ficha), ...(g && !g.ok ? { guarda: { motivo: g.motivo, correcao: g.correcao } } : {}), autorizada: origemDaAutorizacaoDaPublicacao({ publicaNoOkDoPlano: ficha?.publicaNoOkDoPlano === true, ambiente: p.ambiente, temAtividade: true, aposOMerge: true }) === 'merge' }
    }),
    depoisDoMerge.length > 0,
    publicacoesDispensadasDoCartao(opts, plano.alvos)
  )
  const blocoNoAr = noArNosAmbientesDeTeste(opts, atividades, a, plano.alvos.map((m) => m.base), aPublicarNaHomologacao.map((p) => p.ambiente))
  // 11/11 (F4): a suíte vermelha aceita sozinha (os vermelhos que o Jean já tinha aceitado) aparece no cartão, para ele ver o que passou.
  const aceitasSozinhas = (atividades.obterAtiva() ?? a).suitesMedidas?.filter((s) => s.aceitaPeloJean?.startsWith('vermelhos que o Jean já aceitou antes')) ?? []
  const blocoVermelhos = aceitasSozinhas.length
    ? `\n\n**Suíte:** ${aceitasSozinhas.map((s) => `${s.repositorio || 'o projeto'} saiu com ${s.vermelhos?.length ?? 0} vermelho(s) que você já tinha aceitado antes (${(s.vermelhos ?? []).join('; ').slice(0, 300)}); não perguntei de novo`).join(' · ')}.`
    : ''
  // Base da verdade (padrao-ia, 2026-10-19): `docs/` fora da `.IA` só entra com
  // aprovação de uma pessoa na tela — e o ok deste merge é essa aprovação. Por
  // isso o cartão lista esses documentos à parte, para não se perderem no meio
  // dos commits.
  // O repositório de outra equipe (Ctrle) não tem as nossas duas bases: o que ele tem em `docs/` não é base da verdade nossa.
  const verdade = plano.alvos.filter((m) => !m.pelaPlataforma).flatMap((m) => {
    const r = git(m.pasta, ['diff', '--name-only', `origin/${m.base}...${m.sha}`, '--', 'docs', ':(exclude)docs/.IA'])
    return r.ok ? r.saida.split('\n').filter(Boolean).map((c) => `${m.nome}/${c}`) : []
  })
  const blocoVerdade = verdade.length
    ? `\n\n**Base da verdade:** este merge muda ${verdade.length === 1 ? 'um documento' : `${verdade.length} documentos`} da base da verdade — o seu ok aqui é a aprovação ${verdade.length === 1 ? 'dele' : 'deles'}:\n${verdade.map((c) => `- \`${c}\``).join('\n')}`
    : ''
  // G29, decisão 9: a documentação que a Arquiteta escreveu por `documentar` (sem fase) também aparece no cartão — o commit dela leva os
  // arquivos, e o que é da base da verdade já está listado acima; aqui o Jean vê QUEM escreveu o quê, e por quê.
  // 15/11: a documentação da base da verdade que o agente da plataforma escreveu aparece na mesma lista (`a.documentacoes`); se o passo falhou, o aviso destacado vem junto.
  const blocoDocumentar = blocoDaDocumentacaoNoCartao(a.documentacoes ?? []) + blocoParaDocumentarNoCartao(paraDocumentar) + blocoDoAvisoDaDocumentacaoDaVerdade(a.pasta)
  // 14/11 (ponto 3, mudança 3): o que o Jean escreveu nos cartões, atendido e em aberto — ele aprova o merge vendo o destino de cada um.
  // 16/11 (A3): os critérios de código sem prova executada (declarados no plano ou pelo techlead) vão no mesmo bloco, depois dos comentários — o Jean os vê ao aprovar o merge.
  const blocoComentarios = blocoDosComentariosDoJean((atividades.obterAtiva() ?? a).comentariosDoJean) + blocoDosCriteriosSemProvaExecutada((atividades.obterAtiva() ?? a).semProvaExecutada)
  // 14/11 (ponto 3, mudança 1): o chat confere antes do Jean (uma volta só).
  const conf = preparoDaConferencia(atividades.obterAtiva() ?? a, 'gate-merge', conferencia, 'a Arquiteta')
  if (!conf.ok) return { ok: false, mensagem: conf.mensagem }
  const preview = await previewParaOGate(opts, a)
  let resposta: Awaited<ReturnType<OpcoesArquiteta['perguntar']>>
  try {
    resposta = await opts.perguntar({
      ...conf.campos,
      tipo: 'gate-merge',
      natureza: 'aprovacao',
      rotulo: 'Aprovação · merge na base',
      texto: `**Merge na base** — a atividade "${a.titulo}" está pronta para concluir. Com o seu ok, faço o merge (fast-forward${haMergePelaPlataforma ? ', e merge de verdade onde a linha diz' : ''}) ${n === 1 ? 'deste repositório' : `destes ${n} repositórios`}:\n\n${lista}${plano.fora.length ? `\n\n**Fica de fora:**${notaFora}` : ''}${blocoVerdade}${blocoDocumentar}${blocoComentarios}${blocoNoAr}${blocoVermelhos}${blocoDepois}${blocoPublicacaoDoMerge}${preview}${a.teste ? '\n\nrodada de teste: as branches ficam só nos clones da VPS, sem push.' : ''}${roteiroTeste?.trim() ? `\n\n**Roteiro para você testar:**\n\n${roteiroTeste.trim()}` : ''}\n\n---\n\n**Resultado:** ${truncarNaFrase(resultado.trim(), 1200)}`,
      frase: n === 1 ? `Posso fazer o merge do ${plano.alvos[0]!.nome} na ${plano.alvos[0]!.base}?` : `Posso fazer o merge nos ${n} repositórios?`,
      repositorios: plano.alvos.map(({ nome, branch, base, commits }) => ({ nome, branch, base, commits }))
    })
  } finally {
    // Até o merge ou a devolução (decisão do Jean): respondido o gate, cai. 15/11: pelo controlador, que também marca o ambiente `encerrado`.
    await fecharAmbienteDaAtividade(opts, a.pasta)
  }
  // G30 §3, a GUARDA DURA: rodada de teste nunca mergeia — nem com "aprovado" no cartão (o dublê devolve, mas um clique do
  // Jean ou uma resposta prévia relançada chegaria aqui aprovado). O cartão existiu de propósito (é um marco medido e a web o
  // mostra); daqui em diante quem fecha é a PONTE (fim da rodada da §5: mede, grava a régua, arquiva sem merge), não esta
  // ferramenta — por isso a mensagem manda não chamar de novo.
  if (a.teste) {
    gravarParaDocumentar(opts, atividades.obterAtiva() ?? a, paraDocumentar)
    return { ok: false, mensagem: MENSAGEM_SEM_MERGE_NO_TESTE }
  }
  if (resposta.porChat) {
    atividades.registrarConferenciaDoChat('gate-merge', resposta.texto)
    return { ok: false, mensagem: textoDaDevolucaoDoChat('concluir_atividade', resposta.texto) }
  }
  atividades.registrarConferenciaDoChat('gate-merge', null)
  if (resposta.aprovado !== true) {
    atividades.registrarMergeRecusado()
    return {
      ok: false,
      mensagem: `O Jean NÃO autorizou o merge. O que ele respondeu:\n\n${resposta.texto}\n\nA atividade continua aberta e as branches já estão publicadas. Faça o que ele pediu e chame concluir_atividade de novo; se ele pediu para não mergear agora, conclua com "sem_producao_motivo" dizendo isso.`
    }
  }
  // 02/11 (REIN, B1): o Jean colou "Ajuste antes do merge: …" e clicou Aprovar — o merge aconteceu e o dado real de cliente entrou no
  // histórico da base. O merge é o único passo que não volta: um ok cujo comentário pede mudança não vira merge.
  if (comentarioPedeMudanca(resposta.texto)) {
    return {
      ok: false,
      mensagem: `O Jean clicou em Aprovar, mas o comentário dele pede mudança — NÃO fiz o merge:\n\n${resposta.texto}\n\nA atividade continua aberta. Faça o que o comentário pede e chame concluir_atividade de novo (o cartão volta). Se o comentário era só observação, diga isso em uma linha no resultado e chame de novo: o Jean confirma no cartão novo.`
    }
  }
  // Segunda barreira (barata): o hook de pre-push roda no `git push` do merge, e a imagem pode ter sumido enquanto o Jean lia o cartão.
  const faltaImagem = imagensQueFaltamParaOMerge(opts, atividades, plano.alvos)
  if (faltaImagem) return { ok: false, mensagem: `${faltaImagem} A atividade continua aberta.` }
  const merge = fazerMerge(plano.alvos, a.titulo)
  if (!merge.ok) return merge
  atividades.gravarMerges(merge.feitos)
  const linhas = Object.entries(merge.feitos).map(([nome, m]) => {
    const alvo = plano.alvos.find((x) => x.nome === nome)
    const como = merge.modos[nome] === 'merge' ? `merge commit de \`${alvo?.branch}\`, feito pela plataforma; sem squash, sem rebase` : 'fast-forward'
    return `- ${nome}: \`${m.base}\` ← \`${m.sha.slice(0, 7)}\` (${como})`
  })
  // 01/11 (REIN, GET /clientes/{cod}): depois do merge num repositório de outra equipe, o ambiente de teste volta para a base. Antes
  // isto era um texto "falta publicar" na resposta — mas o concluir arquiva a atividade logo em seguida e a sessão termina: o teste05
  // ficou na branch da atividade. Agora quem publica é o próprio concluir (`publicarDepois`), pelo cartão "Executar o plano".
  const publicarDepois: PublicacaoDepoisDoMerge[] = []
  const semAmbiente: string[] = []
  for (const m of plano.alvos.filter((x) => x.pelaPlataforma)) {
    const amb = ambientesDeTesteDaBase(opts, m.base)
    const sha = merge.feitos[m.nome]?.sha ?? ''
    if (!amb.length) {
      semAmbiente.push(`\n${m.nome}: o merge entrou em \`${m.base}\`, mas a ficha da raiz não declara ambiente de teste com escrita e \`branchBase\` \`${m.base}\` — diga ao Jean; não tente outro caminho para publicar.`)
      continue
    }
    for (const ambiente of amb) publicarDepois.push({ repositorio: m.nome, base: m.base, sha, ambiente })
  }
  return {
    ok: true,
    bloco: `\n\n**Merge** (ok do Jean${resposta.texto.trim() ? `: "${truncarNaFrase(resposta.texto.trim(), 200)}"` : ''}):\n${linhas.join('\n')}${notaFora}\n${aPublicarNaHomologacao.length ? 'A publicação na homologação a partir da base é feita pela plataforma logo depois do merge (o resultado vem abaixo).' : 'A publicação a partir da base (deploy) não é feita pela ponte — é do Jean.'}${semAmbiente.join('')}`,
    linha: `merge em ${Object.keys(merge.feitos).join(', ')}`,
    ...(publicarDepois.length ? { publicarDepois } : {}),
    ...(aPublicarNaHomologacao.length ? { publicarNaHomologacao: aPublicarNaHomologacao } : {})
  }
}

/** A ficha do ambiente, como a publicação depois do merge a lê (`undefined` sem ficha legível). */
function fichaDoAmbiente(opts: OpcoesArquiteta, ambiente: string): ReturnType<typeof lerAmbientes>[string] | undefined {
  try {
    return lerAmbientes(opts.projeto.pasta)[ambiente]
  } catch {
    return undefined
  }
}

/** 15/11 (etapa 3b): os ambientes onde o merge dos repositórios COBERTOS se publica depois do ok (a ficha liga o ambiente ao repositório). */
function publicacoesDaHomologacaoDoMerge(opts: OpcoesArquiteta, alvos: readonly AlvoDoMerge[]): PublicacaoDaHomologacao[] {
  const cobertura = coberturaDoAmbienteDe(opts)
  if (!cobertura) return []
  try {
    return publicacoesDepoisDoMerge(mergeadosDosAlvos(alvos), cobertura.cobertos, lerAmbientes(opts.projeto.pasta))
  } catch {
    return []
  }
}

/**
 * 16/11 (rodada 9, item 8): o que o merge de cada alvo muda (o diff da branch contra a base), para a publicação saber que repositório precisa dela. O merge que a
 * plataforma faz já traz a lista; no do Jean (PR), vem do git. Sem como ler, o alvo vai sem a lista e é publicado como antes.
 */
const NOVA_LINHA = String.fromCharCode(10)
function mergeadosDosAlvos(alvos: readonly AlvoDoMerge[]): RepositorioMergeado[] {
  return alvos.map((m) => {
    let arquivos: string[] | undefined = m.pelaPlataforma?.arquivos
    if (!arquivos?.length) {
      const r = git(m.pasta, ['diff', '--name-only', `origin/${m.base}...${m.sha}`])
      arquivos = r.ok ? r.saida.split(NOVA_LINHA).map((l) => l.trim()).filter(Boolean) : undefined
    }
    return { repositorio: m.nome, base: m.base, sha: m.sha, ...(arquivos?.length ? { arquivos } : {}) }
  })
}

/** 16/11 (rodada 9, item 8): o que a receita NÃO publica neste merge, com o porquê (o cartão diz "nada a publicar" ou qual ficou de fora). */
function publicacoesDispensadasDoCartao(opts: OpcoesArquiteta, alvos: readonly AlvoDoMerge[]): ReturnType<typeof publicacoesDispensadasDoMerge> {
  const cobertura = coberturaDoAmbienteDe(opts)
  if (!cobertura) return []
  try {
    return publicacoesDispensadasDoMerge(mergeadosDosAlvos(alvos), cobertura.cobertos, lerAmbientes(opts.projeto.pasta))
  } catch {
    return []
  }
}

/** "No ar agora", do índice do ambiente: a última publicação (ou troca de código no clone) desta atividade em cada ambiente de teste. */
function noArNosAmbientesDeTeste(opts: OpcoesArquiteta, atividades: AtividadeService, a: Atividade, bases: readonly string[], depoisDoMerge: readonly string[] = []): string {
  if (!opts.base) return ''
  let entradas: EntradaDoIndice[] = []
  try {
    entradas = entradasDaAtividade(opts.base, opts.projeto.apelido, a.slug, { existsSync, readFileSync })
  } catch {
    return ''
  }
  // Os ambientes de teste das bases (ficha com branchBase) e, além deles, todo ambiente onde ESTA atividade publicou — a homologação
  // do C7 não declara branchBase (publica por troca de pasta) e ficava fora do bloco (B1 da REIN, 02/11).
  const daFicha = bases.flatMap((b) => ambientesDeTesteDaBase(opts, b))
  const ondePublicou = entradas.filter((e) => e.ok && contaComoPublicacao(e)).map((e) => e.ambiente)
  const ambientes = [...new Set([...daFicha, ...ondePublicou, ...depoisDoMerge])]
  // 12/11: o ambiente que ficou fora da base num merge anterior aparece aqui também — o Jean não aprova contando com ele.
  const fora = avisoDosAmbientesForaDaBase(atividades.ambientesForaDaBase())
  if (!ambientes.length) return fora ? `\n\n${fora}` : ''
  const linhas = ambientes.map((amb) => {
    const ultima = entradas.filter((e) => e.ambiente === amb && e.ok && contaComoPublicacao(e)).sort((x, y) => Date.parse(y.em) - Date.parse(x.em))[0]
    // 15/11 (etapa 3b): nos cobertos a atividade não publica antes do merge; o ambiente sai da base mergeada, com o ok deste cartão.
    if (!ultima) return depoisDoMerge.includes(amb) ? `- \`${amb}\`: ainda na base de antes; a atividade só publica depois do merge, a partir da base (lista abaixo).` : `- \`${amb}\`: nenhuma publicação desta atividade registrada.`
    const quando = horaLocal(ultima.em)
    // 14/11 (ponto 3, mudança 2): o envio de pasta (o Web) não tem commit no destino; a impressão digital conferida no envio é a prova.
    const digitais = digitaisNoAr(entradas, amb)
    const conferidos = digitais.length
      ? `; ${digitais.length === 1 ? 'envio conferido' : 'envios conferidos'} pela impressão digital (o md5 que chegou é igual ao da origem): ${digitais
          .slice(0, 4)
          .map((d) => `\`${d.destino}\` \`${d.md5.slice(0, 8)}\` às ${horaLocal(d.em)}`)
          .join(', ')}${digitais.length > 4 ? ` e mais ${digitais.length - 4}` : ''}`
      : ''
    return ultima.noAr
      ? `- \`${amb}\`: \`${ultima.noAr}\` (conferido na publicação das ${quando})${conferidos}`
      : conferidos
        ? `- \`${amb}\`: última troca às ${quando}, sem commit no destino para conferir${conferidos}`
        : `- \`${amb}\`: última troca às ${quando} (\`${ultima.comando.slice(0, 90)}\`), commit não conferido`
  })
  return `\n\n**No ar agora** (registro das publicações, não a memória da sessão):\n${linhas.join('\n')}${fora ? `\n${fora}` : ''}`
}

/** Os ambientes da ficha da raiz que têm `escrita` e cuja `branchBase` é esta base: onde o merge se publica para teste. */
function ambientesDeTesteDaBase(opts: OpcoesArquiteta, base: string): string[] {
  try {
    return Object.entries(lerAmbientes(opts.projeto.pasta))
      .filter(([, v]) => v.branchBase === base && v.escrita === true)
      .map(([nome]) => nome)
  } catch {
    return []
  }
}

/**
 * Fase 5 do plano multi-repo: `consolidar` num projeto com vários
 * repositórios. Confere TODOS antes de commitar QUALQUER um (branch protegida,
 * só leitura, caminho fora); depois `add` nominal + `commit` em cada um. Se
 * um commit falhar com outros já feitos, diz exatamente o que ficou.
 */
function consolidarPorRepositorio(
  opts: OpcoesArquiteta,
  a: Atividade,
  mensagem: string,
  arquivos: string[] | undefined,
  repositorio: string | undefined
): { ok: boolean; mensagem: string } {
  const erro = (mensagem: string) => ({ ok: false, mensagem })
  const todos = opts.projeto.repositorios ?? []
  if (!arquivos?.length) return erro('diga o que entra no commit em "arquivos" — a lista é obrigatória (o consolidar sem lista levava tudo o que estava sujo, até o que não era desta mensagem).')
  let alvo: { repo: RepositorioDoProjeto; lista: string[] }[]
  if (repositorio) {
    const repo = repositorioPorNome(opts.projeto, repositorio)
    if (!repo) return erro(`o repositório "${repositorio}" não existe neste projeto (os que existem: ${todos.map((r) => r.nome).join(', ')})`)
    if (repo.somenteLeitura) return erro(`${repo.nome} é só leitura — nada se commita nele`)
    alvo = [{ repo, lista: arquivos }]
  } else {
    const grupos = new Map<RepositorioDoProjeto, string[]>()
    const semRepo: string[] = []
    for (const c of arquivos) {
      const [primeiro, ...resto] = c.replace(/^\.?\//, '').split('/')
      const repo = repositorioPorNome(opts.projeto, primeiro)
      if (!repo || !resto.length) semRepo.push(c)
      else grupos.set(repo, [...(grupos.get(repo) ?? []), resto.join('/')])
    }
    if (semRepo.length) return erro(`sem o nome do repositório na frente: ${semRepo.join(', ')} — num projeto com vários, use "repo/caminho" ou informe "repositorio"`)
    alvo = [...grupos].map(([repo, lista]) => ({ repo, lista }))
  }

  // 1. Confere todos antes de commitar qualquer um.
  const recusaDaMensagem = recusaDeMensagemComRastro(mensagem)
  if (recusaDaMensagem) return erro(recusaDaMensagem)
  for (const { repo, lista } of alvo) {
    if (repo.somenteLeitura) return erro(`${repo.nome} é só leitura — nada se commita nele`)
    const atual = git(repo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (!atual.ok) return erro(`${repo.nome}: não consegui ler a branch atual: ${atual.saida}`)
    const base = baseDoRepositorio(a, repo)
    const protegidas = new Set(['master', 'main', 'develop', ...(base ? [base] : [])])
    if (protegidas.has(atual.saida.trim())) {
      return erro(`${repo.nome}: a branch atual é "${atual.saida.trim()}", protegida (master/main/develop ou a base "${base ?? '?'}") — consolidar não commita direto nela, e nenhum repositório foi commitado. Mude para a branch da atividade (${a.branches?.[repo.nome] ?? 'ainda não criada'}) antes.`)
    }
    const fora = lista.filter((c) => !dentroDaPasta(repo.pasta, c))
    if (fora.length) return erro(`${repo.nome}: caminho(s) fora do repositório: ${fora.join(', ')} — nenhum repositório foi commitado.`)
    if (repo.escritaSoEm?.length) {
      const foraDaEscrita = lista.filter((c) => !repo.escritaSoEm!.some((p) => c.replace(/^\.?\//, '') === p || c.replace(/^\.?\//, '').startsWith(`${p}/`)))
      if (foraDaEscrita.length) return erro(`${repo.nome}: neste repositório só se escreve em ${repo.escritaSoEm.map((p) => `${p}/`).join(', ')} — fora disso: ${foraDaEscrita.join(', ')}. Nenhum repositório foi commitado.`)
    }
    const parados = semMudanca(repo.pasta, lista)
    if (parados.length) return erro(`${repo.nome}: sem mudança pendente em ${parados.join(', ')} — já foi commitado, ou o caminho está errado? Confira com observar_projeto (git status --short, git log -3 --stat) e mande só o que mudou. Nenhum repositório foi commitado.`)
  }

  // 2. Commita um por um.
  const feitos: string[] = []
  for (const { repo, lista } of alvo) {
    const add = git(repo.pasta, ['add', '--', ...lista])
    if (!add.ok) return erro(`${repo.nome}: "git add" falhou: ${add.saida}${feitos.length ? `\n\nJá commitados: ${feitos.join('; ')}` : ''}`)
    const proibido = conferirOQueVaiEntrar(repo.pasta, a)
    if (proibido) {
      git(repo.pasta, ['reset', '-q', '--', ...lista])
      return erro(`${repo.nome}: ${proibido} Nada foi commitado aqui.${feitos.length ? `\n\nJá commitados: ${feitos.join('; ')}` : ''}`)
    }
    const arquivoTemp = join(tmpdir(), `mikoshi-consolidar-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
    let commit: { ok: boolean; saida: string }
    try {
      writeFileSync(arquivoTemp, mensagem, 'utf8')
      commit = git(repo.pasta, ['commit', '-F', arquivoTemp])
    } finally {
      try {
        rmSync(arquivoTemp, { force: true })
      } catch {
        /* temporário */
      }
    }
    if (!commit.ok) return erro(`${repo.nome}: "git commit" falhou: ${commit.saida}${feitos.length ? `\n\nJá commitados: ${feitos.join('; ')}` : ''}`)
    const hash = git(repo.pasta, ['rev-parse', 'HEAD'])
    const br = git(repo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
    const sobra = arquivosModificados(repo.pasta)
    feitos.push(`${repo.nome} ${hash.ok ? hash.saida.slice(0, 12) : '?'} na branch \`${br.saida.trim()}\` (${lista.length} arquivo(s): ${lista.join(', ')})${sobra.length ? ` — ficou sem commit: ${sobra.join(', ')}` : ''}`)
  }
  return { ok: true, mensagem: `Commits:\n${feitos.map((f) => `- ${f}`).join('\n')}` }
}

/**
 * 01/11 (REIN, GET /clientes/{cod} no Ctrle): commit e push da branch da atividade NO MEIO dela, pelo techlead — a fase de ambiente
 * busca a branch no origin (`git fetch` + `checkout -B` no teste05), e antes disso só o `consolidar` do fechamento commitava. O Jean
 * commitou e deu push à mão quatro vezes (2 triagens, ~2 h de espera). Estreito de propósito:
 *   - só arquivos que as fases de código OK tocaram (`arquivosTocados`): documentação, `definitions.php` e o que o dev não fez ficam de fora;
 *   - só na branch da atividade (a base nunca), e só com nenhuma fase de código em curso (o commit não pega trabalho pela metade);
 *   - rodada de teste commita e NÃO dá push (PENDENCIAS-V3 1.1).
 */
function publicarCodigoDaAtividade(
  opts: OpcoesArquiteta,
  a: Atividade,
  mensagem: string,
  arquivos: string[] | undefined,
  repositorio: string | undefined
): { ok: boolean; mensagem: string } {
  const erro = (m: string) => ({ ok: false, mensagem: m })
  const emCurso = a.fases.filter((f) => f.estado === 'em-curso' && f.tipo !== 'ambiente')
  if (emCurso.length) return erro(`a fase ${emCurso.map((f) => f.numero).join(', ')} está em curso — julgue-a antes: o commit pegaria o trabalho pela metade. Nada foi commitado.`)
  let alvo: { nome: string | null; pasta: string; branch: string | undefined }
  if (ehMultiRepo(opts.projeto)) {
    if (!repositorio) return erro(`diga em "repositorio" qual publicar (${(opts.projeto.repositorios ?? []).filter((r) => !r.somenteLeitura).map((r) => r.nome).join(', ')}) — uma chamada por repositório.`)
    const repo = repositorioPorNome(opts.projeto, repositorio)
    if (!repo) return erro(`o repositório "${repositorio}" não existe neste projeto.`)
    if (repo.somenteLeitura) return erro(`${repo.nome} é só leitura — nada se commita nele.`)
    alvo = { nome: repo.nome, pasta: repo.pasta, branch: a.branches?.[repo.nome] }
  } else {
    if (repositorio) return erro('este projeto tem uma pasta só — não informe "repositorio".')
    alvo = { nome: null, pasta: opts.projeto.pasta, branch: a.branch }
  }
  const onde = alvo.nome ? `${alvo.nome}: ` : ''
  if (!alvo.branch) return erro(`${onde}a atividade não tem branch aqui — ela nasce ao aprovar o plano.`)
  const atual = git(alvo.pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (!atual.ok) return erro(`${onde}não consegui ler a branch atual: ${atual.saida}`)
  if (atual.saida.trim() !== alvo.branch) return erro(`${onde}a branch atual é "${atual.saida.trim()}", não a da atividade (\`${alvo.branch}\`) — nada foi commitado.`)

  // O que as fases de código ok tocaram neste repositório, relativo a ele (no multi-repo o pacote grava "Repo/caminho").
  const relativo = (c: string): string => (alvo.nome && c.startsWith(`${alvo.nome}/`) ? c.slice(alvo.nome.length + 1) : c)
  const dasFases = [
    ...new Set(
      a.fases
        // Teste também se commita (só não pede republicação): por isso não é `ehFaseDeCodigoOk`, que o exclui.
        .filter((f) => f.estado === 'ok' && f.tipo !== 'ambiente' && f.documentacao !== true && f.medicao !== true && (!alvo.nome || f.repositorio === alvo.nome))
        .flatMap((f) => f.arquivosTocados ?? [])
        .filter((c) => !alvo.nome || c.startsWith(`${alvo.nome}/`))
        .map(relativo)
    )
  ]
  const pendentesDasFases = dasFases.filter((c) => !semMudanca(alvo.pasta, [c]).length)
  const lista = arquivos?.length ? arquivos.map((c) => relativo(c.trim().replace(/^\.?\//, ''))).filter(Boolean) : pendentesDasFases
  // 14/11 (ponto 5 da avaliação da semana): com `arquivos` informados e TODOS já commitados (das fases, sem mudança pendente), é o mesmo
  // caso de "nada a commitar": faz só o push. Antes dizia "já foi commitado?" e não empurrava a branch (1 caso na semana de 09/11).
  const tudoJaCommitado = !!arquivos?.length && lista.length > 0 && lista.every((c) => dasFases.some((d) => mesmoArquivoDaFase(c, d))) && semMudanca(alvo.pasta, lista).length === lista.length
  if (!lista.length || tudoJaCommitado) {
    const naBranch = git(alvo.pasta, ['log', '-1', '--oneline'])
    // 14/11 (ponto 2 da avaliação da semana): o dev já tinha commitado (7.6a, 7.5: "a branch não está no origin") e esta ferramenta só
    // dizia "chame de novo depois de commitar algo" — o Jean empurrou a branch à mão duas vezes. Sem nada a commitar, ela faz só o push.
    const noOrigin = git(alvo.pasta, ['ls-remote', '--heads', 'origin', alvo.branch])
    // 14/11 (ponto 5): sem conseguir ler o origin, não afirma que a branch está publicada.
    if (!noOrigin.ok) return erro(`${onde}nada a commitar, mas não consegui conferir a branch no origin (\`git ls-remote --heads origin ${alvo.branch}\`: ${noOrigin.saida || '(sem saída)'}). Não diga que está publicada: pedir_triagem com esta saída, se a causa não for óbvia (rede, credencial).`)
    if (noOrigin.saida.trim()) git(alvo.pasta, ['fetch', 'origin', alvo.branch])
    const naFrente = noOrigin.ok && noOrigin.saida.trim() ? git(alvo.pasta, ['rev-list', '--count', `origin/${alvo.branch}..${alvo.branch}`]) : null
    const faltaPush = noOrigin.ok && (!noOrigin.saida.trim() || (naFrente?.ok && Number(naFrente.saida.trim()) > 0))
    if (faltaPush && !a.teste) {
      const push = git(alvo.pasta, ['push', '-u', 'origin', alvo.branch])
      if (!push.ok) return erro(`${onde}nada a commitar, e o push da branch FALHOU: \`git push -u origin ${alvo.branch}\`: ${push.saida || '(sem saída)'}. Não repita sem saber a causa: pedir_triagem com esta saída.`)
      return { ok: true, mensagem: `${onde}nada novo a commitar (${naBranch.ok ? naBranch.saida : 'último commit não lido'}); a branch ${noOrigin.saida.trim() ? `estava ${naFrente?.saida.trim()} commit(s) à frente do origin` : 'não estava no origin'}: \`git push -u origin ${alvo.branch}\` — ok. A fase de ambiente já pode buscar a branch.` }
    }
    return erro(`${onde}nenhum arquivo das fases de código ok tem mudança pendente e a branch já está no origin, em dia — o código já está commitado e publicado (${naBranch.ok ? naBranch.saida : 'último commit não lido'}). Siga: a branch no origin é a que a fase de ambiente busca.`)
  }
  const foraDasFases = lista.filter((c) => !dasFases.some((d) => mesmoArquivoDaFase(c, d)))
  if (foraDasFases.length) {
    return erro(`${onde}${foraDasFases.map((c) => `\`${c}\``).join(', ')} não ${foraDasFases.length > 1 ? 'são arquivos' : 'é arquivo'} de fase de código ok desta atividade — aqui só entra o código que as fases fizeram (documentação é do consolidar, no fechamento). As fases tocaram: ${dasFases.map((c) => `\`${c}\``).join(', ') || '(nada)'}. Nada foi commitado.`)
  }
  const parados = semMudanca(alvo.pasta, lista)
  if (parados.length) return erro(`${onde}sem mudança pendente em ${parados.join(', ')} — já foi commitado? Nada foi commitado.`)

  const recusaDaMensagem = recusaDeMensagemComRastro(mensagem)
  if (recusaDaMensagem) return erro(`${onde}${recusaDaMensagem}`)
  const add = git(alvo.pasta, ['add', '--', ...lista])
  if (!add.ok) return erro(`${onde}"git add" falhou: ${add.saida}`)
  const proibido = conferirOQueVaiEntrar(alvo.pasta, a)
  if (proibido) {
    git(alvo.pasta, ['reset', '-q', '--', ...lista])
    return erro(`${onde}${proibido} Nada foi commitado.`)
  }
  const arquivoTemp = join(tmpdir(), `mikoshi-publicar-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
  let commit: { ok: boolean; saida: string }
  try {
    writeFileSync(arquivoTemp, mensagem, 'utf8')
    commit = git(alvo.pasta, ['commit', '-F', arquivoTemp])
  } finally {
    try {
      rmSync(arquivoTemp, { force: true })
    } catch {
      /* temporário */
    }
  }
  if (!commit.ok) return erro(`${onde}"git commit" falhou: ${commit.saida}`)
  const hash = git(alvo.pasta, ['rev-parse', '--short=9', 'HEAD'])
  const commitado = `${onde}commit ${hash.ok ? hash.saida : '?'} na branch \`${alvo.branch}\` (${lista.map((c) => `\`${c}\``).join(', ')})`
  if (a.teste) return { ok: true, mensagem: `${commitado}. Rodada de teste: a branch fica LOCAL, nada vai ao remoto (nenhuma fase pode buscá-la no origin; a prova usa o clone e o ambiente da atividade).` }
  const push = git(alvo.pasta, ['push', '-u', 'origin', alvo.branch])
  if (!push.ok) return erro(`${commitado} — mas o push FALHOU: \`git push -u origin ${alvo.branch}\`: ${push.saida || '(sem saída)'}. Não repita sem saber a causa: pedir_triagem com esta saída.`)
  const sobra = arquivosModificados(alvo.pasta).filter((c) => dasFases.some((d) => mesmoArquivoDaFase(c, d)))
  return {
    ok: true,
    mensagem: `${commitado}, publicado: \`git push -u origin ${alvo.branch}\` — ok. A fase de ambiente já pode buscar a branch (\`git fetch origin ${alvo.branch}\` e \`git checkout -B ${alvo.branch} origin/${alvo.branch}\`).${sobra.length ? ` Ficou sem commit (de fase): ${sobra.join(', ')}.` : ''}`
  }
}

/**
 * 02/11 (REIN, B1): os textos da QA (`qa.json` e `qa.rodada-N.json`) — de onde saem os termos da massa real que ela usou.
 * Todo valor de texto conta: o que ela viu, o que esperava, como provou, as notas.
 */
function textosDaQa(pasta: string): string[] {
  const textos: string[] = []
  const coletar = (v: unknown): void => {
    if (typeof v === 'string') textos.push(v)
    else if (Array.isArray(v)) v.forEach(coletar)
    else if (v && typeof v === 'object') Object.values(v).forEach(coletar)
  }
  let nomes: string[] = []
  try {
    nomes = readdirSync(pasta).filter((n) => /^qa(?:\.rodada-\d+)?\.json$/.test(n))
  } catch {
    return []
  }
  for (const n of nomes) {
    try {
      coletar(JSON.parse(readFileSync(join(pasta, n), 'utf8')))
    } catch {
      // qa.json ilegível: sem termos dele
    }
  }
  return textos
}

/**
 * 02/11 (REIN, B1) — o que um diff não leva ao repositório do projeto: a massa real que a QA usou (em qualquer arquivo) e o rastro da
 * plataforma no código (decisão do Jean: o repositório não fala da Mikoshi nem dos agentes). `null` = pode.
 */
function conferirDiff(pasta: string, a: Atividade, diff: string): string | null {
  const termos = termosDaMassa(textosDaQa(a.pasta))
  if (termos.length) {
    const jaExistia = (termo: string): boolean => git(pasta, ['grep', '-q', '-I', /^[0-9]/.test(termo) ? '-w' : '-i', '-F', '-e', termo, 'HEAD', '--']).ok
    const recusa = recusaDeMassaNoDiff(massaNoDiff(diff, termos, jaExistia))
    if (recusa) return recusa
  }
  // A documentação fica de fora: a base de conhecimento fala dos agentes por padrão (padrao-ia).
  const noCodigo = rastrosNoDiff(diff).filter((r) => !ehDocumentacao(r.arquivo))
  if (noCodigo.length) {
    return `o código cita a plataforma — o repositório do projeto não fala da Mikoshi, dos agentes, de fase, rodada ou critério, nem em comentário nem em nome de teste (decisão do Jean, 02/11). Troque TODAS estas linhas de uma vez, dizendo o que o código faz ou o porquê de negócio:\n${listaDosRastros(noCodigo)}\n`
  }
  return null
}

/** O que está no index (`git add` já feito) contra a massa da QA e o rastro da plataforma — chamado logo antes de cada commit. */
function conferirOQueVaiEntrar(pasta: string, a: Atividade): string | null {
  const diff = git(pasta, ['diff', '--cached'])
  return diff.ok ? conferirDiff(pasta, a, diff.saida) : null
}

/** O diff de UMA fase (`fases/fase-N.diff` do pacote) — para o `julgar_fase` recusar antes do ok. */
function conferirDiffDaFase(opts: OpcoesArquiteta, a: Atividade, numero: number): string | null {
  // 04/11 (item 2): medido agora, não no snapshot: o arquivo só se renovava quando a fase fechava ok, e a recusa dele prendia a própria fase.
  let diff = ''
  try {
    diff = diffDoProjeto(opts, a)
  } catch {
    try {
      diff = readFileSync(join(a.pasta, 'fases', `fase-${numero}.diff`), 'utf8')
    } catch {
      return null
    }
  }
  const fase = a.fases.find((f) => f.numero === numero)
  const repo = fase?.repositorio ? repositorioPorNome(opts.projeto, fase.repositorio) : null
  const prefixo = ehMultiRepo(opts.projeto) && repo ? `${repo.nome}/` : null
  return conferirDiff(repo?.pasta ?? opts.projeto.pasta, a, diffSoDaFase(diff, fase?.arquivosTocados ?? [], prefixo))
}

/**
 * Decisão do Jean (2026-10-26), item 5 da reavaliação: troca SÓ A MENSAGEM do último commit da branch da atividade.
 * Caso real: um commit ficou com a mensagem errada (a do "fix" levou outra coisa — 2026-10-19) e não havia como emendar;
 * o `consolidar` só cria commit novo. Aqui a emenda é estreita de propósito, porque `commit --amend` reescreve história:
 *   - só a mensagem: o index precisa estar vazio, e a árvore do commit é conferida igual depois (um hook que acrescentasse
 *     arquivo à emenda é desfeito, com a mensagem de por quê);
 *   - só commit AINDA NÃO PUBLICADO: qualquer branch remota que o contenha, o upstream da branch ou o que o `origin` diz
 *     agora (best-effort, 15 s, sem pedir senha) recusa — reescrever o que já saiu quebra quem puxou;
 *   - só na branch da atividade, nunca na base nem em master/main/develop (as mesmas protegidas do `consolidar`), e só se o
 *     commit é DESTA atividade (à frente de onde a branch nasceu) e não é de merge;
 *   - o hook de commit roda (nunca `--no-verify`, que o envelope também barra).
 */
function corrigirUltimoCommit(opts: OpcoesArquiteta, a: Atividade, mensagem: string, repositorio: string | undefined): { ok: boolean; mensagem: string } {
  const erro = (m: string) => ({ ok: false, mensagem: m })
  const nova = mensagem.replace(/\s+$/, '')
  if (nova.trim().length < 3) return erro('escreva a mensagem nova do commit, no padrão do projeto.')
  const recusaDaMensagem = recusaDeMensagemComRastro(nova)
  if (recusaDaMensagem) return erro(recusaDaMensagem)
  let pasta: string
  let rotulo: string
  let branchDaAtividade: string | undefined
  let base: string | undefined
  let origem: string | undefined
  if (ehMultiRepo(opts.projeto)) {
    const todos = opts.projeto.repositorios ?? []
    if (!repositorio) return erro(`num projeto com vários repositórios diga em qual (campo "repositorio"): ${todos.filter((r) => !r.somenteLeitura).map((r) => r.nome).join(', ')}.`)
    const repo = repositorioPorNome(opts.projeto, repositorio)
    if (!repo) return erro(`o repositório "${repositorio}" não existe neste projeto (os que existem: ${todos.map((r) => r.nome).join(', ')})`)
    if (repo.somenteLeitura) return erro(`${repo.nome} é só leitura — nada se commita nele, e nenhum commit dele se emenda`)
    pasta = repo.pasta
    rotulo = `${repo.nome}: `
    branchDaAtividade = a.branches?.[repo.nome]
    base = baseDoRepositorio(a, repo)
    origem = origemDaBranch(a, repo)
  } else {
    if (repositorio) return erro('este projeto tem uma pasta só — não informe "repositorio"')
    pasta = opts.projeto.pasta
    rotulo = ''
    branchDaAtividade = a.branch
    base = branchBaseDaAtividade(opts, a)
    origem = base
  }
  if (!branchDaAtividade) return erro(`${rotulo}a atividade não tem branch criada neste repositório — sem ela não há commit "desta atividade" para emendar.`)
  const atual = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (!atual.ok) return erro(`${rotulo}não consegui ler a branch atual: ${atual.saida}`)
  const branchAtual = atual.saida.trim()
  const protegidas = new Set(['master', 'main', 'develop', ...(base ? [base] : [])])
  if (protegidas.has(branchAtual) || protegidas.has(branchDaAtividade)) {
    return erro(`${rotulo}a branch "${protegidas.has(branchAtual) ? branchAtual : branchDaAtividade}" é protegida (master/main/develop ou a base "${base ?? '?'}") — commit nela nunca se reescreve.`)
  }
  if (branchAtual !== branchDaAtividade) {
    return erro(`${rotulo}a branch atual é "${branchAtual}", e a da atividade é "${branchDaAtividade}" — só se emenda o último commit da branch da atividade. Nada foi mudado.`)
  }
  const noIndex = git(pasta, ['diff', '--cached', '--name-only'])
  if (!noIndex.ok) return erro(`${rotulo}não consegui ler o index: ${noIndex.saida}`)
  if (noIndex.saida.trim()) {
    return erro(`${rotulo}há coisa no index (${noIndex.saida.split('\n').slice(0, 5).join(', ')}) — a emenda trocaria o conteúdo do commit junto com a mensagem. Esta ferramenta troca SÓ a mensagem: tire do index o que não é do commit, ou commite com consolidar. Nada foi mudado.`)
  }
  const antes = git(pasta, ['rev-parse', 'HEAD'])
  const arvoreAntes = git(pasta, ['rev-parse', 'HEAD^{tree}'])
  const pais = git(pasta, ['rev-list', '--parents', '-n', '1', 'HEAD'])
  if (!antes.ok || !arvoreAntes.ok || !pais.ok) return erro(`${rotulo}não consegui ler o último commit: ${antes.saida || arvoreAntes.saida || pais.saida}`)
  if (pais.saida.trim().split(/\s+/).length > 2) return erro(`${rotulo}o último commit é um merge — não se emenda. Nada foi mudado.`)
  // "É desta atividade": está à frente de onde a branch nasceu. Sem a base não dá para provar, e não provar é recusar.
  const refBase = origem ? [`origin/${origem}`, origem].find((r) => git(pasta, ['rev-parse', '--verify', '--quiet', `${r}^{commit}`]).ok) : undefined
  if (!origem || !refBase) return erro(`${rotulo}não achei a base de onde a branch da atividade nasceu (${origem ? `nem origin/${origem} nem ${origem}` : 'a atividade não declara uma'}) — sem ela não provo que o último commit é desta atividade. Nada foi mudado.`)
  const aFrente = git(pasta, ['rev-list', '--count', `${refBase}..HEAD`])
  if (!aFrente.ok || aFrente.saida.trim() === '0') {
    return erro(`${rotulo}o último commit já está em ${refBase} (nenhum commit da branch à frente dela) — não é desta atividade. Nada foi mudado.`)
  }
  // Publicado? Três olhares, do mais barato ao que fala com o remoto.
  const remotas = git(pasta, ['branch', '-r', '--contains', 'HEAD'])
  if (remotas.ok && remotas.saida.trim()) {
    return erro(`${rotulo}o último commit já foi publicado (está em ${remotas.saida.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join(', ')}) — reescrevê-lo quebraria quem já puxou. Faça um commit novo (consolidar) ou peça ao Jean. Nada foi mudado.`)
  }
  const upstream = git(pasta, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'])
  if (upstream.ok && upstream.saida.trim() && git(pasta, ['merge-base', '--is-ancestor', 'HEAD', '@{upstream}']).ok) {
    return erro(`${rotulo}o último commit já está no upstream da branch (${upstream.saida.trim()}) — publicado, não se emenda. Nada foi mudado.`)
  }
  const naRede = git(pasta, ['ls-remote', '--heads', 'origin', branchDaAtividade], { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 15_000 })
  const shaRemoto = naRede.ok ? naRede.saida.split(/\s+/)[0] : ''
  if (/^[0-9a-f]{40,64}$/.test(shaRemoto) && (shaRemoto === antes.saida.trim() || (git(pasta, ['cat-file', '-e', `${shaRemoto}^{commit}`]).ok && git(pasta, ['merge-base', '--is-ancestor', 'HEAD', shaRemoto]).ok))) {
    return erro(`${rotulo}o origin já tem este commit na branch "${branchDaAtividade}" (${shaRemoto.slice(0, 12)}) — publicado, não se emenda. Nada foi mudado.`)
  }
  const linhaAntes = git(pasta, ['log', '-1', '--format=%s', 'HEAD']).saida.trim()
  // `-F` por arquivo temporário, como o `consolidar`: a mensagem pode ter várias linhas. Sem `--no-verify`: o hook roda.
  const arquivoTemp = join(tmpdir(), `mikoshi-emendar-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
  let emenda: { ok: boolean; saida: string }
  try {
    writeFileSync(arquivoTemp, nova, 'utf8')
    emenda = git(pasta, ['commit', '--amend', '-F', arquivoTemp])
  } finally {
    try {
      rmSync(arquivoTemp, { force: true })
    } catch {
      // temporário
    }
  }
  if (!emenda.ok) return erro(`${rotulo}"git commit --amend" falhou (o commit continua como estava): ${emenda.saida}`)
  const depois = git(pasta, ['rev-parse', 'HEAD'])
  const arvoreDepois = git(pasta, ['rev-parse', 'HEAD^{tree}'])
  if (!arvoreDepois.ok || arvoreDepois.saida.trim() !== arvoreAntes.saida.trim()) {
    // Um hook de commit mexeu no conteúdo da emenda: desfaz (HEAD volta ao commit de antes) e diz.
    git(pasta, ['update-ref', '-m', 'mikoshi: desfaz emenda que mudou a árvore', 'HEAD', antes.saida.trim()])
    git(pasta, ['reset', '-q'])
    return erro(`${rotulo}a emenda mudou o CONTEÚDO do commit (a árvore não é a mesma — um hook de commit acrescentou arquivos?), então foi desfeita: o HEAD voltou para ${antes.saida.trim().slice(0, 12)}. Esta ferramenta troca só a mensagem.`)
  }
  const linhaDepois = git(pasta, ['log', '-1', '--format=%s', 'HEAD']).saida.trim()
  return {
    ok: true,
    mensagem: `${rotulo}mensagem do último commit trocada na branch \`${branchAtual}\`: ${antes.saida.trim().slice(0, 12)} → ${depois.ok ? depois.saida.trim().slice(0, 12) : '?'}.\nAntes: ${linhaAntes}\nAgora: ${linhaDepois}\nA árvore é a mesma (${arvoreDepois.saida.trim().slice(0, 12)}): só a mensagem mudou. O commit ainda não foi publicado, então nada fora desta máquina foi reescrito.`
  }
}

/**
 * De qual `ambientes.json` vem o ambiente da atividade (bloco 4, 2026-10-26): " (de: raiz do projeto, repositório api)".
 * Caso 0.4c: ela concluiu "homologacao não existe" olhando só os arquivos dos repositórios; a raiz do projeto tinha.
 */
function origemDoAmbiente(opts: OpcoesArquiteta, nome: string): string {
  try {
    const de = ambientesComOrigem(opts.projeto, { existsSync, readFileSync }).filter((x) => x.nomes.includes(nome))
    return de.length ? ` (de: ${de.map((x) => x.origem).join(', ')})` : ' (não está em nenhum ambientes.json — raiz do projeto nem repositórios)'
  } catch {
    return ''
  }
}

/** A linha da VPN do projeto para o `estado_da_atividade`: só leitura (`estadoDaVpn.ts`); projeto sem VPN não ganha linha. */
function linhaDaVpn(opts: OpcoesArquiteta): string {
  try {
    const e = lerEstadoDaVpn(opts.home, opts.projeto.apelido, opts.leitorDeVpn ?? leitorDeComandoReal())
    return e.tipo === 'nenhuma' ? '' : textoDoEstadoDaVpn(e)
  } catch {
    return ''
  }
}

/**
 * 07/11 (REIN, 6.3): a receita de publicação só entrava no bloco quando a atividade declarava ambiente E o projeto era de uma pasta.
 * A REIN é multi-repo e a 6.3 não declarou ambiente: a Arquiteta planejou a publicação do site sem ver a ficha, mandou o build sem
 * `VITE_BASE`/`VITE_API_URL` e o Jean devolveu o plano. Agora a receita vai junto enquanto o plano é feito, e enquanto houver fase
 * de ambiente nele: a do ambiente declarado, ou a de cada ambiente da ficha que tem receita (a fase cita onde publica).
 */
function receitasDaFichaParaOPlano(opts: OpcoesArquiteta, a: Atividade): string {
  const planejando = a.estado === 'recebida' || a.estado === 'spec' || a.estado === 'plano' || a.estado === 'aguardando-ok'
  if (!planejando && !a.fases.some((f) => f.tipo === 'ambiente')) return ''
  let ambientes: ReturnType<typeof lerAmbientes>
  try {
    ambientes = lerAmbientes(opts.projeto.pasta)
  } catch {
    return ''
  }
  const comReceita = Object.entries(ambientes).filter(([nome, amb]) => amb.publicacao && (!a.ambiente || nome === a.ambiente))
  if (!comReceita.length) return ''
  const cabecalho = a.ambiente
    ? ''
    : '\nA atividade não declara ambiente. Se o plano PUBLICAR, a fase de ambiente cita o nome do ambiente e segue a receita dele (o build com o comando EXATO da ficha):'
  return (
    cabecalho +
    comReceita.map(([nome, amb]) => `\n${textoDaReceita(nome, amb.publicacao!)}`).join('') +
    '\nNo plano: NÃO crie fase de build para o dev — o build é um passo `build` do plano de publicar_no_ambiente, com o comando da ficha, e a instrução da fase de publicação o traz literal.' +
    // 15/11 (ambiente por atividade, etapa 3a): o que o plano de repositório coberto NÃO leva.
    (coberturaDoAmbienteDe(opts)
      ? `\nRepositórios cobertos pelo ambiente da atividade (${coberturaDoAmbienteDe(opts)!.cobertos.join(', ')}): o plano NÃO tem fase de publicação na homologação nem de build para eles — a QA prova no ambiente da atividade e a publicação é depois do merge, pela plataforma. O legado (fora do ambiente) segue com a publicação no teste05 antes da QA.`
      : '')
  )
}

function infoAmbiente(opts: OpcoesArquiteta, a: Atividade): string {
  // Fase 5 do plano multi-repo: um bloco por repositório com branch.
  if (ehMultiRepo(opts.projeto)) {
    const itens = repositoriosComBranch(opts, a)
    // Bloco 6: de onde cada branch nasce (ou vai nascer) quando não é a base — o `partir_de` — e o nome já escolhido.
    const partidas = Object.entries(a.partirDe ?? {})
      .map(([repo, ref]) => `${repo}: de origin/${ref}`)
      .join('; ')
    const linhaPartirDe = partidas ? `\nPartir de (partir_de): ${partidas} — o merge e a publicação continuam indo para a base de cada repositório.` : ''
    if (!itens.length) {
      const prevista = a.branchPedida ? `\nBranch prevista: \`${a.branchPedida}\` (renomeável até o ok do plano)` : ''
      return `${a.ambiente ? `\nAmbiente: ${a.ambiente}${origemDoAmbiente(opts, a.ambiente)} (branches ainda não criadas — aprove o plano)` : ''}${prevista}${linhaPartirDe}${receitasDaFichaParaOPlano(opts, a)}`
    }
    const linhas = itens.map(({ repo, branch }) => {
      const base = baseDoRepositorio(a, repo)
      const origem = origemDaBranch(a, repo)
      const log = origem ? git(repo.pasta, ['log', '--oneline', `origin/${origem}..${branch}`]) : null
      const n = log?.ok ? log.saida.split('\n').filter(Boolean).length : null
      const nasceu = origem !== base ? `nasceu de origin/${origem} (partir_de) · base de merge origin/${base ?? '?'}` : `base origin/${base ?? '?'}`
      return `- ${repo.nome}: branch \`${branch}\` · ${nasceu} · ${n === null ? 'commits à frente: não consegui ler' : `${n} commit(s) à frente`}`
    })
    return `\n${a.ambiente ? `Ambiente: ${a.ambiente}${origemDoAmbiente(opts, a.ambiente)}\n` : ''}Branches da atividade:\n${linhas.join('\n')}${receitasDaFichaParaOPlano(opts, a)}`
  }
  if (!a.ambiente) return receitasDaFichaParaOPlano(opts, a)
  let bloco = `\nAmbiente: ${a.ambiente}${origemDoAmbiente(opts, a.ambiente)}${
    a.branch ? ` · branch: \`${a.branch}\`` : ' (branch ainda não criada — aprove o plano)'
  }`
  try {
    const ambientes = lerAmbientes(opts.projeto.pasta)
    const amb = ambientes[a.ambiente]
    if (amb) {
      bloco += ` · base: origin/${amb.branchBase}`
      if (a.branch) {
        const log = git(opts.projeto.pasta, ['log', '--oneline', `origin/${amb.branchBase}..HEAD`])
        bloco += `\nCommits à frente de origin/${amb.branchBase}:\n${log.saida || '(nenhum ainda)'}`
      }
      // BF (1.31): a receita de publicação da ficha entra no plano desde o gate — a fase de build e a fase de ambiente nascem dela.
      // FLUXO-V3 F2 (30/10): o build NÃO é fase — é passo `build` do plano de publicar_no_ambiente (roda nesta VPS, antes do envio).
      if (amb.publicacao) bloco += `\n${textoDaReceita(a.ambiente, amb.publicacao)}\nNo plano: NÃO crie fase de build para o dev — o build (quando a receita pede) é um passo \`build\` do plano de publicar_no_ambiente, que roda nesta VPS na pasta do repositório antes do passo "enviar"; a fase de ambiente diz "um plano em publicar_no_ambiente com a receita: build, envio, troca, conferências".`
    } else {
      bloco += ` (o ambiente sumiu de ambientes.json)`
    }
  } catch (err) {
    bloco += `\n(não consegui ler ambientes.json: ${String(err)})`
  }
  return bloco
}

/**
 * O roteiro de deploy do projeto (`.IA/environment/deploy.md`), lido só como
 * TEXTO — nunca executado. Nasce na Fase 7 do G.8.8a e por isso ainda não
 * existe em projeto nenhum: a ausência tem mensagem clara, não é erro. Deploy
 * é sempre decisão do Jean (docs/G8.8-AMBIENTE-DKT.md); esta função não roda
 * comando nenhum, só devolve o que está escrito lá.
 */
function lerRoteiroDeploy(pastaProjeto: string): string {
  const caminho = join(pastaIA(pastaProjeto), 'environment', 'deploy.md')
  if (!existsSync(caminho)) {
    return `**Roteiro de deploy:** ainda não existe ${caminho} neste projeto — quando ele existir, o texto aparece aqui igual a este. Deploy continua sendo sempre do Jean, nunca desta atividade.`
  }
  let conteudo: string
  try {
    conteudo = readFileSync(caminho, 'utf8').trim()
  } catch (err) {
    return `**Roteiro de deploy:** não consegui ler ${caminho}: ${String(err)}`
  }
  return `**Roteiro de deploy** (de \`${caminho}\`, só leitura — quem executa é o Jean):\n\n${conteudo}`
}

/**
 * Lê UM valor de um arquivo `.env` simples (`CHAVE=valor`, uma linha por
 * variável) — usado só para o token da Vercel, e só NA HORA da chamada (G.22
 * §2.5 item 3): nunca guardado em variável de módulo nem em `process.env`,
 * nunca logado.
 */
function lerValorDoEnv(caminho: string, chave: string): string {
  let conteudo: string
  try {
    conteudo = readFileSync(caminho, 'utf8')
  } catch (err) {
    throw new Error(`não consegui ler ${caminho}: ${String(err)}`)
  }
  const linha = conteudo.split(/\r?\n/).find((l) => l.trim().startsWith(`${chave}=`))
  if (!linha) throw new Error(`"${chave}" não está em ${caminho}`)
  return linha
    .slice(linha.indexOf('=') + 1)
    .trim()
    .replace(/^["']|["']$/g, '')
}

/** O que o ok do plano passa a autorizar: o Jean precisa ler isto no cartão, porque não verá outro cartão de publicação. Pura. */
export function avisoDePublicacaoNoOk(
  fases: ReadonlyArray<{ tipo?: string }>,
  ler: () => Record<string, { publicaNoOkDoPlano?: boolean; publicacao?: { repositorios?: readonly string[] } }>,
  cobertos: readonly string[] = []
): string {
  if (!fases.some((f) => f.tipo === 'ambiente')) return ''
  let nomes: string[] = []
  try {
    // 15/11 (etapa 3b): o ambiente que serve SÓ repositório coberto não publica no ok do plano — publica no ok do merge (o cartão do merge diz).
    const soCobertos = (amb: { publicacao?: { repositorios?: readonly string[] } }): boolean => !!amb.publicacao?.repositorios?.length && amb.publicacao.repositorios.every((r) => cobertos.includes(r))
    nomes = Object.entries(ler()).filter(([, amb]) => amb.publicaNoOkDoPlano === true && !soCobertos(amb)).map(([nome]) => nome)
  } catch {
    return ''
  }
  return nomes.length ? `\n\n**Com este ok, as publicações em ${nomes.join(' e ')} rodam sem novo cartão.** O merge continua sendo seu.` : ''
}

/**
 * 07/11 (REIN, aceite da 6.2): o plano aprovado mandava `git hash-object` no servidor de homologação, numa fase "só leitura". A guarda
 * de leitura (a mesma de consultar_ambiente) não o reconhece, e isso só apareceu na execução: duas triagens, três fases a mais, ~20 min.
 * Aqui saem da instrução os comandos que ela manda rodar NUM AMBIENTE, para passarem pela guarda antes do ok do Jean.
 * Estreita de propósito: a linha (ou a frase) precisa citar o nome do ambiente e não falar do clone, e o comando entre crases precisa
 * começar por um programa de shell — `POST /x`, caminhos e nomes soltos ficam de fora. Uma frase sem ambiente nem clone herda o ambiente
 * da anterior na mesma linha ("No ambiente `x` (a pasta é …). Rodar `cmd`.").
 */
const PROGRAMAS_DE_SHELL = new Set([
  'git', 'find', 'md5sum', 'sha1sum', 'sha256sum', 'ls', 'cat', 'stat', 'wc', 'grep', 'head', 'tail', 'php', 'composer', 'du', 'df',
  'diff', 'sort', 'xargs', 'readlink', 'file', 'tar', 'cp', 'mv', 'rm', 'sed', 'awk', 'curl', 'ps', 'systemctl', 'touch', 'mkdir',
  'chmod', 'chown', 'ln', 'rsync', 'zip', 'unzip', 'tee', 'sudo', 'npm', 'node', 'mysql', 'mysqldump'
])
const semAcentoDoTexto = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const nomeComoPalavra = (nome: string): RegExp =>
  new RegExp('(^|[^\\w-])' + semAcentoDoTexto(nome).replace(/[.*+?^$()|[\]\\{}]/g, '\\$&') + '([^\\w-]|$)')
const FALA_DO_CLONE =/\b(clone|nesta vps|localmente|no repositorio|na worktree)\b/

/** Pura: os comandos entre crases que a instrução manda rodar num ambiente declarado, com o ambiente de cada um. */
export function comandosDeAmbienteNaInstrucao(instrucao: string, nomesDosAmbientes: readonly string[]): Array<{ ambiente: string; comando: string }> {
  const nomes = nomesDosAmbientes.filter((n) => n.trim())
  if (!nomes.length) return []
  const saida: Array<{ ambiente: string; comando: string }> = []
  const vistos = new Set<string>()
  for (const linha of String(instrucao ?? '').split(/\n+/)) {
    // As crases saem antes de cortar as frases: `find . -name x` tem ". " dentro.
    const crases: string[] = []
    const fora = linha.replace(/`([^`\n]+)`/g, (_m, c: string) => {
      crases.push(c)
      return `\u0000${crases.length - 1}\u0000`
    })
    let ambiente: string | null = null
    for (const frase of fora.split(/(?<=[.;!?])\s+/)) {
      const inteira = semAcentoDoTexto(frase.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => crases[Number(i)] ?? ''))
      const citado = nomes.find((n) => nomeComoPalavra(n).test(inteira))
      if (FALA_DO_CLONE.test(semAcentoDoTexto(frase.replace(/\u0000\d+\u0000/g, ' ')))) ambiente = null
      else if (citado) ambiente = citado
      if (!ambiente) continue
      for (const m of frase.matchAll(/\u0000(\d+)\u0000/g)) {
        const comando = (crases[Number(m[1])] ?? '').trim()
        const programa = comando.split(/\s+/)[0] ?? ''
        if (!/\s/.test(comando) || !PROGRAMAS_DE_SHELL.has(programa)) continue
        const chave = `${ambiente}\u0000${comando}`
        if (vistos.has(chave)) continue
        vistos.add(chave)
        saida.push({ ambiente, comando })
      }
    }
  }
  return saida
}

/** A fase diz que é só leitura (na instrução, no nome ou nos padrões)? */
const FASE_SO_DE_LEITURA = /\b(so leitura|somente leitura|sem escrita|apenas leitura)\b/

/**
 * Pura: a recusa dos comandos de servidor das fases de ambiente que não vão rodar como a fase pede — vazio quando nada barra.
 * Barra o que a guarda de leitura recusa numa fase que se diz só de leitura, e o que nem a guarda de escrita aceita em qualquer fase de
 * ambiente. O que é escrita legítima numa fase de publicação (`mv app.novo app`) passa: é publicar_no_ambiente, com o ok do plano.
 */
export function recusaDosComandosDeAmbiente(
  fases: ReadonlyArray<{ numero?: number; nome?: string; tipo?: string; instrucao?: string; padroes?: readonly string[] }>,
  nomesDosAmbientes: readonly string[],
  avaliar: (ambiente: string, comando: string) => { leitura: { ok: boolean; motivo?: string }; escrita: { ok: boolean; motivo?: string } },
  primeiroNumero = 1
): string {
  const linhas: string[] = []
  fases.forEach((f, i) => {
    if (f.tipo !== 'ambiente') return
    const numero = f.numero ?? primeiroNumero + i
    const soLeitura = FASE_SO_DE_LEITURA.test(semAcentoDoTexto(`${f.nome ?? ''}\n${f.instrucao ?? ''}\n${(f.padroes ?? []).join('\n')}`))
    for (const { ambiente, comando } of comandosDeAmbienteNaInstrucao(f.instrucao ?? '', nomesDosAmbientes)) {
      let av: ReturnType<typeof avaliar>
      try {
        av = avaliar(ambiente, comando)
      } catch {
        continue
      }
      if (av.leitura.ok) continue
      if (!soLeitura && av.escrita.ok) continue
      const curto = comando.length > 160 ? `${comando.slice(0, 157)}…` : comando
      const motivo = (soLeitura || !av.escrita.motivo ? av.leitura.motivo : av.escrita.motivo) ?? 'recusado pela guarda'
      linhas.push(`- fase ${numero} (${ambiente}${soLeitura ? ', só leitura' : ''}): \`${curto}\` — ${motivo.slice(0, 220)}`)
    }
  })
  if (!linhas.length) return ''
  return (
    'comandos de servidor que a guarda NÃO deixa rodar como a fase pede (a mesma guarda do consultar_ambiente, testada agora — 07/11, REIN: ' +
    'um `git hash-object` aprovado no plano custou 2 triagens e 3 fases):\n' +
    `${linhas.join('\n')}\n` +
    'Troque por um comando de leitura que a guarda aceita (ex.: `find app -type f -name "*.php" -exec md5sum {} +` no lugar de `git hash-object`; ' +
    'teste com consultar_ambiente se tiver dúvida) ou, se o comando roda no clone e não no servidor, diga "no clone" na mesma frase.'
  )
}

/** 14/11 (ponto 3, mudança 1): o teto da resposta do emissor aos pontos que o chat devolveu na conferência. */
export const TETO_DA_RESPOSTA_A_CONFERENCIA = 1500

type GateConferido = 'gate-spec' | 'gate-plano' | 'gate-merge'

/**
 * 14/11 (ponto 3 da avaliação da semana, mudança 1): o chat da atividade confere o cartão do ok ANTES do Jean. Na semana de 09/11 ele
 * comentou 60% dos cartões, e 85 dos 118 comentários completavam o cartão (caso fora do plano, prova da QA, documentação, SPEC incoerente)
 * — o Jean lia, copiava e devolvia. Agora o primeiro cartão de cada ok sai com `conferencia: 'pedir'`: a web o segura até o chat recomendar
 * e, se ele recomenda "Devolver com comentário", devolve ao emissor sem o Jean ver. O emissor corrige ou mantém cada ponto com motivo e
 * chama de novo com `conferencia`; o segundo cartão (`feita`) vai ao Jean com os pontos e a resposta. Uma volta só. Pura.
 */
export function preparoDaConferencia(
  a: Pick<Atividade, 'conferenciaDoChat' | 'teste'>,
  gate: GateConferido,
  resposta: string | undefined,
  quem: string
): { ok: true; campos: Pick<Pergunta, 'conferencia' | 'conferenciaDoChat'> } | { ok: false; mensagem: string } {
  // A rodada de teste tem o dublê no lugar do Jean e não tem chat: nada a conferir.
  if (a.teste) return { ok: true, campos: {} }
  const pendente = a.conferenciaDoChat?.gate === gate ? a.conferenciaDoChat : null
  if (!pendente) return { ok: true, campos: { conferencia: 'pedir' } }
  const r = (resposta ?? '').trim()
  if (r.length < 20 || r.length > TETO_DA_RESPOSTA_A_CONFERENCIA)
    return {
      ok: false,
      mensagem:
        `${r.length ? `"conferencia" tem ${r.length} caracteres; vai de 20 a ${TETO_DA_RESPOSTA_A_CONFERENCIA}.` : 'Falta "conferencia".'} O chat devolveu este cartão na conferência das ${horaLocal(pendente.em)}: chame de novo com "conferencia" — o que você fez com cada ponto (corrigido, e onde; ou mantido, e por quê). Nada foi enviado ao Jean. Os pontos:\n\n${pendente.pontos}`
    }
  return { ok: true, campos: { conferencia: 'feita', conferenciaDoChat: { em: pendente.em, pontos: pendente.pontos, quem, resposta: r } } }
}

/** A volta ao emissor quando o chat devolveu o cartão na conferência. */
export function textoDaDevolucaoDoChat(ferramenta: string, pontos: string): string {
  return (
    `O CHAT da atividade conferiu este cartão ANTES de ele ir ao Jean e o devolveu — o Jean ainda não viu nada, e isto não é devolução dele:\n\n${pontos}\n\n` +
    'Para cada ponto: corrija (registrar_atividade, definir_fases, documentar…) ou mantenha, com o motivo — o chat também erra (2 em 15 comentários conferidos na semana de 09/11). ' +
    `Depois chame ${ferramenta} de novo com "conferencia": o que você fez com cada ponto. É uma volta só: o próximo cartão vai ao Jean com os pontos do chat e a sua resposta.`
  )
}

/**
 * 14/11 (ponto 3, mudança 3): o complemento que só repete o ok ("ok", "pode ir", "sim, pode seguir", "pode mergear") não é comentário a
 * cumprir — vai ao caderno como sempre, mas não vira item cobrado no fechamento. Pura.
 */
export function soConfirmacao(texto: string): boolean {
  const s = texto
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[.!,;:—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) return true
  if (s.length > 40) return false
  const palavras = new Set(['ok', 'okay', 'sim', 'pode', 'ir', 'seguir', 'siga', 'segue', 'aprovado', 'aprovo', 'agora', 'fechar', 'mergear', 'merge', 'rodar', 'executar', 'manda', 'vai', 'bora', 'certo', 'beleza', 'blz', 'perfeito', 'otimo', 'feito', 'entao', 'tudo', 'bem', 'isso', 'x'])
  return s.split(' ').every((p) => palavras.has(p))
}

/** O que o Jean escreveu num cartão, sem o texto padrão do botão. Vazio se ele só clicou. Pura. */
export function complementoDaResposta(opcoes: ReadonlyArray<{ rotulo: string; porque?: string }> | undefined, resposta: string): string {
  let t = String(resposta ?? '').trim()
  if (t === 'Aprovado pela tela.') return ''
  for (const o of opcoes ?? []) {
    const padrao = o.porque ? `${o.rotulo} — ${o.porque}` : o.rotulo
    if (t.startsWith(padrao)) {
      t = t.slice(padrao.length).trim()
      break
    }
  }
  return t
}

export function criarFerramentasArquiteta(
  optsDaPonte: OpcoesArquiteta
): ReturnType<typeof criarServidorEstrito> {
  // 04/11: o que o Jean responde em qualquer cartão vai para o caderno, sem depender de quem perguntou lembrar de anotar.
  const opts: OpcoesArquiteta = {
    ...optsDaPonte,
    perguntar: async (p) => {
      const r = await optsDaPonte.perguntar(p)
      // 14/11 (ponto 3, mudança 1): a devolução da conferência é do chat, não do Jean — nem caderno, nem comentário.
      if (r.porChat) return r
      try {
        const complemento = complementoDaResposta(p.opcoes, r.texto)
        const gate = p.tipo === 'gate-spec' || p.tipo === 'gate-plano' || p.tipo === 'gate-merge' || p.tipo === 'gate-conclusao' ? p.tipo : undefined
        let comentarioId: string | null = null
        if (complemento) {
          atividades.anotarNoCaderno('Jean', `No cartão "${String(p.rotulo ?? p.tipo).slice(0, 80)}": ${complemento.slice(0, 1500)}`, { daPlataforma: true })
          // 14/11 (ponto 3, mudança 3): o comentário ganha id e estado — só a devolução de um ok guarda o `gate` (fica atendida quando o
          // Jean aprova o mesmo ok revisto); o comentário de um ok aprovado é para cumprir e fica em aberto até o fechamento dizer como.
          if (!soConfirmacao(complemento)) comentarioId = atividades.registrarComentarioDoJean(String(p.rotulo ?? p.tipo), complemento, gate && r.aprovado !== true ? gate : undefined)
        }
        if (gate && r.aprovado === true) atividades.atenderComentariosDoGate(gate, comentarioId)
        if (comentarioId) return { ...r, comentarioId }
      } catch {
        // O caderno nunca atrapalha a resposta.
      }
      return r
    }
  }
  const atividades = new AtividadeService({
    home: opts.home,
    projeto: opts.projeto,
    // O checklist da dock vem daqui: mesmo formato de sempre, só que agora
    // atravessa o JSONL em vez de um `emit` de processo (docs/G7.8-PALCO.md §7.8.5).
    aoMudar: (resumo) => opts.emitir({ event: 'atividade', resumo }),
    // G.24 A5: ver o comentário de `copiarSessaoParaAtividade` em
    // `OpcoesArquiteta` — repassado tal e qual, `arquivarPasta` chama isto
    // com a pasta ANTES de mover para o backlog.
    antesDeArquivar: opts.copiarSessaoParaAtividade,
    // 15/11 (ambiente por atividade, etapa 3a): review antes da QA nos cobertos, e rodada nova da QA sem cartão quando o código coberto muda depois do veredito.
    cobertura: () => coberturaDoAmbienteDe(opts),
    provasInvalidadas: (a) => provasInvalidadasDaAtividade(opts, a).ids,
    // 15/11 (rodada 3 da REIN): as registradas de depois do corte não existem para a sessão de teste, nem antes de a atividade existir.
    registradasEscondidas: () => new Set(rodadasEscondidasDaSessao(opts)?.posteriores ?? [])
  })

  // G.29: o papel desta perna. Ausente (ponte antiga, relançamento sem papéis) = a Arquiteta de sempre; é o `ator` de todo evento
  // que esta camada emitia como 'arquiteta' (o executor, o revisor e o observador continuam com os nomes deles).
  const papelDaPerna = (): { papel: Papel; momento?: Momento } => opts.papelAtual?.() ?? { papel: 'arquiteta' }
  const atorDaSessao = (): Papel => papelDaPerna().papel
  // G.29 melhorias por agente, bloco 1b: a perna é do FLUXO COM AGENTES? (o techlead, ou a Arquiteta em algum dos três momentos). O modo
  // antigo — a Arquiteta única, /exec-spec e /exec-plan, atividade legada — não tem momento: ali o plano e a documentação seguem como
  // sempre (fase `documentacao: true` incluída). As regras das decisões 8 e 9 do Jean valem só onde há quem as cumpra.
  const fluxoComAgentes = (): boolean => {
    const p = papelDaPerna()
    return p.papel === 'techlead' || (p.papel === 'arquiteta' && !!p.momento)
  }
  // G.29: a hora (ms) da última resposta do Jean a um `perguntar_ao_jean` NESTE servidor. A triagem com decisão "jean" só vale
  // se o Jean respondeu DEPOIS de ela abrir (`responder_triagem`): sem isto a Arquiteta escreveria "o Jean decidiu" sem ter perguntado.
  let ultimaRespostaDoJeanEm = 0
  const agentes: ContextoDeAgentes = {
    atividades,
    emitir: (e) => opts.emitir(e),
    papelAtual: papelDaPerna,
    validarTetos,
    pastaDoProjeto: opts.projeto.pasta,
    home: opts.home,
    apelido: opts.projeto.apelido,
    arquivosCitados,
    // 1.32 / BG: a regra "o que está no ar" lê as publicações da atividade no índice de escritas do ambiente.
    entradasDoIndice: (slug) => (opts.base ? entradasDaAtividade(opts.base, opts.projeto.apelido, slug, { existsSync, readFileSync }) : []),
    // FLUXO-V3 F7: `ler_tela_no_codigo` (QA) lê a pasta do repositório que ela nomeia.
    repositorios: (opts.projeto.repositorios ?? []).map((r) => ({ nome: r.nome, pasta: r.pasta, ...(r.somenteLeitura ? { somenteLeitura: true } : {}) })),
    repositorioSemSuite: (a) => repositoriosDeCodigoSemSuite(opts, atividades, a),
    conferirDiffDaFase: (a, numero) => conferirDiffDaFase(opts, a, numero),
    arvoresForaDoCommit: (a) => arvoresForaDoCommit(opts, a),
    // 14/11: que ambiente serve cada repositório (ficha) — a fase de um repositório sem publicação própria não vai à QA.
    ambientesDosRepositorios: () => ambientesDosRepositoriosDaFicha(opts.projeto.pasta),
    // 15/11 (ambiente por atividade, etapa 3a): nos repositórios cobertos a QA prova no ambiente e a regra do que está no ar não os vigia.
    coberturaDoAmbiente: () => coberturaDoAmbienteDe(opts),
    situacaoDoAmbiente: (a) => situacaoDoAmbienteDaEntrega(opts, a),
    entregaTocaAmbiente: (a) => entregaTocaRepositorioCoberto(opts, a),
    // 16/11 (rodada 6, item 1): a fumaça da entrega vale enquanto a árvore dos repositórios da atividade não mudar.
    assinaturaDaArvore: (a) => assinaturaDaArvoreDaAtividade(opts, a),
    // 16/11 (rodada 7): "encerrar sem código" só vale com zero commit à frente da base — medido no git, sem rede.
    commitsAlemDaBase: (a) => commitsAlemDaBaseDaAtividade(opts, a)
  }

  // Preview que sobrou de uma sessão anterior (a ponte caiu com o gate do merge
  // aberto): ninguém mais espera aquela resposta, então ele cai aqui.
  void varrerPreviews(join(opts.home, 'atividades'), opts.projeto.apelido).catch(() => {})

  // Discovery dentro da atividade (2026-10-19): chamadas do `observar_projeto`
  // desde que não há atividade aberta. Na terceira rodada da atividade da
  // versão foram 68 leituras em 6 min antes do `iniciar_atividade`, com a
  // regra de "abrir cedo" já na metodologia — invisível na tela. Volta a zero
  // quando uma atividade está aberta.
  let observacoesSemAtividade = 0
  // Recusas seguidas, por atividade, da SPEC acima do teto em `registrar_atividade` (a segunda fica mais firme). Memória da
  // sessão: zera quando a SPEC passa ou quando o processo reinicia — suficiente, a sequência de quatro tentativas é de minutos.
  const recusasDeTamanhoDaSpec = new Map<string, number>()

  // Custo ao vivo (2026-10-19): no máximo a cada 15 s, grava no atividade.json
  // fases fechadas + estimativa das execuções em curso + condução até agora.
  // Chamado a cada mensagem de uso de um executor e a cada retorno de ferramenta.
  const emCursoAoVivo = new Map<number, number>()
  let ultimoCustoAoVivo = { em: 0, usd: -1 }
  const atualizarCustoAoVivo = (): void => {
    try {
      const a = atividades.obterAtiva()
      if (!a) return
      const emCurso = [...emCursoAoVivo.values()].reduce((s, v) => s + v, 0)
      const usd = (a.custoFasesUsd ?? 0) + emCurso + (opts.custoDaConducaoUsd?.() ?? 0)
      const agora = Date.now()
      // Grava quando mudou de verdade (10 centavos) ou a cada 15 s — não a cada mensagem.
      if (Math.abs(usd - ultimoCustoAoVivo.usd) < 0.1 && agora - ultimoCustoAoVivo.em < 15_000) return
      ultimoCustoAoVivo = { em: agora, usd }
      atividades.gravarCustoAoVivo(usd)
    } catch {
      // Estimativa é extra: nunca derruba ferramenta nem fase.
    }
  }
  CUSTO_AO_VIVO.set(opts, { emCurso: emCursoAoVivo, atualizar: atualizarCustoAoVivo })

  // G.25 §7 (R4c) — o revisor de fase em segundo plano: vive no fecho desta
  // função, então dura o processo da arquiteta inteiro (mesma vida de
  // `situacionaisEnviados`, abaixo) — uma fila serial por sessão da
  // arquiteta, nunca por chamada.
  const revisorDeFundo = criarRevisorDeFundo(opts, atividades)

  // `subir_preview` em andamento: uma por vez (ver a ferramenta).
  let subindoPreview = false

  /**
   * O LIMITE DE PASSO desta arquitetura (item 4 de docs/PONTOS-FRACOS-ARQUITETA.md).
   *
   * O Jean tinha dois canais e nenhum servia para falar com uma atividade em
   * curso: ou ela pergunta e ele responde (`.resposta.json`, válido só enquanto
   * há pergunta pendente), ou ele INTERROMPE (`.interromper`, que corta o
   * turno). Numa atividade de uma hora, ver pelo pulso que o plano cresceu de 3
   * para 7 fases e discordar dava uma opção só: matar a sessão.
   *
   * A pesquisa (claude-code#30492, pydantic-ai-harness#89, Kiro) separa
   * *steering* — entregue NO MEIO do turno, num limite de passo — de
   * *follow-up*, entregue depois; e recomenda fila drenada em limites de
   * iteração, *"sem hard interrupt"*. Aqui o limite de passo natural é o
   * RETORNO DE FERRAMENTA: é o único ponto em que o texto que ela vai ler a
   * seguir passa por código nosso, sem custar turno nem cortar nada.
   *
   * Um ponto único de propósito: espalhar a checagem por dezesseis ferramentas
   * é garantir que a décima sétima nasça sem ela.
   */
  // G.29 (27/10): `custoDaConducaoUsd` da ponte é a conta da PERNA corrente; com agentes a condução da atividade é a
  // soma por papel que a ponte grava em `custoPorPapelUsd`. A primeira atividade real gravou US$ 0,72 (só a última
  // perna) quando os papéis somavam 3,94. Vale o maior dos dois, para o fluxo antigo (sem papéis) não mudar.
  function conducaoRegistravel(a: Atividade, conducaoDaPerna: number): number {
    const porPapel = a.custoPorPapelUsd
    const soma = porPapel ? Object.values(porPapel).reduce((t, v) => t + (typeof v === 'number' ? v : 0), 0) : 0
    return Math.max(conducaoDaPerna, soma)
  }

  function entregar<R extends { content: Array<{ type: 'text'; text: string }>; isError?: boolean }>(r: R): R {
    atualizarCustoAoVivo()
    // G.29 (27/10, primeira atividade real): as recusas e orientações escritas para a Arquiteta única citam
    // `marcar_fase` e `registrar_sub_atividade`, que o techlead não tem; ele seguiu o texto, a lista por papel recusou
    // e ele perdeu dois passos. Ponto único de saída, então a tradução é feita aqui, só na perna do techlead.
    // (Decisão 8 do Jean, 27/10: `acrescentar_fase` deixou de ser traduzida para `pedir_triagem` — o techlead agora a tem, só com `origem: techlead`.)
    if (papelDaPerna().papel === 'techlead') {
      for (const c of r.content) {
        if (c.type !== 'text' || !c.text) continue
        c.text = c.text
          .replace(/\bmarcar_fase\b/g, 'julgar_fase')
          .replace(/\bregistrar_sub_atividade\b/g, 'pedir_triagem')
      }
    }
    // Texto que passou do teto mas coube na folga de 10% (`FOLGA_DE_TAMANHO`): o aviso curto vai no fim do retorno. Recusa
    // (`isError`) não leva — não gravou nada — e descarta os avisos, para não vazarem para a chamada seguinte.
    const avisosDeTamanho = avisosDeTamanhoPendentes
    avisosDeTamanhoPendentes = []
    if (avisosDeTamanho.length && !r.isError) {
      const ultimoDoRetorno = r.content[r.content.length - 1]
      if (ultimoDoRetorno) ultimoDoRetorno.text = `${ultimoDoRetorno.text}\n\n⚠ ${avisosDeTamanho.join(' ')}`
    }
    let recado: string | null = null
    try {
      recado = opts.recadoPendente?.() ?? null
    } catch {
      // Recado é extra: nenhuma falha de leitura dele pode derrubar o
      // resultado de uma ferramenta que já rodou.
      recado = null
    }
    if (recado) {
      const ultimo = r.content[r.content.length - 1]
      if (ultimo) {
        // Anexado ao resultado, não emitido como evento: ela não "recebe
        // mensagens" — ela lê o retorno da ferramenta que acabou de chamar, e
        // é por isso que isto chega sem interromper nada.
        ultimo.text = `${ultimo.text}\n\n---\n\n📩 **Recado do Jean, chegado agora:** ${recado}`
        // A entrega vira evento para o espelho poder mostrar que o recado chegou —
        // sem isso, o Jean escreve e nunca sabe se ela leu.
        opts.emitir({ event: 'recado-entregue', texto: recado })
      }
    }

    // O reforço do item 3 (ver o comentário de `contextoFoiPodado` em
    // `OpcoesArquiteta`): mesmo ponto único de injeção do recado, mesmo
    // motivo — um resumo de compactação pode convencer a arquiteta de que
    // ela já sabe o estado, e o aviso precisa chegar na PRÓXIMA ferramenta
    // que ela chamar, qualquer que seja, não só `estado_da_atividade`.
    let compactado = false
    try {
      compactado = opts.contextoFoiPodado?.() ?? false
    } catch {
      // Reforço é extra: falha ao consultar não pode derrubar um resultado
      // que já rodou (mesmo raciocínio do `recado`, acima).
      compactado = false
    }
    if (compactado) {
      const ultimo = r.content[r.content.length - 1]
      if (ultimo) {
        ultimo.text = `${ultimo.text}\n\n---\n\n⚠️ **O contexto desta sessão foi compactado e RESUMIU TUDO** (sem preservar o trecho recente) — antes de confiar no que você lembra ter decidido, releia SPEC.md/PLAN.md/historico.md na pasta da atividade: é ali que a decisão real está gravada, não no que sobrou da conversa.`
        opts.emitir({ event: 'contexto-podado-avisado' })
      }
    }

    return r
  }

  const texto = (t: string): ReturnType<typeof blocoTexto> => entregar(blocoTexto(t))
  const erro = (t: string): ReturnType<typeof blocoErro> => entregar(blocoErro(t))

  /**
   * As ferramentas de AMBIENTE (e a prova de tela) abrem sozinhas a fase de ambiente que é a próxima pendente — ver
   * `abrirFaseDeAmbienteSePronta`. Chamada ANTES de `registrarObservacao`, que passa a creditar a tentativa recém-aberta.
   * Devolve a frase que a resposta da ferramenta leva ("a fase N foi aberta"), ou '' quando nada foi aberto.
   */
  const chegouAoServidor = (r: { ok: boolean; saida: string }): boolean =>
    r.ok || !/^(recusado|ambiente ".*" não existe|não consegui ler os ambientes|VPN não subiu)/.test(r.saida)
  function abrirFaseDeAmbienteDaChamada(): string {
    const f = atividades.abrirFaseDeAmbienteSePronta()
    return f
      ? `\n\n(A fase ${f.numero} "${f.nome}" é de AMBIENTE e estava pendente: esta chamada a ABRIU — tentativa ${f.tentativa} — e conta como a observação dela. Quando o trabalho da fase estiver provado, marcar_fase(${f.numero}, 'ok', evidência).)`
      : ''
  }

  // ------------------------------------------------------------------ a receita de publicação da ficha (BF, 1.31) e o teto de
  // escritas soltas por fase de ambiente (BE, 1.30) — quinta atividade da REIN, 30/10. Ver `receitaDePublicacao.ts`.
  const publicacaoDaFicha = (ambiente: string | null | undefined): PublicacaoDaFicha | undefined => {
    if (!ambiente) return undefined
    try {
      return lerAmbientes(opts.projeto.pasta)[ambiente]?.publicacao
    } catch {
      return undefined
    }
  }
  /** Os backups que ESTA atividade criou ao publicar (destinos de `mv` com cara de backup): ninguém os apaga nela. */
  const ARQUIVO_DOS_BACKUPS = 'backups-da-publicacao.json'
  const backupsDaAtividade = (a: Atividade | null): string[] => {
    if (!a) return []
    try {
      const caminho = join(a.pasta, 'observacoes', ARQUIVO_DOS_BACKUPS)
      if (!existsSync(caminho)) return []
      const lido = JSON.parse(readFileSync(caminho, 'utf8')) as unknown
      return Array.isArray(lido) ? lido.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  }
  const lembrarBackups = (a: Atividade | null, novos: readonly string[]): void => {
    if (!a || !novos.length) return
    try {
      mkdirSync(join(a.pasta, 'observacoes'), { recursive: true })
      const todos = [...new Set([...backupsDaAtividade(a), ...novos])]
      writeFileSync(join(a.pasta, 'observacoes', ARQUIVO_DOS_BACKUPS), JSON.stringify(todos, null, 2), 'utf8')
    } catch {
      // Sem o registro, a guarda do backup só não pega o próximo `rm`: nunca derruba a publicação que acabou de rodar.
    }
  }
  /** O que a receita da ficha proíbe num comando de escrita (solto ou passo de plano): git no servidor, apagar backup desta atividade. */
  const recusaDaReceita = (ambiente: string, comando: string): string | null => {
    const p = publicacaoDaFicha(ambiente)
    if (p?.git === 'nunca' && ehGitDeEscrita(comando)) {
      return `recusado antes de perguntar ao Jean: a receita de publicação de "${ambiente}" (ficha) diz que o git do servidor NÃO se toca — nem reset, nem checkout, nem stash, nem pull. Publica-se por troca de pastas (envio para \`.novo\`, \`mv\` com backup \`${p.backup ?? '.pubNN'}\`). O comando era: \`${comando}\`.`
    }
    const backup = backupQueOComandoApaga(comando, backupsDaAtividade(atividades.obterAtiva()))
    return backup ? recusaDeBackupApagado(backup) : null
  }
  /**
   * 07/11 (REIN, aceite da 6.2): os comandos de servidor das fases de ambiente passam pela guarda ANTES do ok — ver
   * `recusaDosComandosDeAmbiente`. Sem ficha legível ou sem a ponte de ambientes, não recusa (a guarda de sempre continua na execução).
   */
  const recusaDosComandosDeAmbienteDoPlano = async (
    fases: ReadonlyArray<{ numero?: number; nome?: string; tipo?: string; instrucao?: string; padroes?: readonly string[]; repositorio?: string | null }>,
    primeiroNumero = 1,
    fasesDeContexto: ReadonlyArray<{ tipo?: string; repositorio?: string | null }> = []
  ): Promise<string> => {
    if (!fases.some((f) => f.tipo === 'ambiente')) return ''
    let ambientesDaFicha: ReturnType<typeof lerAmbientes>
    try {
      ambientesDaFicha = lerAmbientes(opts.projeto.pasta)
    } catch {
      return ''
    }
    const nomes = Object.keys(ambientesDaFicha)
    if (!nomes.length) return ''
    // 15/11 (ambiente por atividade, etapa 3a): nos repositórios cobertos o plano não tem fase de publicação na homologação (é depois do merge, pela plataforma).
    const doCoberto = recusaDePublicacaoDeRepositorioCoberto(fases, ambientesDaFicha, coberturaDoAmbienteDe(opts)?.cobertos ?? [], primeiroNumero)
    // 07/11 (REIN, 6.3): a fase que publica traz o build EXATO da ficha — ver `buildDaFichaQueFaltaNaPublicacao`.
    const doBuild = recusaDoBuildDaFichaNaPublicacao(
      buildDaFichaQueFaltaNaPublicacao(
        fases,
        Object.fromEntries(Object.entries(ambientesDaFicha).map(([nome, amb]) => [nome, amb.publicacao])),
        opts.projeto.apelido,
        primeiroNumero,
        fasesDeContexto
      )
    )
    const doServidor = await recusaDosComandosDeServidor(fases, nomes, primeiroNumero)
    return [doCoberto, doBuild, doServidor].filter(Boolean).join('\n\n')
  }
  const recusaDosComandosDeServidor = async (
    fases: ReadonlyArray<{ numero?: number; nome?: string; tipo?: string; instrucao?: string; padroes?: readonly string[] }>,
    nomes: string[],
    primeiroNumero: number
  ): Promise<string> => {
    // Só carrega o ambiente.mjs quando há comando de servidor a conferir: ele lê as variáveis na carga do módulo.
    if (!fases.some((f) => f.tipo === 'ambiente' && comandosDeAmbienteNaInstrucao(f.instrucao ?? '', nomes).length > 0)) return ''
    let mod: {
      avaliarLeitura?: (p: string, a: string, c: string) => { ok: boolean; motivo?: string }
      avaliarEscrita?: (p: string, a: string, c: string) => { ok: boolean; motivo?: string }
    }
    try {
      mod = await import(CAMINHO_AMBIENTE_MJS)
    } catch {
      return ''
    }
    const { avaliarLeitura, avaliarEscrita } = mod
    if (typeof avaliarLeitura !== 'function' || typeof avaliarEscrita !== 'function') return ''
    return recusaDosComandosDeAmbiente(
      fases,
      nomes,
      (ambiente, comando) => {
        const escrita = avaliarEscrita(opts.projeto.pasta, ambiente, comando)
        const daReceita = escrita.ok ? recusaDaReceita(ambiente, comando) : null
        return { leitura: avaliarLeitura(opts.projeto.pasta, ambiente, comando), escrita: daReceita ? { ok: false, motivo: daReceita } : escrita }
      },
      primeiroNumero
    )
  }
  /** Cartões de escrita solta (executar/enviar) por fase de ambiente em curso: chave `slug#fase`. Vive o processo da Arquiteta. */
  const escritasSoltas = new Map<string, number>()
  /** 15/11 (avaliação de 14/11, 1.1): a barreira de `executar_fase` de código com ambiente em curso recusa UMA vez por conjunto de fases de ambiente (`slug#números`). */
  const barreiraDoAmbienteJaAvisou = new Set<string>()
  // 14/11 (ponto 2): com várias fases de ambiente em curso (a 7.5 tinha a 4, a 10 e a 12), a conta ia sempre para a PRIMEIRA, e as fases
  // novas nasciam com o teto gasto. Vale a que ficou em curso por último — a que a chamada está cumprindo.
  const chaveDaFaseDeAmbienteEmCurso = (): string | null => {
    const a = atividades.obterAtiva()
    const emCurso = (a?.fases ?? []).filter((x) => x.estado === 'em-curso' && x.tipo === 'ambiente')
    const f = emCurso.reduce<(typeof emCurso)[number] | undefined>((ultima, x) => (!ultima || (x.emCursoDesdeIso ?? '') >= (ultima.emCursoDesdeIso ?? '') ? x : ultima), undefined)
    return a && f ? `${a.slug}#${f.numero}` : null
  }
  const recusaPorEscritaSolta = (ambiente: string, oQue: 'comando' | 'envio'): string | null => {
    const chave = chaveDaFaseDeAmbienteEmCurso()
    if (!chave) return null
    const ja = escritasSoltas.get(chave) ?? 0
    return ja >= MAX_ESCRITAS_SOLTAS_POR_FASE ? recusaDeEscritaSolta(ambiente, ja, oQue) : null
  }
  const contarEscritaSolta = (): void => {
    const chave = chaveDaFaseDeAmbienteEmCurso()
    if (chave) escritasSoltas.set(chave, (escritasSoltas.get(chave) ?? 0) + 1)
  }

  /**
   * "Uma vez só por situação" para as quatro seções situacionais da arquiteta
   * (2026-09-10, item 18 do PONTOS-FRACOS-ARQUITETA.md) — chave da situação →
   * slugs de atividade que já a receberam. O molde é o aviso de compactação
   * (`contextoFoiPodado`, acima): lá quem garante o "uma vez" é quem PRODUZ o
   * sinal (a ponte consome a flag e volta a `false`); aqui não há produtor
   * externo — a situação é detectada aqui dentro, de novo a cada chamada — e
   * por isso o "uma vez" precisa de memória própria. Por SLUG, não global: a
   * mesma sessão pode viver várias atividades (uma concluída, outra aberta
   * a seguir), e cada atividade que entra numa situação merece o bloco de
   * novo — é conhecimento novo para ELA, não repetição da anterior.
   *
   * Vive no fecho de `criarFerramentasArquiteta`, então dura o processo da
   * arquiteta (um `ponte-arquiteta.mjs` por sessão): reiniciar o processo
   * esquece o que já foi avisado, e está certo esquecer — sessão nova é
   * contexto novo, do mesmo jeito que `contextoFoiPodado` também zera.
   */
  const jaAvisadaSituacao: Record<string, Set<string>> = {}
  function primeiraVez(chave: string, slug: string | undefined | null): boolean {
    if (!slug) return false
    const vistos = (jaAvisadaSituacao[chave] ??= new Set<string>())
    if (vistos.has(slug)) return false
    vistos.add(slug)
    return true
  }

  /**
   * Anexa uma seção situacional ao RETORNO de uma ferramenta da própria
   * arquiteta — irmã de `anexarSituacional`, que anexa ao CONTRATO de uma
   * sub-sessão (executor/revisor). Reusa `anexarSituacional` para o texto (é
   * ele quem sabe ler `opts.situacionais` e devolver vazio quando a chave
   * some do arquivo vivo); o que muda aqui é ONDE o texto entra — no último
   * bloco do `content`, igual ao recado do Jean e ao aviso de compactação
   * dentro de `entregar()`, acima. Dois mecanismos de anexar teria sido o
   * segundo caminho que o pedido pediu para não abrir.
   */
  function comSituacional<R extends { content: Array<{ type: 'text'; text: string }> }>(
    r: R,
    chave: string
  ): R {
    const bloco = anexarSituacional(opts, chave)
    if (!bloco) return r
    const ultimo = r.content[r.content.length - 1]
    if (ultimo) ultimo.text = `${ultimo.text}${bloco}`
    return r
  }

  /**
   * PENDENCIAS-V2 item 5: os nomes dos logins da ficha do navegador (`navegador.json`) — com mais de um, o `comoProvar` de fase de
   * tela precisa dizer qual. Ficha ilegível conta como "sem login": a recusa de `comoProvar` não pode nascer de um JSON quebrado.
   */
  /** Avaliação de 30/10 (C4): onde a PO pode olhar a experiência — as URLs da ficha do navegador (hosts e logins) e as APIs dos ambientes (urlBase). */
  function ondeAPoOlhaAExperiencia(): { urls: string[]; apis: string[] } {
    const urls = new Set<string>()
    const apis = new Set<string>()
    try {
      const config = lerConfigNavegador(opts.projeto.pasta)
      for (const h of config?.hosts ?? []) if (h.trim()) urls.add(/^https?:\/\//i.test(h) ? h.trim() : `https://${h.trim()}`)
      for (const l of Object.values(config?.logins ?? {})) if (l.url?.trim()) urls.add(l.url.trim())
    } catch {
      // Sem ficha, sem URL — a chamada avisa em vez de recusar.
    }
    try {
      // `urlBase`/`url` são campos livres da ficha (não estão no tipo `Ambiente`, e `lerAmbientes` os deixa de fora): lidos do JSON cru,
      // como `ferramentas-qa.ts` faz para os hosts.
      const bruto = JSON.parse(readFileSync(join(pastaIA(opts.projeto.pasta), 'environment', 'ambientes.json'), 'utf8')) as Record<string, Record<string, unknown>>
      for (const amb of Object.values(bruto)) {
        const base = typeof amb?.urlBase === 'string' ? amb.urlBase : typeof amb?.url === 'string' ? amb.url : ''
        if (base.trim()) apis.add(base.trim())
      }
    } catch {
      // Sem ambientes, sem API conhecida.
    }
    return { urls: [...urls].slice(0, 4), apis: [...apis].slice(0, 4) }
  }
  function loginsDaFicha(): string[] {
    try {
      return Object.keys(lerConfigNavegador(opts.projeto.pasta)?.logins ?? {})
    } catch {
      return []
    }
  }

  /**
   * PENDENCIAS-V2 item 6: o texto do `CLAUDE.md` do repositório de uma fase (ou da raiz do projeto, numa pasta só / "projeto"), para
   * extrair o comando que ele exige para um tipo de arquivo. `''` quando não existe ou não dá para ler — sem CLAUDE.md não há aviso.
   */
  function lerClaudeMdDoRepositorio(repositorio: string | undefined): string {
    const pasta = repositorio && repositorio !== RAIZ_DO_PROJETO ? (repositorioPorNome(opts.projeto, repositorio)?.pasta ?? opts.projeto.pasta) : opts.projeto.pasta
    try {
      const caminho = join(pasta, 'CLAUDE.md')
      return existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
    } catch {
      return ''
    }
  }

  /**
   * PENDENCIAS-V2 item 16: os arquivos que as fases tocaram, por repositório — a união dos `fases/fase-N.diff` com o que o pacote mediu
   * e o que as instruções citam (`arquivosTocadosPelaAtividade`). Num projeto com vários repositórios o caminho vem com o nome do
   * repositório na frente (`api/app/X.php`), e cada repositório recebe só os seus, sem o prefixo; numa pasta só, tudo é dela.
   */
  function arquivosTocadosPorRepositorio(a: Atividade): Array<{ nome?: string; pasta: string; arquivos: string[] }> {
    const tocados = arquivosTocadosPelaAtividade(a.pasta, a.fases, arquivosCitados)
    const todos = repartidosPorRepositorio(a, tocados)
    if (!ehMultiRepo(opts.projeto)) return todos
    // 16/11 (rodada 10 da REIN, item 4): o pedido ao revisor listou "**Ctrle**: a SUÍTE INTEIRA" porque a instrução de uma fase da Api CITAVA
    // um arquivo do Ctrle (cadgeral.php:2619) — repositório de outra equipe, que a atividade não tocou nem tem fase. O arquivo só CITADO
    // não faz o repositório entrar: precisa de arquivo realmente tocado (snapshot ou `arquivosTocados`) ou de uma fase dele.
    const reais = repartidosPorRepositorio(a, arquivosTocadosPelaAtividade(a.pasta, a.fases, () => []))
    return todos.filter((r) => reais.some((x) => x.nome === r.nome && x.arquivos.length) || a.fases.some((f) => f.repositorio === r.nome))
  }

  function repartidosPorRepositorio(a: Atividade, tocados: string[]): Array<{ nome?: string; pasta: string; arquivos: string[] }> {
    if (!ehMultiRepo(opts.projeto)) return [{ pasta: opts.projeto.pasta, arquivos: tocados }]
    return (opts.projeto.repositorios ?? [])
      .filter((r) => !r.somenteLeitura)
      .map((r) => ({ nome: r.nome, pasta: r.pasta, arquivos: tocados.filter((t) => t.startsWith(`${r.nome}/`)).map((t) => t.slice(r.nome.length + 1)) }))
      .filter((r) => r.arquivos.length || a.fases.some((f) => f.repositorio === r.nome))
  }

  /**
   * Item 16: o pedido de testes por ÁREA do mapa (`mapaDeTestes` do ambientes.json de cada repositório × arquivos tocados), ou `null`
   * quando nada dá para medir (nenhum arquivo tocado em repositório nenhum). Sem mapa no repositório, "sem mapa de testes: suíte inteira".
   */
  function testesPorAreaDoMapa(a: Atividade): ReturnType<typeof pedidoDeTestesPorArea> | null {
    const porRepo = arquivosTocadosPorRepositorio(a)
    if (!porRepo.some((r) => r.arquivos.length)) return null
    const entradas = porRepo.map((r) => {
      let mapa: Record<string, string> = {}
      try {
        const ambientes = lerAmbientes(r.pasta)
        const doAmbiente = a.ambiente ? ambientes[a.ambiente]?.mapaDeTestes : undefined
        mapa = doAmbiente ?? Object.assign({}, ...Object.values(ambientes).map((amb) => amb.mapaDeTestes ?? {}))
      } catch {
        mapa = {}
      }
      const semMapa = !Object.keys(mapa).length
      return { nome: r.nome, pasta: r.pasta, arquivos: r.arquivos, semMapa, areas: semMapa ? [] : areasDoMapaParaArquivos(mapa, r.arquivos) }
    })
    // 16/11 (rodada 9, item 1): a suíte inteira que a plataforma mede em paralelo ao review final NÃO é pedida ao revisor.
    const emParalelo = reposDaSuiteEmParaleloAoReview(opts, atividades, a).map((r) => r.nome)
    return pedidoDeTestesPorArea(entradas, a.escopoDeTeste, emParalelo)
  }

  /** Item 6: as verificações que o `CLAUDE.md` de cada repositório exige para os tipos de arquivo que o diff da atividade mudou. */
  function verificacoesDaCasaDoDiff(a: Atividade): ReturnType<typeof paragrafoDasVerificacoesDaCasa> {
    return paragrafoDasVerificacoesDaCasa(
      arquivosTocadosPorRepositorio(a)
        .filter((r) => r.arquivos.length)
        .map((r) => ({ nome: r.nome, claudeMd: lerClaudeMdDoRepositorio(r.nome), arquivos: r.arquivos }))
    )
  }

  /**
   * 16/11 (rodada 10 da REIN, item 4): o que a verificação da ÚLTIMA fase de código do repositório rodou, quando a árvore de hoje é a mesma
   * em que ela rodou (o hash gravado no `.depois.json`). Árvore diferente, hash que não dá para medir ou arquivo ausente: `undefined`, e o
   * revisor segue pedido a rodar as estáticas como antes — sem prova de igualdade, nada vale como já rodado.
   */
  function verificacaoJaRodadaDoRepositorio(a: Atividade, nome: string, pasta: string): VerificacaoJaRodada | undefined {
    const ultima = a.fases
      .filter((f) => f.estado === 'ok' && f.tipo !== 'ambiente' && !f.documentacao && !f.medicao && (f.repositorio ?? '') === nome && (f.arquivosTocados?.length ?? 0) > 0)
      .sort((x, y) => y.numero - x.numero)[0]
    if (!ultima) return undefined
    try {
      const arquivo = join(a.pasta, 'fases', `verificacao-fase-${ultima.numero}.depois.json`)
      if (!existsSync(arquivo)) return undefined
      const lido = JSON.parse(readFileSync(arquivo, 'utf8')) as { arvore?: string; resultados?: VerificacaoJaRodada['resultados'] }
      const agora = hashDaArvoreDeTrabalho(pasta)
      if (!lido.arvore || !agora || lido.arvore !== agora || !lido.resultados?.length) return undefined
      return { nome, numero: ultima.numero, em: statSync(arquivo).mtime.toISOString(), resultados: lido.resultados }
    } catch {
      return undefined
    }
  }

  /**
   * G.22 (fase 4/5) — as ferramentas de INTEGRAÇÃO desta sessão: só existem
   * quando `opts.integracoes` chega preenchido (a ponte já leu a ficha e
   * montou o plano, `planoDeIntegracoes`) E o nome curto está em
   * `ferramentasVercel`/`publicarBranch` — o MESMO filtro que decidiu
   * `allowedTools` do lado da ponte, aplicado aqui de novo do lado do
   * REGISTRO: uma ferramenta que a ficha não libera nem chega a existir no
   * servidor, não só fica fora de `allowedTools`.
   */
  // Sem anotação de retorno de propósito: cada `tool(...)` tem um tipo
  // GENÉRICO próprio (o shape zod dele), do mesmo jeito que o array literal
  // `tools: [tool(...), tool(...), ...]` logo abaixo não anota nada — forçar
  // um `ReturnType<typeof tool>[]` aqui colapsaria todos para UMA
  // instanciação do genérico e o `tsc` recusaria cada `.push()` de shape
  // diferente. `any[]` é o mesmo escape que `criarServidorEstrito` já faz
  // internamente (`ferramentaEstrita.ts`, `apertar`) para o mesmo problema.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function construirFerramentasDeIntegracoes(): any[] {
    const integ = opts.integracoes
    if (!integ) return []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const extras: any[] = []
    const temVercel = (nome: string): boolean => integ.ferramentasVercel.includes(nome)
    const cliente: ClienteVercel =
      integ.clienteVercel ?? criarClienteVercel({ lerToken: () => lerValorDoEnv(integ.caminhoContaEnv, 'VERCEL_TOKEN') })
    const listaDeProjetos = integ.politica.integracoes.vercel.projetos
    const projetoPermitido = (projeto: string): boolean => !listaDeProjetos || listaDeProjetos.includes(projeto)
    const recusaProjeto = (projeto: string): ReturnType<typeof blocoErro> =>
      erro(
        `o projeto Vercel "${projeto}" não está na lista liberada para este projeto (${(listaDeProjetos ?? []).join(', ') || '(nenhum)'}).`
      )

    if (temVercel('vercel_projetos')) {
      extras.push(
        tool(
          'vercel_projetos',
          'Lista os projetos Vercel visíveis para a conta deste projeto — nome, framework. Se a ficha de acessos limitar a projetos específicos, só eles aparecem aqui.',
          {},
          async () => {
            const todos = await cliente.projetos()
            const visiveis = listaDeProjetos ? todos.filter((p) => listaDeProjetos.includes(p.name)) : todos
            return texto(
              visiveis.length
                ? visiveis.map((p) => `- ${p.name} (${p.framework ?? 'sem framework declarado'})`).join('\n')
                : '(nenhum projeto visível)'
            )
          }
        )
      )
    }
    if (temVercel('vercel_deploys')) {
      extras.push(
        tool(
          'vercel_deploys',
          'Lista os deploys mais recentes de um projeto Vercel — estado (READY/ERROR/BUILDING/…), alvo (production/preview) e quando foi criado.',
          {
            projeto: z.string().min(1).describe('Nome do projeto na Vercel, ex.: "ctrle2-web".'),
            limite: z.number().int().min(1).max(50).optional().describe('Quantos deploys trazer (padrão 10).')
          },
          async ({ projeto, limite }) => {
            if (!projetoPermitido(projeto)) return recusaProjeto(projeto)
            const deploys = await cliente.deploys(projeto, limite ?? 10)
            return texto(
              deploys.length
                ? deploys
                    .map((d) => `- ${d.uid} · ${d.state} · ${d.target ?? 'preview'} · ${new Date(d.created).toISOString()} · ${d.url}`)
                    .join('\n')
                : '(nenhum deploy encontrado)'
            )
          }
        )
      )
    }
    if (temVercel('vercel_deploy_detalhe')) {
      extras.push(
        tool(
          'vercel_deploy_detalhe',
          'Estado de um deploy Vercel específico e os eventos de build/runtime — a evidência para saber se "ficou verde" antes de concluir.',
          { idOuUrl: z.string().min(1).describe('O uid do deploy ou a URL dele.') },
          async ({ idOuUrl }) => {
            const d = await cliente.deployDetalhe(idOuUrl)
            const eventos = d.eventos.map((e) => `[${e.tipo}] ${e.texto}`).join('\n')
            return texto(`Estado: ${d.estado}\nURL: ${d.url}\n\nEventos:\n${eventos || '(sem eventos)'}`)
          }
        )
      )
    }
    if (temVercel('vercel_env_nomes')) {
      extras.push(
        tool(
          'vercel_env_nomes',
          'Lista as variáveis de ambiente de um projeto Vercel — SÓ nome e alvo (production/preview/development), NUNCA o valor.',
          { projeto: z.string().min(1).describe('Nome do projeto na Vercel.') },
          async ({ projeto }) => {
            if (!projetoPermitido(projeto)) return recusaProjeto(projeto)
            const envs = await cliente.envNomes(projeto)
            return texto(
              envs.length
                ? envs.map((e) => `- ${e.key} (${e.type}) → ${e.target.join(', ') || '(nenhum alvo)'}`).join('\n')
                : '(nenhuma variável)'
            )
          }
        )
      )
    }
    if (temVercel('vercel_env_definir')) {
      extras.push(
        tool(
          'vercel_env_definir',
          'Define (cria ou atualiza) uma variável de ambiente num projeto Vercel.',
          {
            projeto: z.string().min(1).describe('Nome do projeto na Vercel.'),
            chave: z.string().min(1).describe('Nome da variável, ex.: "DATABASE_URL".'),
            valor: z.string().describe('O valor — nunca repita este valor no seu texto de resposta.'),
            alvos: z
              .array(z.enum(['production', 'preview', 'development']))
              .min(1)
              .describe('Em quais ambientes ela vale.')
          },
          async ({ projeto, chave, valor, alvos }) => {
            if (!projetoPermitido(projeto)) return recusaProjeto(projeto)
            await cliente.envDefinir(projeto, chave, valor, alvos)
            return texto(`Variável "${chave}" definida em ${projeto} (${alvos.join(', ')}).`)
          }
        )
      )
    }
    if (temVercel('vercel_redeploy')) {
      extras.push(
        tool(
          'vercel_redeploy',
          'Dispara um novo deploy a partir de um deploy existente (redeploy) — herda as configurações dele.',
          { deployId: z.string().min(1).describe('O uid do deploy a repetir.') },
          async ({ deployId }) => {
            const r = await cliente.redeploy(deployId)
            return texto(`Novo deploy disparado: ${r.uid} — ${r.url}`)
          }
        )
      )
    }
    if (temVercel('vercel_promover')) {
      extras.push(
        tool(
          'vercel_promover',
          'Aponta a produção de um projeto Vercel para um deploy específico (promote).',
          {
            projeto: z.string().min(1).describe('Nome do projeto na Vercel.'),
            deployId: z.string().min(1).describe('O uid do deploy a promover.')
          },
          async ({ projeto, deployId }) => {
            if (!projetoPermitido(projeto)) return recusaProjeto(projeto)
            await cliente.promover(projeto, deployId)
            return texto(`${projeto}: produção apontada para o deploy ${deployId}.`)
          }
        )
      )
    }
    if (temVercel('vercel_rollback')) {
      extras.push(
        tool(
          'vercel_rollback',
          'Volta a produção de um projeto Vercel para um deploy anterior (rollback).',
          {
            projeto: z.string().min(1).describe('Nome do projeto na Vercel.'),
            deployId: z.string().min(1).describe('O uid do deploy para o qual voltar.')
          },
          async ({ projeto, deployId }) => {
            if (!projetoPermitido(projeto)) return recusaProjeto(projeto)
            await cliente.rollback(projeto, deployId)
            return texto(`${projeto}: produção revertida para o deploy ${deployId}.`)
          }
        )
      )
    }
    if (temVercel('vercel_dominio_adicionar')) {
      extras.push(
        tool(
          'vercel_dominio_adicionar',
          'Associa um domínio JÁ EXISTENTE (comprado fora daqui) a um projeto Vercel. Nunca compra domínio.',
          {
            projeto: z.string().min(1).describe('Nome do projeto na Vercel.'),
            dominio: z.string().min(3).describe('O domínio, ex.: "app.exemplo.com".')
          },
          async ({ projeto, dominio }) => {
            if (!projetoPermitido(projeto)) return recusaProjeto(projeto)
            await cliente.dominioAdicionar(projeto, dominio)
            return texto(`Domínio "${dominio}" associado a ${projeto}.`)
          }
        )
      )
    }
    if (temVercel('vercel_criar_projeto')) {
      extras.push(
        tool(
          'vercel_criar_projeto',
          'Cria um projeto NOVO na Vercel, ligado a um repositório do GitHub — não passa pela lista de projetos liberados (a ficha permitiu criar).',
          {
            nome: z.string().min(1).describe('Nome do novo projeto na Vercel.'),
            repo: z.string().min(3).describe('O repositório GitHub, formato "dono/nome".'),
            framework: z.string().optional().describe('Framework detectável pela Vercel, quando souber (ex.: "vue", "nextjs").'),
            rootDirectory: z.string().optional().describe('Subpasta do repositório onde o projeto vive, em monorepo.')
          },
          async ({ nome, repo, framework, rootDirectory }) => {
            const r = await cliente.criarProjeto(nome, { repo, framework, rootDirectory })
            return texto(`Projeto Vercel criado: ${r.name} (${r.id}), ligado a ${repo}.`)
          }
        )
      )
    }
    if (integ.publicarBranch) {
      extras.push(
        tool(
          'publicar_branch',
          'Publica a branch da atividade ativa no remoto (`git push -u origin <branch>`), SEM concluir a atividade — use antes de abrir o PR num projeto autônomo, para conseguir acompanhar o deploy antes de fechar. Recusa se não houver atividade ativa ou se ela ainda não tiver branch.',
          {},
          async () => {
            const a = atividades.obterAtiva()
            if (!a) return erro('não há atividade ativa.')
            // PENDENCIAS-V3 1.1 (decisão AI, 28/10): rodada de teste não publica — a rodada 1 empurrou `…-teste-1` para o Azure da
            // Rein nos três repositórios. A branch fica local, como referência da rodada.
            if (a.teste) {
              // 15/11 (rodada 3 da REIN): agora RECUSA (antes era texto): a ferramenta só serve para publicar, e rodada de teste nunca faz push.
              return erro(`rodada de teste: a branch \`${a.branch ?? branchPadraoDaAtividade(a.slug)}\` fica só no clone da VPS — teste não é evolução real e não deixa branch no remoto do cliente. Esta ferramenta só serve para publicar: não a chame; siga para o fechamento (concluir_atividade).`)
            }
            if (ehMultiRepo(opts.projeto)) {
              const p = publicarPorRepositorio(opts, a)
              if (!p.texto) return erro('esta atividade ainda não tem branch em nenhum repositório — ela nasce ao aprovar o plano.')
              return p.ok ? texto(`Publicado:\n${p.texto}`) : erro(`Publicação incompleta:\n${p.texto}`)
            }
            if (!a.branch) {
              return erro(
                'esta atividade não tem branch — a branch nasce ao aprovar o plano (só quando a atividade tem "ambiente"); aprove o plano primeiro.'
              )
            }
            const push = git(opts.projeto.pasta, ['push', '-u', 'origin', a.branch])
            return push.ok
              ? texto(`\`git push -u origin ${a.branch}\` — ${push.saida || 'ok'}`)
              : erro(`FALHOU — \`git push -u origin ${a.branch}\`: ${push.saida || '(sem saída)'}`)
          }
        )
      )
    }
    return extras
  }

  // G.29: o retorno de um handler dos agentes (`{ ok, texto }`) vira o resultado MCP — recusa reparadora ou texto, pelo mesmo `entregar`.
  const resposta = (r: { ok: boolean; texto: string }): ReturnType<typeof blocoTexto> => (r.ok ? texto(r.texto) : erro(r.texto))

  // G.29: o que `julgar_fase` pede de `arquiteta.ts` e o módulo do techlead não sabe fazer: a conferência de "só comentário" (a
  // garantia é da máquina, não da palavra da Arquiteta — mesma de `marcar_fase`) e o lembrete do preview. Criado por chamada,
  // porque o lembrete depende do `ja_existia` desta chamada.
  // PENDENCIAS-V3 1.2 (decisão AD, 28/10): a MESMA conta de `acrescentar_fase` ("uma rodada de correção por review"), para a pergunta
  // ao Jean não oferecer o que a regra recusa — na rodada 1 a Arquiteta ofereceu "corrigir agora", o dublê aceitou e o acréscimo
  // foi recusado: um cartão perdido.
  // Avaliação de 30/10 (C2): a fase de MEDIÇÃO (origem review, sem código) não é a rodada — ela só mede.
  const rodadaDeCorrecaoDoReviewJaRodou = (a: Atividade | null | undefined): boolean =>
    a?.agente
      ? !!a.conferenciaDaCorrecao || a.fases.some((f) => f.origem === 'review' && f.estado === 'ok' && !f.documentacao && !f.so_comentario && !f.medicao)
      : (a?.totalReviewsFinais ?? 0) >= limiteDeReviewsFinais(a)

  const ganchosDeJulgamento = (jaExistia: boolean | undefined): GanchosDoJulgamento => ({
    // 14/11 (ponto 5): os testes da área da próxima fase vão na resposta do julgamento (`testesDaAreaDaFase` é definida logo abaixo).
    testesDaArea: (fase) => testesDaAreaDaFase(fase),
    // 16/11 (rodada 9, itens 6 e 6b): onde procurar o caminho relativo de `arquivos_mudados` (repositório da fase, pasta da atividade, nome do repositório na frente).
    pastasParaArquivosMudados: (fase) => ({
      ...(fase.repositorio && fase.repositorio !== RAIZ_DO_PROJETO && repositorioPorNome(opts.projeto, fase.repositorio) ? { repositorioDaFase: { nome: fase.repositorio, pasta: repositorioPorNome(opts.projeto, fase.repositorio)!.pasta } } : {}),
      repositorios: (opts.projeto.repositorios ?? []).map((r) => ({ nome: r.nome, pasta: r.pasta })),
      pastaDaAtividade: atividades.obterAtiva()?.pasta,
      faseDoProjeto: fase.repositorio === RAIZ_DO_PROJETO
    }),
    antesDoOk: (numero) => {
      const ativa = atividades.obterAtiva()
      const faseAlvo = ativa?.fases.find((f) => f.numero === numero)
      if (ativa && faseAlvo?.so_comentario && faseAlvo.estado === 'em-curso') return conferirFaseSoComentarioAoFechar(opts, ativa, numero)
      return { ok: true, mensagem: '' }
    },
    depoisDoOk: (numero, arquivosDeComentario) => {
      let nota = ''
      if (arquivosDeComentario) {
        atividades.registrarArquivosDeComentario(numero, arquivosDeComentario)
        const baixados = atividades.resolverAchadosDeComentario()
        if (baixados) nota += `${baixados} achado(s) de comentário do review final ficaram RESOLVIDOS por esta fase (a plataforma confirmou que só comentário mudou nos arquivos deles) — o concluir_atividade não os cobra mais.`
      }
      if (!jaExistia) {
        const ativaAgora = atividades.obterAtiva()
        const faseFechada = ativaAgora?.fases.find((f) => f.numero === numero)
        if (ativaAgora && faseFechada) {
          nota += lembreteDoPreviewNaFase(opts, ativaAgora, faseFechada, 'fechando')
          // 15/11 (ambiente por atividade): a plataforma sobe ou reinicia o ambiente sozinha, em segundo plano — sem segurar a perna.
          dispararAmbienteNaFase(opts, ativaAgora, faseFechada)
        }
      }
      return nota
    }
  })

  /**
   * Item 14 do PENDENCIAS-V2 (REIN 27/10: as fases 1 (Api) e 2 (Web) eram independentes e rodaram em série, 10 min): a mecânica
   * de UMA fase na pasta do repositório dela — o pacote do dev (padrões, trechos, status, smoke), o system prompt com o prefixo
   * estável do repositório (item 10), o pacote gravado em `prompts/` (item 19), a linha de base da verificação (reaproveitada
   * do "depois" da fase anterior quando nada mudou, item 1), o executor, o teste da fase (item 4) e a verificação de depois.
   * `executar_fase` (em série) e `executar_fases` num projeto com vários repositórios (uma fase por repositório, todas ao
   * mesmo tempo) chamam ESTA função: dois corpos seriam o segundo lugar que desatualiza (§0.3.2). O pacote do techlead (diff,
   * snapshot) fica com quem chama, porque num conjunto ele é medido uma vez para todas.
   */
  /**
   * Regra do teste (decisão do Jean, 28/10, depois da rodada 0): a pasta, os comandos de teste declarados e o `mapaDeTestes` do
   * repositório de uma fase — o que `decidir_teste` e a recusa de `executar_fase` precisam saber do projeto. A lógica da decisão mora
   * em `ferramentas-techlead.ts`; aqui só o que depende de `opts.projeto` e do `ambientes.json` (a Arquiteta é dona do mapa: lido, não escrito).
   */
  const pastaDaFaseDe = (fase: Fase): string | null => {
    if (!ehMultiRepo(opts.projeto)) return opts.projeto.pasta
    const repo = repositorioPorNome(opts.projeto, fase.repositorio)
    if (repo) return repo.pasta
    return fase.repositorio === RAIZ_DO_PROJETO ? opts.projeto.pasta : null
  }
  const mapaDeTestesDe = (pasta: string): Record<string, string> | null => {
    try {
      const ambientes = lerAmbientes(pasta)
      const ativa = atividades.obterAtiva()
      const doAmbiente = ativa?.ambiente ? ambientes[ativa.ambiente]?.mapaDeTestes : undefined
      const mapa: Record<string, string> = doAmbiente ?? Object.assign({}, ...Object.values(ambientes).map((amb) => amb.mapaDeTestes ?? {}))
      return Object.keys(mapa).length ? mapa : null
    } catch {
      return null
    }
  }
  // 15/11 (foco 7.1): o que `aprovar_spec`, `definir_fases` e `aprovar_plano` usam do fecho, passado a `agentes/ferramentas-*.ts`.
  const camposDosGates: CamposDosGates = { contrato: campoContrato, conferencia: campoConferencia, fraseParaOJean: campoFraseParaOJean, renomearBranch: campoRenomearBranch }
  const ganchosDosGates: GanchosDosGates = {
    opts,
    atividades,
    texto,
    erro,
    papelDaPerna,
    ondeAPoOlhaAExperiencia,
    loginsDaFicha,
    primeiraVez,
    comSituacional,
    tetoComFolga,
    avisarTamanho,
    problemaFraseParaOJean,
    exigeContrato,
    declararContrato,
    objetivoParaOCartao,
    contratoParaOSpecJson,
    preparoDaConferencia,
    textoDaSpecNoGate,
    textoDaDevolucaoDoChat,
    fluxoComAgentes,
    lerClaudeMdDoRepositorio,
    recusaDosComandosDeAmbienteDoPlano,
    arquivosCitados,
    consultasAoAmbienteQueChegaram,
    fasesQueFiltramPorBancoSemMedida,
    projetoTemPreview,
    renomearBranchDaAtividade,
    validarNomeDeBranch,
    validarTetos,
    procurarConsumidoresPelaPlataforma,
    hostsDoPreviewVivo,
    completarContratoNoSpecJson,
    semASecaoDoContrato,
    arvoresSujasAntesDoPlano,
    avisoDePublicacaoNoOk: (fases, ler) => avisoDePublicacaoNoOk(fases, ler, coberturaDoAmbienteDe(opts)?.cobertos ?? []),
    criarBranchDaAtividade
  }
  const ganchosDaDecisaoDeTeste = {
    pastaDaFase: pastaDaFaseDe,
    extras: (pasta: string) => comandosDeTesteDaAtividade(opts, atividades, pasta),
    mapa: mapaDeTestesDe
  }
  /** Os testes existentes da área de uma fase (mapa + git grep), para a recusa reparadora de `executar_fase`/`executar_fases`. */
  const testesDaAreaDaFase = (fase: Fase): string[] => {
    const pasta = pastaDaFaseDe(fase)
    if (!pasta) return [`(a fase ${fase.numero} não diz em qual repositório trabalha: sem lista de testes)`]
    return testesExistentesDaArea(pasta, arquivosCitados(fase.instrucao), mapaDeTestesDe(pasta))
  }
  /** A fase do TECHLEAD que ainda não tem o teste decidido (ambiente, documentação e só-comentário dispensam; o modo antigo não decide). */
  const semTesteDecidido = (fase: Fase): boolean => papelDaPerna().papel === 'techlead' && faseExigeTesteDecidido(fase) && !fase.testeDecidido

  /**
   * 15/11 (1.2, avaliação das rodadas da REIN): a falha NOVA da verificação volta ao dev na MESMA sessão (resume), até
   * TETO_DE_VOLTAS_DA_VERIFICACAO vezes, antes de o pacote ir ao techlead e sem tentativa nova. Comum à fase em série e às paralelas (worktree).
   * Cada volta roda de novo só os comandos que falharam. Fora: o ensaio de API (`falhasQueVoltamAoDev`) e quem `podeVoltar` nega (medição,
   * só-comentário, teste que não iniciou, sem sessão). Devolve `impasse` quando o dev parou em dúvida na volta (quem chama devolve o pacote assim).
   */
  type RespostaDoDev = { resultado: string; custoUsd: number; sessionId: string | null; impasse?: ImpassePersistido }
  const voltasDaVerificacaoAoDev = async (p: {
    numero: number
    pastaDaFase: string
    /** 16/11 (item H): o repositório da fase, para o registro das medidas do projeto. */
    repositorio?: string
    pastaFases: string
    base: ResultadoDeVerificacao[]
    depois: ResultadoDeVerificacao[]
    comparada: ReturnType<typeof fecharVerificacao>
    r: RespostaDoDev
    podeVoltar: boolean
    chamarODev: (pedido: string, sessao: string, folga?: boolean) => Promise<RespostaDoDev>
    modelo: string
    motivo: string
    antesReaproveitado: boolean
    linhaDasAreas?: string
    arvore?: () => string | null
  }): Promise<{ r: RespostaDoDev; depois: ResultadoDeVerificacao[]; comparada: ReturnType<typeof fecharVerificacao>; voltas: number }> => {
    let { r, depois, comparada } = p
    let voltas = 0
    while (p.podeVoltar && voltas < TETO_DE_VOLTAS_DA_VERIFICACAO && r.sessionId) {
      const alvos = falhasQueVoltamAoDev(comparada.verificacao, COMANDO_DO_ENSAIO)
      if (!alvos.length) break
      voltas += 1
      opts.emitir({ event: 'verificacao-devolvida-ao-dev', numero: p.numero, volta: voltas, comandos: alvos.map((a) => a.comando) })
      atividades.registrarVerificacaoDevolvida(p.numero, voltas, alvos.map((a) => a.comando))
      // 15/11 (rodada 6, achado 7): 2+ comandos ou 2+ testes vermelhos para consertar: o impasse por vermelho ganha os tetos maiores.
      const nVermelhos = alvos.reduce((t, a) => t + Math.max(1, depois.find((d) => d.comando === a.comando)?.vermelhos?.length ?? 0), 0)
      const daVolta = await p.chamarODev(pedidoDaVoltaDaVerificacao(alvos, depois, voltas), r.sessionId, alvos.length > 1 || nVermelhos > 1)
      atividades.somarCusto(daVolta.custoUsd)
      atividades.gravarSessaoExecutor(daVolta.sessionId)
      atividades.gravarSessionIdDaFase(p.numero, daVolta.sessionId, p.modelo, p.motivo)
      r = {
        resultado: `${r.resultado}\n\n(Volta ${voltas} da verificação ao dev, na mesma sessão: ${alvos.map((a) => `\`${a.comando}\``).join(', ')}.)\n${daVolta.resultado}`,
        custoUsd: r.custoUsd + daVolta.custoUsd,
        sessionId: daVolta.sessionId ?? r.sessionId,
        ...(daVolta.impasse ? { impasse: daVolta.impasse } : {})
      }
      if (daVolta.impasse) {
        atividades.gravarImpasseDaFase(p.numero, daVolta.impasse)
        break
      }
      // Só o que falhou roda de novo (a verificação inteira, com build, custava minutos); o resto fica como estava.
      const refeitos = (await rodarVerificacoesDoProjeto(p.pastaDaFase, alvos.map((a) => a.comando))).map((m) => {
        const area = depois.find((d) => d.comando === m.comando)?.area
        return area ? { ...m, area } : m
      })
      depois = depois.map((d) => refeitos.find((x) => x.comando === d.comando) ?? d)
      comparada = fecharVerificacao(p.pastaFases, p.numero, p.base, depois, p.arvore ? p.arvore() : undefined, vermelhosAceitos(opts.home, opts.projeto.apelido, p.repositorio ?? ''))
      lembrarMedidasDaVerificacao(opts.home, opts.projeto.apelido, p.repositorio ?? '', refeitos, atividades.obterAtiva()?.slug)
      atividades.gravarVerificacaoDaFase(p.numero, comparada.verificacao)
      opts.emitir({ event: 'verificacao-da-fase', numero: p.numero, resultados: comparada.resultados, antesReaproveitado: p.antesReaproveitado, volta: voltas, ...(p.linhaDasAreas ? { areas: p.linhaDasAreas } : {}) })
    }
    return { r, depois, comparada, voltas }
  }

  type FaseRodada = {
    r: { resultado: string; custoUsd: number; sessionId: string | null; impasse?: ImpassePersistido }
    resolvido: ReturnType<typeof resolverModeloDaFase>
    pastaDaFase: string
    repoDaFase: RepositorioDoProjeto | null
    blocoTeste: string
    blocoVerificacao: string
    avisoBarrado: string
    /** Item G da rodada 0: o aviso quando o comando montado do teste decidido ainda cobre mais de um arquivo/classe. Vazio sem aviso. */
    avisoDoTeste: string
  }
  /** A fase que um `executar_fase` está rodando agora (06/11): a segunda chamada no mesmo turno é recusada. */
  let faseRodandoAgora: number | null = null
  const rodarFaseNaPasta = async (
    check: { fase: Fase; atividade: Atividade },
    instrucao: string | undefined,
    modelo: string | undefined,
    /** Item 14: os nomes dos OUTROS repositórios cujas fases rodam ao mesmo tempo que esta (o dev é avisado; sem retomada de sessão). */
    emParaleloCom: readonly string[] = [],
    /**
     * 08/11 (6.4 da REIN): a RESPOSTA do techlead à dúvida do dev. A mesma sessão do dev continua (resume), com o modelo dela e com tudo o
     * que ela já leu — sem tentativa nova, sem reler o pacote. A base da verificação é a de antes da primeira volta (o dev já mexeu na árvore).
     */
    retomada?: { sessionId: string; modelo: string; resposta: string; daReprovacao?: boolean }
  ): Promise<FaseRodada | { erro: string }> => {
    const { fase, atividade } = check
    const numero = fase.numero
    // docs/PLANO-MULTI-REPO.md, fase 2: num projeto com vários
    // repositórios, a fase roda DENTRO do dela — executor, teste e
    // comandos de teste aceitos. Projeto de uma pasta só: tudo como antes.
    const repoDaFase = ehMultiRepo(opts.projeto) ? repositorioPorNome(opts.projeto, fase.repositorio) : null
    // A pasta-raiz (documentação da raiz, prova ou consulta): o executor roda nela, sem branch.
    const naRaiz = ehMultiRepo(opts.projeto) && !repoDaFase && fase.repositorio === RAIZ_DO_PROJETO
    if (ehMultiRepo(opts.projeto) && !repoDaFase && !naRaiz) {
      return { erro: `a fase ${numero} não diz em qual repositório trabalha ("${fase.repositorio ?? ''}") — num projeto com vários, redefina ou acrescente a fase com "repositorio"` }
    }
    const pastaDaFase = repoDaFase?.pasta ?? opts.projeto.pasta
    // Fase 3: repositório que entrou depois do ok (por uma fase
    // acrescentada) ganha a branch da atividade agora, antes da fase.
    if (repoDaFase && !repoDaFase.somenteLeitura && !atividade.branches?.[repoDaFase.nome]) {
      const nova = criarBranchesPorRepositorio(opts, atividades, atividade, [repoDaFase])
      if (!nova.ok) return { erro: nova.mensagem }
    }
    // 09/11 (REIN, cache do preview): o dev rodou o preview ctrle numa fase de medição e não alcançou o banco — só o preview da QA e
    // as ferramentas de ambiente ligavam a VPN. Custou uma triagem e uma fase [ambiente] só para ligá-la. O projeto que declara
    // `"vpn": true` no preview.json liga a VPN antes da fase também; ela fica até o fim da atividade, como no preview. Falha não
    // segura a fase: o comando do dev diz se não alcançou.
    try {
      await garantirVpnDoPreview(opts, lerConfigPreview(opts.projeto.pasta))
    } catch {
      // preview.json inválido: o preview já reclama disso no gate
    }

    const instrucaoFinal = instrucao ?? fase.instrucao
    // PENDENCIAS-V3 1.33: a tentativa que terminou em IMPASSE não sobe o modelo — o dev não falhou por falta de capacidade, a instrução é
    // que não se cumpria (a fase 15 da quinta atividade da REIN: Opus não faria a fórmula sem estado existir). A que roda depois da
    // triagem conta como a mesma tentativa para a régua do modelo.
    const resolvido = retomada
      ? { modelo: retomada.modelo as ModeloDeFase, motivo: 'a mesma sessão do dev, retomada com a resposta à dúvida', aviso: '' }
      : resolverModeloDaFase(instrucaoFinal, tentativaParaOModelo(fase), modelo)
    const modeloEfetivo = resolvido.modelo

    // G.25 §8 alavanca 5 ("sessão reaproveitada"): retoma a sessão da
    // fase ANTERIOR (na ordem em que rodaram, não a numérica — ver
    // `faseImediatamenteAnterior`) só quando esta fase DECLAROU
    // depender dela E o modelo é o mesmo — sessão nova, do contrário.
    // Reusa o `sessionId` já gravado por fase (`Fase.sessionId`), e o
    // transporte é o mesmo `resume` por argv que `ponte-trabalho.mjs`
    // já aceita hoje (lido em `ponte/ponte-trabalho.mjs`, `sessaoArg`
    // → `query({ options: { resume: sessaoArg } })`) — não depende de
    // nenhum contrato novo da ponte.
    const anterior = faseImediatamenteAnterior(atividade, numero)
    // G.29 (27/10, primeira atividade real): sob o techlead cada fase é um dev com contexto FRESCO (A1 do feedback
    // da v2, §2 do G29). Com o plano em cadeia, a retomada acima fez cada dev herdar o anterior: o cache de escrita
    // foi de 42 mil (fase 1) a 457 mil tokens (fase 12) e o custo por fase de US$ 0,34 a 2,10; as duas fases que
    // nasceram frescas custaram US$ 0,28. A retomada fica só para a Arquiteta única (fluxo antigo), e nunca num conjunto
    // (duas fases ao mesmo tempo na mesma sessão seriam duas conversas no mesmo histórico).
    const podeRetomar =
      !emParaleloCom.length &&
      papelDaPerna().papel !== 'techlead' &&
      !!anterior?.sessionId &&
      anterior.modelo === modeloEfetivo &&
      (fase.depende ?? []).includes(anterior.numero)
    const sessaoAnterior = retomada ? retomada.sessionId : podeRetomar ? (anterior!.sessionId as string) : null

    // Fase `so_comentario` (2026-10-24): o diff de ANTES é guardado agora, antes de o executor tocar em qualquer
    // arquivo — é o ponto de comparação com que `marcar_fase` confere que só comentário mudou. Sem ele a fase não
    // roda: abrir sem poder conferir seria a Arquiteta dar a palavra no lugar da máquina.
    if (fase.so_comentario) {
      const base = guardarInicioDaFaseSoComentario(opts, atividade, numero)
      if (!base.ok) return { erro: base.mensagem }
    }
    if (retomada?.daReprovacao) {
      // 15/11 (1.5): o ajuste de um ponto só volta à sessão guardada do dev: a fase reabre SEM tentativa nova (a que o ajuste devolveu segue a mesma).
      atividades.reabrirNaMesmaSessao(numero)
      opts.emitir({ event: 'reprovacao-na-mesma-sessao', numero, volta: atividades.obterAtiva()?.fases.find((f) => f.numero === numero)?.voltasNaSessao ?? 1 })
    } else if (retomada) atividades.limparImpasseDaFase(numero)
    else atividades.marcarFaseEmCurso(numero, instrucaoFinal)

    const avisoSoComentario = fase.so_comentario
      ? '\n\nEsta fase é SÓ DE COMENTÁRIO: altere apenas linhas de comentário (`//`, `/* */`, `*`, `#`) — nenhum código, nenhuma linha em branco de lógica, nenhum import. A plataforma confere o diff ao fechar a fase; qualquer linha que não seja comentário faz a fase falhar. Se corrigir o comentário exigir mudar o código, pare e relate, sem mudar.'
      : ''
    const avisoDoConjunto = emParaleloCom.length
      ? `\n\nEsta fase roda AO MESMO TEMPO que fases de OUTROS repositórios do projeto (${emParaleloCom.join(', ')}); cada uma na pasta do seu repositório. Não mexa nos outros nesta fase.`
      : ''
    // Avaliação de 30/10 (C2): a fase de MEDIÇÃO — o dev só roda o comando e relata; `julgar_fase` recusa o ok com arquivo tocado.
    const avisoMedicao = fase.medicao
      ? '\n\nEsta fase é de MEDIÇÃO: rode SÓ o comando que o campo "teste" pede (a suíte inteira, uma contagem) e RELATE o resultado com números (quantos testes, quantos vermelhos, quais, quanto tempo). NÃO altere, crie nem apague arquivo nenhum do repositório — a plataforma confere o diff ao fechar e a fase não passa com mudança. Se o comando não roda nesta máquina, relate a saída exata e pare.'
      : ''
    // Item 10 do PENDENCIAS-V2 (REIN 27/10: o dev gastava o começo de cada fase relendo o CLAUDE.md e o README da .IA): o
    // `CLAUDE.md` e o mapa da `.IA` do repositório vão no system prompt, DEPOIS do contrato e ANTES do bloco da fase — o
    // mesmo texto em toda fase do mesmo repositório, que é o que deixa o cache do prefixo valer entre fases.
    const systemPrompt = `${opts.contratoExecutor}${blocoDoRepositorioParaODev(pastaDaFase)}\n\n---\n\nEste pedido é a **fase ${numero}** de uma atividade em andamento — valem as regras de fase acima. ${REGRA_CONTRATO_MUDADO}${avisoSoComentario}${avisoMedicao}${repoDaFase ? `\n\nVocê trabalha no repositório **${repoDaFase.nome}** (\`${repoDaFase.pasta}\`, que é a sua pasta de trabalho). O projeto tem outros repositórios ao lado; não mexa neles nesta fase.${repoDaFase.somenteLeitura ? ' Este repositório é SÓ LEITURA: a fase lê e relata, não escreve nada.' : ''}` : ''}${avisoDoConjunto}`
    // Decisão do Jean (2026-10-24): o comando de teste desta máquina (o do ambientes.json, já resolvido) vai no brief
    // como o que MANDA. Duas vezes o executor seguiu a receita de docker do CLAUDE.md do repositório, que falha na
    // VPS, e a fase voltou "falhou" sem rodar teste. Só a instrução enviada ao executor ganha a linha: a gravada na
    // fase (`marcarFaseEmCurso`) continua a que a Arquiteta escreveu. Sem comando no ambientes.json, nada a dizer.
    // Item 4: a pasta vai junto, para `"$PWD"` e o caminho absoluto do repositório casarem o declarado.
    const extrasDoAmbiente = comandosDeTesteDaAtividade(opts, atividades, pastaDaFase)
    // Regra do teste (decisão do Jean, 28/10): com o teste decidido pelo techlead, o comando da fase é o do ARQUIVO/CASO decidido —
    // montado sobre o corredor do repositório (e o embrulho de docker declarado) — e não mais o filtro largo do campo `teste` do
    // plano (rodada 0: `php artisan test --filter=Os`, 673 testes, 20 min, US$ 5,29 numa fase). O mesmo comando vai ao dev e roda
    // no harness ao fim; o `teste` do plano fica só como "o que provar". Sem decisão (modo antigo, fase que dispensa), tudo como era.
    const decidido = fase.testeDecidido
    const montagem = decidido ? comandoDoTesteDecidido(fase.teste, decidido, extrasDoAmbiente, pastaDaFase) : null
    const testeParaRodar = montagem?.montado ? `\`${montagem.montado}\`` : fase.teste
    // PENDENCIAS-V3 1.26 (BA): fase `sem-teste` não recebe "comando de teste desta máquina" — o dev não roda suíte nenhuma.
    const faseSemTeste = decidido?.situacao === 'sem-teste'
    const linhaDoComando = faseSemTeste ? '' : linhaDoComandoDaMaquina(extrasDoAmbiente, testeParaRodar, pastaDaFase)
    const pedidoComComando = linhaDoComando ? `${instrucaoFinal.trimEnd()}\n\n${linhaDoComando}` : instrucaoFinal
    // G.29 melhorias por agente, bloco 1 (docs/G29-MELHORIAS-POR-AGENTE.md §4 itens 1 e 2): o dev recebe os `padroes` da fase
    // ("confira antes de dizer pronto") e, se o projeto declara `comandosDeVerificacao`, a regra do item 9 (lint e format só
    // no que tocou; a verificação inteira é do harness, que a roda antes e depois dele, abaixo). Fase só-leitura e fase de
    // documentação não rodam a verificação do código. Sem padrões de fato e sem verificação, o pedido sai byte a byte como
    // antes. Vale nos dois caminhos (Arquiteta única e techlead).
    const areasLigadasDoPedido = !(repoDaFase?.somenteLeitura || fase.documentacao || faseSemTeste)
    const comandosDeVerificacao: readonly string[] = repoDaFase?.somenteLeitura || fase.documentacao ? [] : comandosDeTesteDaAtividade(opts, atividades, pastaDaFase, 'comandosDeVerificacao')
    // 15/11 (1.3): tipos, lint e format rápidos (até 30 s na última verificação, ou sem medida) são do dev também; suíte e build seguem do harness.
    const checagensDoDev = checagensEstaticasRapidas(comandosDeVerificacao)
    // 15/11 (rodada 6, achado 4): o teste medido em até 30 s também entra na lista do dev. 16/11 (rodada 8, item H): a medida vem desta atividade e, na falta, do
    // registro do projeto — na primeira fase de código de um repositório não há medida da atividade, e é nela que a volta acontecia. Os de área: só os que os arquivos
    // declarados da fase alcançam pelo mapa; sem arquivo declarado, os da última verificação do repositório.
    const prefixoDoRepo = repoDaFase ? `${repoDaFase.nome}/` : ''
    const declaradosDaFase = [...arquivosCitados(instrucaoFinal), ...(decidido ? [decidido.arquivo, ...(decidido.outros ?? []).map((o) => o.arquivo)] : [])].map((c) => (prefixoDoRepo && c.startsWith(prefixoDoRepo) ? c.slice(prefixoDoRepo.length) : c))
    const areasDoDev = comandosDeVerificacao.length
      ? testesRapidosDaFase({ home: opts.home, apelido: opts.projeto.apelido, repositorio: repoDaFase?.nome ?? '', pastaFases: join(atividade.pasta, 'fases'), comandosDeVerificacao, arquivosDeclarados: declaradosDaFase, mapa: areasLigadasDoPedido ? mapaDeTestesDe(pastaDaFase) : null, comandosDeTeste: extrasDoAmbiente, pastaDaFase })
      : []
    const blocoDePadroesDoDev = blocoDePadroesEVerificacaoParaODev(fase.padroes, comandosDeVerificacao, checagensDoDev, areasDoDev)
    const pedidoComPadroes = blocoDePadroesDoDev ? `${pedidoComComando.trimEnd()}${blocoDePadroesDoDev}` : pedidoComComando
    // PENDENCIAS-V3 1.33 (BH): o bloco "Impasse" — parar em 10 min com o fato e as alternativas, em vez de provar a impossibilidade por horas.
    const pedidoBase = repoDaFase?.somenteLeitura === true ? pedidoComPadroes : `${pedidoComPadroes.trimEnd()}\n\n${BLOCO_DE_IMPASSE_DO_DEV}`
    // G.29 (PLANO-G29 §4.3, o pacote do dev): quando quem conduz é o techlead, o dev recebe do harness, além da instrução, o
    // status da atividade em JSON (o que já passou, o que esta fase atende, o que NÃO tocar) e o smoke que o harness rodou
    // antes — o dev entra com contexto fresco, sem o histórico, e ainda assim sabe onde está no plano. A Arquiteta que conduz
    // tudo (modo antigo, /exec-*) segue com o pedido de sempre, byte a byte.
    const doTechlead = papelDaPerna().papel === 'techlead'
    let pedidoDoExecutor = pedidoBase
    if (doTechlead) {
      // G29 melhorias por agente, item 22: os trechos que a instrução cita (`arquivo:linha`) já lidos pelo harness — o dev não relê o
      // arquivo inteiro; item 11 do PENDENCIAS-V2: o arquivo pequeno citado como molde vai inteiro.
      const trechosCitados = blocoDosTrechosCitados(instrucaoFinal, [pastaDaFase, opts.projeto.pasta], arquivosCitados)
      if (trechosCitados) pedidoDoExecutor = `${pedidoDoExecutor.trimEnd()}${trechosCitados}`
      const status = statusParaODev(atividade, numero, arquivosCitados)
      let smoke: { comando: string; codigo: number; saida: string } | null = null
      const comandoFumaca = comandoDeFumaca(pastaIA(opts.projeto.pasta), atividade.ambiente)
      if (comandoFumaca) {
        const f = await executarBruto(pastaDaFase, comandoFumaca, OBSERVAR_TESTE_TIMEOUT_MS)
        smoke = { comando: comandoFumaca, codigo: f.codigo, saida: f.saida }
        opts.emitir({ event: 'smoke-da-fase', numero, comando: comandoFumaca, codigo: f.codigo })
      }
      if (status) pedidoDoExecutor = `${pedidoDoExecutor.trimEnd()}${blocoDoPacoteDoDev(status, smoke)}`
      // Regra do teste (28/10): o bloco "O teste desta fase (decidido pelo techlead)" — escreva SÓ este caso, rode SÓ este arquivo —
      // e (item J) o caminho absoluto de `provas/` da atividade, onde prova e script descartável moram.
      if (decidido) pedidoDoExecutor = `${pedidoDoExecutor.trimEnd()}${blocoDoTesteDecididoParaODev(decidido, montagem?.montado ?? null, join(atividade.pasta, 'provas'))}`
      // 15/11 (avaliação de 14/11, 3.1): o que o Jean e o plano já decidiram vai ao dev — o cj-4 do ok do plano não chegava e ele parou na dúvida que ele respondia.
      const jaDecidido = blocoJaDecididoParaODev(atividade, fase, instrucaoFinal)
      if (jaDecidido) pedidoDoExecutor = `${pedidoDoExecutor.trimEnd()}${jaDecidido}`
      // 15/11 (rodada 4 da REIN, item 2): o que a prova de ambiente anterior já mostrou (o envelope do PUT) vai ao dev da fase de código.
      const daProva = blocoDaEvidenciaDaProvaParaODev(atividade, fase)
      if (daProva) pedidoDoExecutor = `${pedidoDoExecutor.trimEnd()}${daProva}`
    }
    // 14/11 (ponto 5): a retentativa leva o que a tentativa anterior errou (veredito e verificação); a instrução sozinha repetia o pedido.
    const daTentativaAnterior = blocoDaTentativaAnterior(join(atividade.pasta, 'fases'), fase)
    if (daTentativaAnterior) pedidoDoExecutor = `${pedidoDoExecutor.trimEnd()}${daTentativaAnterior}`
    // 08/11: na retomada o dev já tem o pacote no histórico; o pedido é só a resposta do techlead.
    if (retomada) pedidoDoExecutor = textoDaRespostaAoDev(retomada.resposta, retomada.daReprovacao === true, faseSemTeste ? undefined : (montagem?.montado ?? fase.teste))
    // Item 19 do PENDENCIAS-V2 (a parte do dev): o pacote inteiro, gravado antes de o dev começar — se a sessão morrer, o rastro fica.
    gravarPromptDoDev(atividade.pasta, fase, { modelo: modeloEfetivo, pasta: pastaDaFase, systemPrompt, pedido: pedidoDoExecutor }, retomada ? 'resposta' : undefined)

    // G.29 melhorias por agente, bloco 1: a LINHA DE BASE da verificação do projeto, medida ANTES de o dev tocar em qualquer
    // arquivo — é contra ela que o "depois" diz se uma falha é desta fase ou já existia. Sem `comandosDeVerificacao`, nada roda.
    // Item 1 do PENDENCIAS-V2 (REIN 27/10: ~12 min de verificação do Web, seis comandos com build antes e depois de cada fase):
    // quando a árvore de trabalho do repositório é a MESMA de quando o "depois" de uma fase anterior ok foi medido, aquele
    // "depois" É o "antes" desta — só a primeira fase de cada repositório mede a linha de base rodando os comandos.
    const pastaDosArquivosDaFase = join(atividade.pasta, 'fases')
    let baseDaVerificacao: ResultadoDeVerificacao[] | null = null
    let antesReaproveitadoDe: number | null = null
    const baseGuardada = retomada && comandosDeVerificacao.length ? lerBaseDaVerificacao(pastaDosArquivosDaFase, numero) : null
    if (baseGuardada) baseDaVerificacao = baseGuardada
    else if (comandosDeVerificacao.length) {
      const arvoreAntes = hashDaArvoreDeTrabalho(pastaDaFase)
      const fasesOkDoRepositorio = (atividades.obterAtiva()?.fases ?? atividade.fases)
        .filter((f) => f.estado === 'ok' && f.numero !== numero && (f.repositorio ?? '') === (fase.repositorio ?? ''))
        .reverse()
      let reaproveitada: ResultadoDeVerificacao[] | null = null
      for (const f of fasesOkDoRepositorio) {
        reaproveitada = verificacaoReaproveitavel(pastaDosArquivosDaFase, f.numero, comandosDeVerificacao, arvoreAntes)
        if (reaproveitada) {
          antesReaproveitadoDe = f.numero
          break
        }
      }
      baseDaVerificacao = reaproveitada && antesReaproveitadoDe
        ? gravarBaseDaVerificacao(pastaDosArquivosDaFase, numero, fase.tentativa, reaproveitada, antesReaproveitadoDe)
        : gravarBaseDaVerificacao(pastaDosArquivosDaFase, numero, fase.tentativa, await rodarVerificacoesDoProjeto(pastaDaFase, comandosDeVerificacao))
    }
    // 15/11 (C1; avaliação de 14/11, 4.2): a verificação da fase também roda as ÁREAS do mapa de testes que casam com o que a fase tocou
    // (a mesma regra do review: `areasDoMapaParaArquivos`). A foto da árvore de antes diz o que é desta fase; a linha de base das áreas
    // é medida agora para as áreas previstas pelos arquivos que o plano e o teste decidido citam (a tentativa seguinte e a retomada
    // herdam a da primeira: com o defeito do dev já dentro, medir de novo faria "já falhava" de uma falha que a fase criou).
    const areasLigadas = !(repoDaFase?.somenteLeitura || fase.documentacao || faseSemTeste)
    const mapaDaFase = areasLigadas ? mapaDeTestesDe(pastaDaFase) : null
    let fotoAntes: FotoDaArvore | null = null
    if (mapaDaFase) {
      fotoAntes = lerFotoDaFase(pastaDosArquivosDaFase, numero)
      if (!fotoAntes) {
        fotoAntes = fotoDaArvoreDeTrabalho(pastaDaFase)
        if (fotoAntes) gravarFotoDaFase(pastaDosArquivosDaFase, numero, fotoAntes)
      }
      const baseDeAreasAnterior = (baseDaVerificacao ?? lerBaseDaVerificacao(pastaDosArquivosDaFase, numero) ?? []).filter((r) => r.area)
      if (baseDeAreasAnterior.length) baseDaVerificacao = [...(baseDaVerificacao ?? []).filter((r) => !r.area), ...baseDeAreasAnterior]
      else if (!retomada && fase.tentativa <= 1) {
        const prefixo = repoDaFase ? `${repoDaFase.nome}/` : ''
        const previstos = [...arquivosCitados(instrucaoFinal), ...(decidido ? [decidido.arquivo, ...(decidido.outros ?? []).map((o) => o.arquivo)] : [])].map((c) => (prefixo && c.startsWith(prefixo) ? c.slice(prefixo.length) : c))
        const previstas = areasDaFaseParaRodar(mapaDaFase, previstos, extrasDoAmbiente, pastaDaFase).areas
        if (previstas.length) {
          const medidas = await rodarAreasDoMapa(pastaDaFase, previstas, { home: opts.home, apelido: opts.projeto.apelido, repositorio: repoDaFase?.nome ?? '', atividade: atividade.slug })
          baseDaVerificacao = gravarBaseDaVerificacao(pastaDosArquivosDaFase, numero, fase.tentativa, [...(baseDaVerificacao ?? []), ...medidas])
        }
      }
    }
    try {
      // 15/11 (1.2): a chamada do dev vira função — a volta da verificação retoma a MESMA sessão com outro pedido, e o resto (cwd, envelope,
      // provas) tem de ser idêntico ao da primeira.
      const chamarODev = (pedido: string, sessao: string | null, folga = false) => rodarExecutor(
        opts,
        pedido,
        systemPrompt,
        modeloEfetivo,
        sessao,
        // Fase 6 do plano multi-repo: fase num repositório só leitura só lê.
        repoDaFase?.somenteLeitura === true,
        // ETIQUETAR TAMBÉM A FASE SERIAL (2026-09-04). Só o paralelo
        // marcava `fase` nos eventos, porque lá a etiqueta é o que separa
        // duas fases simultâneas. Mas quem lê o JSONL depois precisa
        // parear início e fim de fase para saber quanto cada uma durou, e
        // com metade dos caminhos etiquetados seriam dois parsers.
        {
          fase: numero,
          ...(repoDaFase ? { cwd: repoDaFase.pasta } : {}),
          ...(fase.documentacao ? { liberarIA: true, basesDasAdrs: basesDasAdrs(opts, atividade) } : {}),
          // 2026-10-25: a ponte guarda a saída do teste/verificação declarado em `provas/` e limpa os contêineres dele ao fim.
          provas: provasDaSessao({
            pastaDaAtividade: atividade.pasta,
            papel: 'executor',
            rotulo: rotuloDaFase(numero),
            comandos: comandosDoRevisor(extrasDoAmbiente, comandosDeTesteDaAtividade(opts, atividades, pastaDaFase, 'comandosDeVerificacao'))
          }),
          // Item J (28/10): o envelope do dev recusa escrita em qualquer outra pasta de `~/atividades` que não a desta atividade.
          pastaDaAtividade: atividade.pasta,
          valoresDoTeste: valoresParaConferir(fase),
          ...(folga ? { folgaDoVermelho: true } : {}),
          ...(fase.medicao ? { faseDeMedicao: true } : {})
        },
        repoDaFase ? baseDoRepositorio(atividade, repoDaFase) : branchBaseDaAtividade(opts, atividade)
      )
      let r = await chamarODev(pedidoDoExecutor, sessaoAnterior)
      atividades.somarCusto(r.custoUsd)
      atividades.gravarSessaoExecutor(r.sessionId)
      atividades.gravarSessionIdDaFase(numero, r.sessionId, modeloEfetivo, resolvido.motivo)
      // PENDENCIAS-V3 1.33 (BH): o dev bateu no teto ou declarou o impasse. A fase fica marcada (`julgar_fase passou:false` não repete sozinha)
      // e nenhum teste roda — não há o que provar de uma tentativa que parou de propósito; o pacote (diff do que sobrou) segue ao techlead.
      if (r.impasse) {
        atividades.gravarImpasseDaFase(numero, r.impasse)
        return { r, resolvido, pastaDaFase, repoDaFase, blocoTeste: '\n\n(Nenhum teste rodou: a tentativa terminou em impasse.)', blocoVerificacao: '', avisoBarrado: '', avisoDoTeste: '' }
      }

      // G.25 §8 alavanca 6 ("julgar fase em um passo"): roda o teste
      // da fase AQUI, e anexa a saída ao relato — a mesma trava de
      // `marcar_fase` que exige observação (`registrarObservacao`)
      // conta esta execução, então uma fase cujo teste rodou aqui não
      // fica travada esperando um `observar_projeto` redundante.
      // Item 4: o que roda é o que `comandoDeTesteParaRodar` resolveu (o embrulho declarado mais o sufixo da fase).
      // Regra do teste (28/10): roda o comando do teste DECIDIDO (arquivo/caso), não o filtro largo do plano.
      // BA (1.26): numa fase `sem-teste` o corredor NÃO roda — só a leitura que o techlead declarou, se declarou (na prova da P2b o
      // harness montou `php artisan test provas/api/assinatura.txt --filter=…`, exit 2, quatro vezes, e o techlead julgou por cima).
      const comandoDeTeste = faseSemTeste ? (montagem?.comando ?? null) : extrairComandoDeTeste(testeParaRodar, extrasDoAmbiente, pastaDaFase)
      // 15/11 (1.2): o teste da fase vira função — depois de uma volta da verificação ao dev o código mudou e ele roda de novo (uma vez).
      let testeNaoIniciou = false
      const rodarOTesteDaFase = async (): Promise<string> => {
      let blocoTeste: string
      if (comandoDeTeste) {
        const inicioTeste = Date.now()
        // BK (1.36, 30/10): a leitura da fase `sem-teste` rodava na pasta do repositório e `ls provas/dist-pub30a/` saiu 2 — as provas
        // ficam na pasta da ATIVIDADE. Leitura que cita `provas/` roda lá; o bloco diz em que pasta rodou.
        const pastaDaLeitura = faseSemTeste && /(?:^|\s|['"])provas\//.test(comandoDeTeste) && atividade.pasta ? atividade.pasta : pastaDaFase
        // Avaliação de 30/10 (C3): portátil como a verificação do projeto — no Windows (os testes secos do Jean) o `/bin/sh` não existe e o
        // teste "saía 1 em 3 ms" sem rodar, que é justamente o que `semTeste` passa a marcar; na VPS (Linux) nada muda.
        const { saida, codigo } = await executarBruto(pastaDaLeitura, comandoDeTeste, OBSERVAR_TESTE_TIMEOUT_MS, true)
        const msTeste = Date.now() - inicioTeste
        // Avaliação de 30/10 (C5): as últimas linhas, com teto de caracteres — uma suíte grande despejava 30 linhas longas no contexto do techlead.
        const trintaLinhas = saida.split('\n').slice(-30).join('\n')
        const ultimasLinhas = trintaLinhas.length > TETOS_DOS_AGENTES.saidaDoTesteNoPacote ? `…${trintaLinhas.slice(-TETOS_DOS_AGENTES.saidaDoTesteNoPacote)}` : trintaLinhas
        // Avaliação de 30/10 (C3): o teste que NÃO INICIOU — exit 255 (PHP sem subir) ou 127 (comando inexistente), ou falha em menos de
        // 1 s — fica gravado como `semTeste`; `julgar_fase` recusa "passou" sem outra evidência. Na P2b foram 7 fases assim, todas "ok".
        const semTeste = !faseSemTeste && (codigo === 255 || codigo === 127 || (codigo !== 0 && msTeste < 1000))
        testeNaoIniciou = semTeste
        atividades.gravarTesteDaFase(numero, { comando: comandoDeTeste, codigo, ms: msTeste, saida: ultimasLinhas.slice(-600) }, semTeste)
        atividades.registrarObservacao()
        opts.emitir({ event: 'teste-da-fase', numero, comando: comandoDeTeste, codigo, ms: msTeste, ...(faseSemTeste ? { leitura: true } : {}), ...(semTeste ? { semTeste: true } : {}) })
        blocoTeste = faseSemTeste
          ? `\n\n**Conferência da fase (fase sem teste; leitura, não corredor; rodou em \`${pastaDaLeitura}\`):** \`${comandoDeTeste}\` saiu ${codigo} — últimas linhas:\n\n\`\`\`\n${ultimasLinhas}\n\`\`\``
          : `\n\n**Teste da fase:** \`${comandoDeTeste}\` saiu ${codigo} em ${msTeste} ms — últimas linhas:\n\n\`\`\`\n${ultimasLinhas}\n\`\`\`` +
            (semTeste
              ? `\n\n⚠ O TESTE NÃO RODOU: saiu ${codigo} em ${msTeste} ms — exit 255/127, ou falha em menos de 1 s, é teste que não iniciou (corredor errado para esta máquina, PHP/docker ausente, dependência não instalada), não teste que falhou. julgar_fase "passou": true é recusado sem \`teste_nao_rodou_porque\` (o motivo e a outra evidência); se é o ambiente, pedir_triagem.`
              : codigo === 0 ? '' : '\n\n(saiu diferente de 0 — não é "passou" por si só, mas é forte evidência de "falhou")')
      } else {
        opts.emitir({ event: 'teste-da-fase', numero, comando: null, ...(faseSemTeste ? { leitura: true } : {}) })
        blocoTeste = faseSemTeste
          ? '\n\n(Fase SEM teste automatizado (sem-teste): nenhum corredor rodou. Julgue pelo que o campo "teste" da fase pede e pelo relato em provas/.)'
          : '\n\n(Sem comando de teste reconhecido entre crases no campo "teste" desta fase — rode observar_projeto você mesma antes de marcar_fase.)'
      }
      return blocoTeste
      }
      let blocoTeste = await rodarOTesteDaFase()

      // G.29 melhorias por agente, bloco 1: a verificação DEPOIS do dev, comparada com a base. O bloco volta ao techlead (ou à
      // Arquiteta que conduz tudo) e a fase guarda `verificacao`: `julgar_fase` recusa `passou: true` com falha NOVA.
      // Item 1: a assinatura da árvore vai junto no `.depois.json` — é o que a fase seguinte compara para reaproveitar.
      let blocoVerificacao = ''
      // 15/11 (C1): as áreas do mapa que casam com os arquivos que ESTA fase tocou (foto de depois × foto de antes), depois dos comandos do projeto.
      let areasDaFase: ResultadoDeVerificacao[] = []
      let linhaDasAreas = ''
      // 15/11 (ambiente por atividade, etapa 2): o ensaio de API começa AGORA (o dev acabou; o reinício do ambiente anda junto com as áreas e
      // os comandos abaixo) e é esperado depois deles. Vermelho dele é falha nova, como a dos comandos.
      // 15/11 (rodada 6, achado 9): "a fase mexeu em código?" sai do que a árvore mudou DESDE O INÍCIO DA FASE (foto de antes, gravada na primeira
      // volta, × a de agora), e não só da lista `arquivosTocados` gravada: ela só é gravada depois do pacote, e uma volta anterior em DÚVIDA, sem
      // editar nada, a deixou `[]`; a volta que alterou 12 arquivos de código da Api ouviu "só mexeu em teste". Sem foto, vale a lista gravada.
      const fotoDepois = mapaDaFase && fotoAntes ? fotoDaArvoreDeTrabalho(pastaDaFase) : null
      const faseDoEnsaio = faseComOsArquivosDaFaseInteira(atividades.obterAtiva()?.fases.find((f) => f.numero === numero) ?? fase, fotoAntes && fotoDepois ? arquivosMudadosEntreFotos(fotoAntes, fotoDepois) : null)
      const temRotasDeEnsaio = rotasDoEnsaioDaFase(faseDoEnsaio.comoProvar).length > 0
      const ensaioEmCurso = ensaioDaFaseDaVerificacao(opts, atividade, faseDoEnsaio)
      if (mapaDaFase) {
        if (!fotoAntes || !fotoDepois) linhaDasAreas = '(áreas do mapa de testes: sem a foto da árvore de antes ou de depois do dev, não deu para saber o que a fase tocou; nada a rodar.)'
        else {
          const plano = areasDaFaseParaRodar(mapaDaFase, arquivosMudadosEntreFotos(fotoAntes, fotoDepois), extrasDoAmbiente, pastaDaFase)
          linhaDasAreas = plano.linha
          if (plano.areas.length) areasDaFase = await rodarAreasDoMapa(pastaDaFase, plano.areas, { home: opts.home, apelido: opts.projeto.apelido, repositorio: repoDaFase?.nome ?? '', atividade: atividade.slug })
        }
      } else if (areasLigadas) linhaDasAreas = '(áreas do mapa de testes: o repositório não tem mapa de testes; nada a rodar.)'
      const comandosEmCurso: Promise<ResultadoDeVerificacao[]> = (baseDaVerificacao || areasDaFase.length) && comandosDeVerificacao.length ? rodarVerificacoesDoProjeto(pastaDaFase, comandosDeVerificacao) : Promise.resolve([])
      const [dosComandos, ensaio] = await Promise.all([comandosEmCurso, ensaioEmCurso])
      const linhaDoEnsaio = ensaio.resultado || temRotasDeEnsaio ? ensaio.linha : ''
      if (linhaDoEnsaio) opts.emitir({ event: 'ensaio-da-fase', numero, verde: ensaio.verde, ...(ensaio.adiado ? { adiado: true } : {}), rotas: ensaio.rotas, linha: ensaio.linha.slice(0, 300) })
      if (baseDaVerificacao || areasDaFase.length || ensaio.resultado) {
        let depois = [...dosComandos, ...areasDaFase, ...(ensaio.resultado ? [ensaio.resultado] : [])]
        let comparada = fecharVerificacao(pastaDosArquivosDaFase, numero, baseDaVerificacao ?? [], depois, hashDaArvoreDeTrabalho(pastaDaFase), vermelhosAceitos(opts.home, opts.projeto.apelido, repoDaFase?.nome ?? ''))
        lembrarMedidasDaVerificacao(opts.home, opts.projeto.apelido, repoDaFase?.nome ?? '', depois, atividade.slug)
        atividades.gravarVerificacaoDaFase(numero, comparada.verificacao)
        opts.emitir({ event: 'verificacao-da-fase', numero, resultados: comparada.resultados, antesReaproveitado: antesReaproveitadoDe !== null, ...(linhaDasAreas ? { areas: linhaDasAreas } : {}) })
        // 15/11 (avaliação das rodadas da REIN, 1.2): a falha NOVA de comando do projeto (tipos, lint, format, excecoes:contar) ou de área volta ao
        // dev na MESMA sessão (resume, como a resposta à dúvida), antes de o pacote ir ao techlead e sem tentativa nova — na R4 o vue-tsc falhou
        // 3 vezes e cada uma abriu uma tentativa fria (batendo o teto); na R5, 1 vez (~5 min). A verificação fica aqui, num lugar só: o harness
        // devolve o bloco da falha, o dev corrige, e os comandos que falharam rodam de novo. No máximo TETO_DE_VOLTAS_DA_VERIFICACAO por tentativa.
        // Não vale: ensaio de API (não é do dev), dev parado em dúvida/impasse (já saiu acima), teste da fase que não iniciou, fase de medição ou
        // só-comentário (o dev não pode mexer) e falha que já existia (`nova_falha` só traz as novas).
        const podeVoltarAoDev = !fase.medicao && !fase.so_comentario && !testeNaoIniciou && !!r.sessionId
        const volta = await voltasDaVerificacaoAoDev({
          numero, pastaDaFase, repositorio: repoDaFase?.nome ?? '', pastaFases: pastaDosArquivosDaFase, base: baseDaVerificacao ?? [], depois, comparada, r, podeVoltar: podeVoltarAoDev, chamarODev,
          modelo: modeloEfetivo, motivo: resolvido.motivo, antesReaproveitado: antesReaproveitadoDe !== null, linhaDasAreas, arvore: () => hashDaArvoreDeTrabalho(pastaDaFase)
        })
        r = volta.r
        depois = volta.depois
        comparada = volta.comparada
        const voltasDaVerificacao = volta.voltas
        if (r.impasse) {
          return { r, resolvido, pastaDaFase, repoDaFase, blocoTeste: '\n\n(Nenhum teste rodou: a volta da verificação ao dev terminou em impasse.)', blocoVerificacao: comparada.bloco, avisoBarrado: '', avisoDoTeste: '' }
        }
        // O código mudou depois do teste da fase: ele roda de novo, uma vez, e o bloco novo substitui o velho.
        if (voltasDaVerificacao) blocoTeste = await rodarOTesteDaFase()
        blocoVerificacao =
          comparada.bloco +
          (antesReaproveitadoDe !== null ? `\n(o "antes" desta fase é o "depois" da fase ${antesReaproveitadoDe}, reaproveitado: nada mudou no repositório desde então.)` : '') +
          (linhaDasAreas ? `\n${linhaDasAreas}` : '')
      } else if (linhaDasAreas && mapaDaFase) blocoVerificacao = `\n\n${linhaDasAreas}`
      // 15/11 (etapa 2): a linha do ensaio de API (verde, vermelho ou "sem ensaio: motivo") fecha o bloco, no pacote do techlead e no diário.
      if (linhaDoEnsaio) blocoVerificacao += `${blocoVerificacao ? '\n' : '\n\n'}${linhaDoEnsaio}`

      // G.25 §12 item 2 — o aviso vai NO TOPO, antes do relato: é o que
      // muda o julgamento (evidência a favor de "falhou", não "o
      // executor disse que não deu"), e no fim da mensagem ele se perde
      // entre a saída do teste.
      const avisoBarrado = relatoBarradoPeloHarness(r.resultado)
        ? '⚠ o executor foi barrado pelo harness antes de terminar (ferramenta negada) — julgue como falhou e reexecute; se repetir na tentativa 2, perguntar_ao_jean.\n\n'
        : ''
      // 06/11 (segunda atividade teste): o techlead aprovou a fase 1 sem as viradas de data que o teste do plano listava. Os valores
      // citados que o diff não tem vão no pacote; é conferência de texto, então avisa e não recusa.
      // 06/11 (quarta atividade teste): os casos que a instrução do PLANO lista também entram (o `teste` vinha só "npm test passa"),
      // e o pacote os mostra um a um — a reexecução com complemento não os apaga, porque vêm de `instrucaoDoPlano`.
      const faseAgora = atividades.obterAtiva()?.fases.find((f) => f.numero === numero) ?? fase
      const instrucaoDoPlano = faseAgora.instrucaoDoPlano ?? faseAgora.instrucao ?? ''
      const ausentes = valoresAusentesDoDiff(valoresParaConferir({ ...faseAgora, teste: fase.teste, instrucaoDoPlano }), gitDiffHead(pastaDaFase).saida)
      const avisoDosValores = avisoDeValoresAusentes(ausentes)
      if (avisoDosValores) {
        opts.emitir({ event: 'valores-do-teste-ausentes', numero, valores: ausentes })
        blocoTeste += `\n\n⚠ ${avisoDosValores} Confira no diff antes de julgar "passou": caso do plano que falta é volta, não pendência.`
      }
      const blocoDosCasos = blocoDosCasosDaInstrucao(casosDaInstrucao(instrucaoDoPlano))
      if (blocoDosCasos) blocoTeste += `\n\n${blocoDosCasos}`
      return { r, resolvido, pastaDaFase, repoDaFase, blocoTeste, blocoVerificacao, avisoBarrado, avisoDoTeste: montagem?.aviso ?? '' }
    } catch (err) {
      return { erro: `Não consegui rodar a fase ${numero}: ${String(err)}` }
    }
  }

  /**
   * O corpo de `publicar_no_ambiente`: a guarda antes do Jean, o cartão "Executar o plano", a execução, o índice e a prova. Função à
   * parte (01/11, REIN) porque o `concluir_atividade` também a chama: depois do merge num repositório de outra equipe, o ambiente de
   * teste volta para a base pelo MESMO cartão — antes era só um texto "falta publicar", e a atividade já arquivada não o cumpria.
   */
  const publicarNoAmbienteComOk = async ({
    ambiente,
    porque,
    passos,
    conferir,
    aposOMerge
  }: {
    ambiente: string
    porque: string
    passos?: PassoDoPlano[]
    conferir?: ConferenciaDoPlano[]
    /** 15/11 (etapa 3b): só o `concluir_atividade` passa, para a publicação da homologação feita DEPOIS do merge — o ok do merge é a autorização. */
    aposOMerge?: boolean
  }) => {
    const lista = (passos ?? []) as PassoDoPlano[]
    const conferencias = (conferir ?? []) as ConferenciaDoPlano[]
    opts.emitir({
      event: 'ferramenta-inicio',
      ator: atorDaSessao(),
      detalhe: true,
      nome: 'publicar_no_ambiente',
      input: { ambiente, passos: lista.map((p) => (p.tipo === 'enviar' ? { enviar: p.origem, para: p.destino } : p.tipo === 'build' ? { build: p.repositorio, comando: p.comando } : { comando: p.comando })), conferir: conferencias.map((c) => c.comando ?? c.url) }
    })
    const recusa = (mensagem: string) => {
      opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem.slice(0, 4000), erro: true })
      return erro(mensagem)
    }
    const problemaPorque = validarTetos({ porque }, { porque: [10, 600, undefined, 'diga em duas ou três frases o que o plano publica e por quê.'] })
    if (problemaPorque) return recusa(problemaPorque)
    {
      const ativa = atividades.obterAtiva()
      const antesDoReview = ativa ? recusaDePublicacaoAntesDoReview(ativa, lista) : null
      if (antesDoReview) return recusa(`recusado antes de perguntar ao Jean — nada foi enviado: ${antesDoReview}`)
    }
    let mod: ModuloDoPlano
    try {
      mod = await import(CAMINHO_AMBIENTE_MJS)
      if (typeof mod.avaliarPlano !== 'function' || typeof mod.executarPlano !== 'function') throw new Error('a ponte de ambientes (ambiente.mjs) é anterior à publicação com um ok — reenvie a ponte para a VPS')
    } catch (err) {
      return recusa(`não consegui chamar a ponte de ambientes (ambiente.mjs): ${String(err)}`)
    }
    // A guarda ANTES do Jean: o formato, e depois cada passo e cada conferência pela guarda de sempre. Todos os problemas
    // de uma vez, para o plano ser corrigido numa volta só — e o Jean nunca recebe para aprovar o que seria recusado.
    const formato = problemasDoFormatoDoPlano(lista, conferencias)
    if (formato.length) return recusa(`recusado antes de perguntar ao Jean — o plano está mal formado:\n${formato.map((p) => `- ${p}`).join('\n')}`)
    const avaliado = mod.avaliarPlano(opts.projeto.pasta, ambiente, lista, conferenciasParaAPonte(conferencias), origensExtrasDoEnvio(atividades), { repositorios: repositoriosParaOPlano(opts.projeto) })
    if (!avaliado.ok) {
      return recusa(`recusado antes de perguntar ao Jean — nada foi enviado nem rodado, e o Jean não viu este plano:\n${complementoDeAmbienteInexistente(opts, avaliado.problemas.map((p) => `- ${p}`).join('\n'))}\n\nCorrija o que a guarda apontou e chame de novo. O que precisa de sudo, ou fora da pasta do ambiente, vai como comando exato para o Jean rodar.`)
    }
    // BF (1.31): a receita da ficha vale para cada passo — git no servidor e `rm` de backup desta atividade recusam o plano inteiro.
    const contraAReceita = lista.map((p, i) => (p.tipo === 'comando' && p.comando ? { n: i + 1, motivo: recusaDaReceita(ambiente, p.comando) } : null)).filter((x): x is { n: number; motivo: string } => !!x?.motivo)
    if (contraAReceita.length) {
      return recusa(`recusado antes de perguntar ao Jean — nada foi enviado nem rodado, e o Jean não viu este plano:\n${contraAReceita.map((x) => `- passo ${x.n}: ${x.motivo}`).join('\n')}`)
    }
    // FLUXO-V3 F2 (30/10): a receita exige build de um repositório que a atividade tocou e o plano envia sem o passo `build`
    // dele — recusa reparadora, com o passo a acrescentar. Fase de código ok que JÁ é de build (o plano antigo) vale.
    {
      const ativa = atividades.obterAtiva()
      const receitaDaFicha = publicacaoDaFicha(ambiente)
      if (ativa && receitaDaFicha?.build) {
        const { tocados, fases } = fasesDeCodigoOk(opts.projeto, ativa)
        const falta = buildQueFaltaNoPlano(lista, receitaDaFicha, tocados, fases)
        if (falta) return recusa(recusaDeBuildQueFaltaNoPlano(falta, ambiente))
      }
    }
    // 26/10 (REIN): o endereço de conferência que nem responde só era descoberto DEPOIS do ok e dos passos. Um GET rápido agora.
    if (typeof mod.verificarEnderecosAntes === 'function') {
      const naoRespondem = await mod.verificarEnderecosAntes(avaliado.conferencias)
      if (naoRespondem.length) {
        return recusa(`recusado antes de perguntar ao Jean — nada foi enviado nem rodado, e o Jean não viu este plano:\n${naoRespondem.map((p) => `- ${p}`).join('\n')}\n\nCorrija o endereço e chame de novo.`)
      }
    }
    const a = atividades.obterAtiva()
    // 04/11 (item 13): a justificativa do cartão dizia "corrigido depois da publicação", e os envios eram idênticos ao que estava no ar. O cartão mede.
    const semNovidade = enviosSemNovidade(
      (avaliado.itens as ItemAvaliadoDoPlano[]).filter((i) => i.tipo === 'enviar').map((i) => ({ destino: i.destino ?? '', origem: i.previa?.origem ?? '' })),
      a && opts.base ? entradasDaAtividade(opts.base, opts.projeto.apelido, a.slug, { existsSync, readFileSync }) : [],
      ambiente,
      (origem) => mod.impressaoDigitalLocal?.(origem) ?? null
    )
    const envios = lista.filter((p) => p.tipo === 'enviar').length
    if (envios > 0 && semNovidade.length === envios && !lista.some((p) => p.tipo === 'build')) {
      return recusa(`recusado antes de perguntar ao Jean — nada foi enviado: ${semNovidade.map((d) => `\`${d}\``).join(', ')} ${semNovidade.length > 1 ? 'são idênticos' : 'é idêntico'} ao que esta atividade já publicou (mesma impressão digital). Não há nada novo a publicar: confira no diff antes de repetir.`)
    }
    const avisoSemNovidade = semNovidade.length ? `\n\n⚠ Sem novidade: ${semNovidade.map((d) => `\`${d}\``).join(', ')} ${semNovidade.length > 1 ? 'são idênticos' : 'é idêntico'} ao que esta atividade já publicou (mesma impressão digital).` : ''
    const pastaDaProva = a ? criarPastaDaPublicacao(a.pasta) : null
    const avisoDoReload = avaliado.reloadAutomatico && planoTrocaCodigoDoServidor(lista, avaliado.escritaExtra ?? []) ? `\n\nDepois dos passos e antes das conferências, a plataforma roda \`${avaliado.reloadAutomatico.comando}\`.` : ''
    const cartao = `${textoDoCartaoDaPublicacao(ambiente, avaliado.pasta, avaliado.itens, avaliado.conferencias, porque)}${avisoDoReload}${avisoSemNovidade}`
    // O ok é por PLANO e só pelo botão: o texto da resposta de um botão é "<rótulo> — <porquê>" (mikoshi-web,
    // `textoDaPergunta`), então só um clique em "Executar o plano" começa assim. Texto livre nunca vale como ok, e o
    // "Executar" de um comando avulso não casa (o prefixo inclui " — " logo depois do rótulo).
    // 04/11 (decisão do Jean): nos ambientes de teste marcados na ficha, o ok do plano da atividade já vale para as publicações. O resto segue com cartão.
    // 15/11 (etapa 3b): a mesma ficha (`publicaNoOkDoPlano`) autoriza pelo ok do plano OU, depois do merge, pelo ok do merge; "prod" nunca.
    const autorizacao = origemDaAutorizacaoDaPublicacao({ publicaNoOkDoPlano: avaliado.publicaNoOkDoPlano === true, ambiente, temAtividade: !!a, estado: a?.estado, aposOMerge })
    const aprovadoNoMerge = autorizacao === 'merge'
    const aprovadoNoPlano = autorizacao === 'plano'
    if (aprovadoNoPlano) opts.emitir({ event: 'publicacao-aprovada-no-plano', ator: atorDaSessao(), ambiente, passos: avaliado.itens.length, porque: porque.slice(0, 400) })
    if (aprovadoNoMerge) opts.emitir({ event: 'publicacao-aprovada-no-merge', ator: atorDaSessao(), ambiente, passos: avaliado.itens.length, porque: porque.slice(0, 400) })
    const resposta = aprovadoNoPlano || aprovadoNoMerge
      ? { texto: `${ROTULO_EXECUTAR_O_PLANO} — aprovado no ok ${aprovadoNoMerge ? 'do merge' : 'do plano'} da atividade.` }
      : await opts.perguntar({
          tipo: 'pergunta',
          natureza: 'permissao',
          rotulo: 'Permissão · plano de publicação',
          texto: cartao,
          frase: `Tenho um plano de publicação com ${avaliado.itens.length} passos para rodar em ${ambiente}. A lista exata está no cartão.`,
          opcoes: [
            { rotulo: ROTULO_EXECUTAR_O_PLANO, porque: `Roda exatamente estes ${avaliado.itens.length} passos, nesta ordem, uma vez, e depois as conferências.` },
            { rotulo: 'Não executar', porque: 'Nada roda; a Arquiteta segue sem este plano ou propõe outro.' }
          ]
        })
    const aprovado = resposta.texto.startsWith(`${ROTULO_EXECUTAR_O_PLANO} — `)
    const cabecalho = `# Publicação em ${ambiente} — ${new Date().toISOString()}\n\n${cartao}\n\n## ${tituloDaRespostaDaPublicacao(aprovadoNoPlano, aprovadoNoMerge)}\n\n>${resposta.texto.replace(/\n/g, '\n> ')}\n\n**${aprovado ? 'Aprovado: o plano rodou.' : 'NÃO aprovado: nada rodou.'}**\n`
    if (!aprovado) {
      const gravada = gravarProvaDaPublicacao(pastaDaProva, cabecalho)
      const mensagem = `O Jean NÃO aprovou; nada rodou. O que ele disse: ${resposta.texto}${gravada ? '' : '\n\n(a prova não foi gravada na pasta da atividade)'}`
      opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem.slice(0, 4000), erro: false })
      return texto(mensagem)
    }
    const trocaCodigo = planoTrocaCodigoDoServidor(lista, avaliado.escritaExtra ?? [])
    // 14/11 (REIN, task 22462): a ponte apaga os `.pubNN` velhos depois de um plano conferido; os desta atividade ficam (o volta-atrás dela).
    const r = await mod.executarPlano(opts.projeto.pasta, ambiente, lista, conferenciasParaAPonte(conferencias), origensExtrasDoEnvio(atividades), { repositorios: repositoriosParaOPlano(opts.projeto), reloadDepoisDosPassos: trocaCodigo, backupsProtegidos: backupsDaAtividade(a) })
    let faseAbertaPelaPublicacao = ''
    let avisoDeReload = ''
    if (!r.recusado) {
      const primeiro = lista[0]?.tipo === 'enviar' ? `${lista[0].origem} → ${lista[0].destino}` : lista[0]?.tipo === 'build' ? `build ${lista[0].repositorio}` : (lista[0]?.comando ?? '?')
      // B2 (Frente B): os repositórios do plano (build e origens dos envios) e a impressão digital; um passo DIFERENTE pesa mais que os demais.
      const repositoriosDoPlano = [...new Set([...lista.filter((p) => p.tipo === 'build' && p.repositorio).map((p) => p.repositorio as string), ...repositoriosDaOrigem(opts.projeto, lista.filter((p) => p.tipo === 'enviar' && p.origem).map((p) => p.origem as string))])]
      const impressaoDoPlano = (r.passos as Array<{ saida?: unknown }>).map((p) => impressaoDaSaida(String(p.saida ?? ''))).reduce<'igual' | 'diferente' | 'nao-conferida' | undefined>((acc, x) => (x === 'diferente' || acc === 'diferente' ? 'diferente' : (x ?? acc)), undefined)
      const noAr = commitNoArDasConferencias(r.conferencias)
      // 04/11 (item 12): o "ok" do índice é "os passos rodaram". A conferência que falha não desfaz a troca: a publicação das 00:25 ficou fora do
      // "No ar agora" do cartão de merge porque o grep da conferência saiu com código 1. Quem lê o resultado da conferência é o relato, abaixo.
      const passosRodaram = (r.passos as Array<{ ok?: unknown }>).every((p) => p.ok === true)
      if (passosRodaram && a) guardarPlanoAprovado(a.pasta, ambiente, { passos: lista, conferir: conferencias, porque, em: new Date().toISOString() })
      const digitais = digitaisDosEnvios(lista.flatMap((p, i) => (p.tipo === 'enviar' ? [{ destino: p.destino ?? '', saida: String((r.passos as Array<{ saida?: unknown }>)[i]?.saida ?? '') }] : [])))
      registrarEscritaNoIndice(opts, atividades, ambiente, 'publicação', `${lista.length} passo(s), começando por: ${primeiro}`, passosRodaram, { ...(repositoriosDoPlano.length ? { repositorios: repositoriosDoPlano } : {}), ...(impressaoDoPlano ? { impressao: impressaoDoPlano } : {}), ...(noAr ? { noAr } : {}), ...(Object.keys(digitais).length ? { digitais } : {}) })
      // 04/11 (item 4): trocar código num servidor com opcache sem revalidação não vale até o reload (a QA gastou 2 rodadas contra o código velho).
      if (passosRodaram && r.reload?.ok) {
        // 04/11: o reload já rodou, antes das conferências acima. Limpa também o que uma publicação anterior tenha deixado pendente.
        atividades.confirmarReload(ambiente)
        opts.emitir({ event: 'reload-automatico', ator: atorDaSessao(), ambiente, ok: true, comando: r.reload.comando })
        avisoDeReload = `\n\nReload automático em "${ambiente}": \`${r.reload.comando}\` rodou antes das conferências.${r.reload.saida ? ` Processos agora:\n${fimDaSaida(r.reload.saida, 600)}` : ''}`
      } else if (passosRodaram && avaliado.reloadAposPublicar && trocaCodigo) {
        if (r.reload) opts.emitir({ event: 'reload-automatico', ator: atorDaSessao(), ambiente, ok: false, comando: r.reload.comando, saida: r.reload.saida.slice(0, 300) })
        atividades.marcarReloadPendente(ambiente, avaliado.reloadAposPublicar)
        avisoDeReload = `\n\n${r.reload ? `⚠ O reload automático falhou: ${r.reload.saida.slice(0, 300)}\n\n` : ''}⚠ O código em "${ambiente}" foi trocado e o servidor pode continuar servindo o anterior (opcache). Peça agora ao Jean, por executar_no_ambiente: \`${avaliado.reloadAposPublicar}\` (é dele; vira o cartão "Rodei"). Depois do "Rodei", meça que o servidor serve o código novo com uma conferência funcional. entregar_para_qa e o merge recusam enquanto esse reload estiver pendente.`
      }
      faseAbertaPelaPublicacao = abrirFaseDeAmbienteDaChamada()
      atividades.registrarObservacao()
      // BF (1.31): os backups que os `mv` deste plano criaram (os passos que RODARAM) ficam lembrados — ninguém os apaga nesta atividade.
      const rodaram = new Set(r.passos.filter((p) => p.estado === 'rodou').map((p) => p.n))
      lembrarBackups(a, backupsDoPlano(lista.filter((_, i) => rodaram.has(i + 1))))
    }
    const avisoDaLimpeza = !r.limpeza
      ? ''
      : !r.limpeza.ok
        ? `\n\n⚠ A limpeza dos backups antigos falhou (a publicação não foi afetada; a próxima tenta de novo): ${r.limpeza.saida.slice(0, 300)}`
        : r.limpeza.apagados.length
          ? `\n\nBackups antigos apagados pela plataforma (fica um por publicação): ${r.limpeza.apagados.map((b) => `\`${b}\``).join(', ')}.`
          : ''
    const corpo = r.recusado ? `A guarda da ponte recusou o plano na hora de rodar (a ficha do ambiente mudou depois da pergunta?), e nada rodou: ${r.saida}` : `${textoDoResultadoDaPublicacao(ambiente, r, aprovadoNoMerge ? 'merge' : aprovadoNoPlano)}${faseAbertaPelaPublicacao}${avisoDeReload}${avisoDaLimpeza}`
    const detalhado = (c: ResultadoDoItem): string => `### ${c.n}. ${c.estado === 'rodou' ? 'rodou' : c.estado === 'falhou' ? 'FALHOU' : 'NÃO RODOU'} (${segundos(c.duracaoMs)}) — ${c.rotulo}\n\n\`\`\`\n${c.saida.slice(-3000)}\n\`\`\`\n`
    const gravada = gravarProvaDaPublicacao(
      pastaDaProva,
      `${cabecalho}\n## Resultado\n\n${r.recusado ? corpo : `${r.passos.map(detalhado).join('\n')}${r.conferencias.length ? `\n## Conferências\n\n${r.conferencias.map(detalhado).join('\n')}` : ''}${avisoDaLimpeza}`}\n`
    )
    const nota = !a ? '\n\n(sem atividade ativa: a prova não foi gravada em pasta nenhuma)' : gravada ? `\n\nPlano, ok e resultado gravados em ${pastaDaProva} (publicacao.md): cite essa pasta na evidência da fase.` : '\n\n(não consegui gravar a prova na pasta da atividade)'
    // 14/11 (ponto 4): a publicação não provada vira alarme na web (o resultado da ferramenta não vira linha do chat).
    const naoProvada = motivoDaPublicacaoNaoProvada(r)
    if (naoProvada) opts.emitir({ event: 'publicacao-nao-provada', ator: atorDaSessao(), ambiente, motivo: naoProvada })
    opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: corpo.slice(0, 4000), erro: !r.ok })
    return r.ok ? texto(`${corpo}${nota}`) : erro(`${corpo}${nota}`)
  }

  /**
   * 15/11 (etapa 3b do ambiente por atividade): a publicação da homologação DEPOIS do merge, a partir da base mergeada, pelo ok do merge (sem
   * cartão). Devolve o bloco do boletim. Qualquer coisa que não termine provada — ficha sem `aposMerge`, clone fora do commit do merge, plano
   * recusado, passo ou conferência que falha, Jean que não aprova — registra o ambiente fora da base (alerta no topo do boletim) e, se a ficha
   * declara `voltar`, devolve a homologação pelo backup da troca por pasta. O merge já foi feito: o defeito vira atividade nova.
   */
  const publicarHomologacaoDepoisDoMerge = (p: PublicacaoDaHomologacao): Promise<string> =>
    publicarDepoisDoMerge(p, {
      ficha: (ambiente) => fichaDoAmbiente(opts, ambiente),
      cabecaDoClone: (repositorio) => {
        const pasta = repositorioPorNome(opts.projeto, repositorio)?.pasta
        const r = pasta ? git(pasta, ['rev-parse', 'HEAD']) : null
        return r?.ok ? r.saida : null
      },
      publicar: async (plano) => {
        const r = await publicarNoAmbienteComOk({ ambiente: plano.ambiente, porque: plano.porque, passos: plano.passos as PassoDoPlano[], conferir: plano.conferir, aposOMerge: true })
        return { saida: r.content.map((c) => ('text' in c ? c.text : '')).join('\n').trim(), erro: !!(r as { isError?: boolean }).isError }
      },
      registrarForaDaBase: (ambiente, base, saida) => atividades.registrarAmbienteForaDaBase(ambiente, base, saida, 'publicacao'),
      registrarNaBase: (ambiente) => atividades.registrarAmbienteNaBase(ambiente),
      emitir: (e) => opts.emitir(e as Parameters<typeof opts.emitir>[0]),
      truncar: truncarNaFrase
    })

  // 08/11 (6.4 da REIN): o núcleo do `definir_fases` — o `ajustar_plano` chama o mesmo caminho (todas as recusas, a gravação).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let definirFasesCore: ((args: any) => Promise<ReturnType<typeof texto> | ReturnType<typeof erro>>) | null = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const comRascunho = async (args: any): Promise<ReturnType<typeof texto> | ReturnType<typeof erro>> => {
    const ativa = atividades.obterAtiva()
    if (ativa) gravarRascunhoDoPlano(ativa.pasta, args)
    const r = await definirFasesCore!(args)
    if (!ativa || !('isError' in r)) return r
    const ultimo = r.content.at(-1)
    if (ultimo) ultimo.text = `${ultimo.text}\n\n${DICA_DO_RASCUNHO}`
    return r
  }

  return criarServidorEstrito({
    name: 'arquiteta',
    version: '0.1.0',
    tools: [
      tool(
        'iniciar_atividade',
        'Abre uma ATIVIDADE neste projeto: cria a pasta, o SPEC.md inicial e o registro de estado. Declare o TIPO e o PORTE (item 0 do seu contrato): eles decidem o caminho — investigação, verificação e documentação têm SPEC e plano num ok só; desenvolvimento pequeno também; desenvolvimento médio ou grande tem o gate da SPEC à parte. Pergunta ou consulta simples não vira atividade: responda direto. Só uma atividade ativa por projeto — se já houver, recusa e diz qual é. O ciclo que se segue está no seu contrato; aqui é só a abertura. Se o problema foi relatado em HOMOLOGAÇÃO ou PRODUÇÃO, declare "ambiente" — quando o plano for aprovado, a branch da atividade nasce da base daquele ambiente (G.8.8a). Em projeto com VÁRIOS repositórios, a branch nasce sempre de origin/<base> de cada repositório que a atividade toca (a do ambientes.json dele para o ambiente declarado, senão a da ficha) — nunca de onde o clone estiver. Para CONTINUAR o trabalho de uma branch que ainda não está na base (a atividade anterior publicou e o Jean não mergeou), passe "partir_de": a branch nasce dela, e o merge no fim continua indo para a base.' + ACRESCIMO_INICIAR_ATIVIDADE_SEM_PO,
        {
          titulo: z
            .string()
            .min(3)
            .describe('Título curto da atividade, ex.: "Página de suporte".'),
          objetivo: z
            .string()
            .min(10)
            .describe('O que se busca com isso e por quê — o objetivo, não o como.'),
          tipo: z
            .enum(TIPOS_ATIVIDADE as [string, ...string[]])
            .describe(
              'investigacao (entender algo e relatar, sem mudar código: discovery, pesquisa, prova descartável); verificacao (conferir, publicar ou testar num ambiente, inclusive a prova de um comportamento); documentacao (o que muda é a base da verdade ou a .IA); desenvolvimento (muda código). Consulta não é tipo: responda direto, sem atividade.'
            ),
          porte: z
            .enum(PORTES_ATIVIDADE as [string, ...string[]])
            .describe(
              'pequeno (um arquivo ou dois, sem decisão de desenho), medio (trabalho de verdade, 3 a 5 fases), grande (atravessa o sistema — prefira decompor em várias atividades). Em desenvolvimento, só o pequeno tem SPEC e plano num ok só.'
            ),
          ambiente: z
            .string()
            .min(1)
            .optional()
            .describe(
              'Nome do ambiente de onde este trabalho partiu — "homologacao" ou "producao", como estão em .IA/environment/ambientes.json deste projeto (consultar_ambiente usa os mesmos nomes). Preencha quando o motivo da atividade é um problema visto lá: a branch nasce da BASE daquele ambiente quando o plano for aprovado. Sem isto: em projeto de uma pasta só, nada muda — a base continua sendo a branch atual do clone, como sempre foi; em projeto com vários repositórios, a branch nasce de origin/<base> de cada repositório (a base da ficha dele), nunca da branch atual do clone.'
            ),
          partir_de: partirDeSchema,
          branch: z
            .string()
            .min(1)
            .optional()
            .describe(
              'O nome COMPLETO da branch a criar quando o plano for aprovado, escolhido por VOCÊ — não é um slug, é o nome pronto para "git checkout -B". Cada projeto tem sua própria convenção de nome de branch (ela NÃO é um nome fixo da ferramenta: cada repositório real já tem o padrão dele). Se `docs/.IA/environment/ambientes.json` (`.IA/environment/ambientes.json` nos projetos antigos) deste projeto declarar "convencaoBranch" no ambiente indicado, ela aparece aqui — e você DEVE segui-la (ex.: convenção "feat/<slug> para funcionalidade, fix/<slug> para correção" pede algo como "feat/pagina-de-suporte" ou "fix/edicao-cliente"). Sem "ambiente" declarado, ou sem "convencaoBranch" naquele ambiente, este campo é opcional e, se omitido, a branch nasce como "feat/<slug>". Nunca ponha "mikoshi" nem nome de agente no nome da branch. Só letras minúsculas, dígitos, "/", ".", "_", "-" — sem espaço, sem "..", sem começar/terminar em "/".'
            )
        },
        async ({ titulo, objetivo, tipo, porte, ambiente, branch, partir_de }) => {
          if (ambiente !== undefined && ehMultiRepo(opts.projeto)) {
            // Fase 3 do plano multi-repo: o ambiente vale para os repositórios
            // que o têm; a convenção de nome, a de qualquer um deles.
            const comAmbiente = (opts.projeto.repositorios ?? [])
              .filter((r) => !r.somenteLeitura)
              .map((r) => {
                try {
                  return { r, amb: lerAmbientes(r.pasta)[ambiente] }
                } catch {
                  return { r, amb: undefined }
                }
              })
              .filter((x) => x.amb)
            // O ambiente também pode estar só no ambientes.json da RAIZ do projeto — é o caso da homologação da
            // REIN, que é um servidor, não um repositório (e é de lá que o consultar_ambiente o lê). A base da
            // branch em cada repositório continua a dele (`baseDoRepositorio` cai na ficha quando ele não declara).
            let daRaiz: ReturnType<typeof lerAmbientes>[string] | undefined
            let nomesDaRaiz: string[] = []
            try {
              const raiz = lerAmbientes(opts.projeto.pasta)
              daRaiz = raiz[ambiente]
              nomesDaRaiz = Object.keys(raiz)
            } catch {
              // sem ambientes.json na raiz: só os dos repositórios valem
            }
            if (!comAmbiente.length && !daRaiz) {
              const dosRepos = [...new Set((opts.projeto.repositorios ?? []).flatMap((r) => { try { return Object.keys(lerAmbientes(r.pasta)) } catch { return [] } }))]
              return erro(`ambiente "${ambiente}" não existe — nem no ambientes.json da raiz do projeto (${nomesDaRaiz.join(', ') || 'nenhum'}) nem no de algum repositório (${dosRepos.join(', ') || 'nenhum'})`)
            }
            const convencoes = [...comAmbiente, ...(daRaiz ? [{ r: { nome: 'raiz do projeto' }, amb: daRaiz }] : [])].filter((x) => x.amb!.convencaoBranch)
            if (convencoes.length && !branch) {
              return erro(
                `o ambiente "${ambiente}" declara convenção de nome de branch em ${convencoes.map((x) => `${x.r.nome}: "${x.amb!.convencaoBranch}"`).join('; ')} — preencha "branch" seguindo essa convenção e chame de novo.`
              )
            }
          } else if (ambiente !== undefined) {
            let ambientes: ReturnType<typeof lerAmbientes>
            try {
              ambientes = lerAmbientes(opts.projeto.pasta)
            } catch (err) {
              return erro(`não consegui ler os ambientes deste projeto: ${String(err)}`)
            }
            const amb = ambientes[ambiente]
            if (!amb) {
              return erro(
                `ambiente "${ambiente}" não existe — os configurados em ambientes.json são: ${Object.keys(ambientes).join(', ') || '(nenhum)'}`
              )
            }
            // A convenção aparece AQUI, na recusa ou na abertura — é o único
            // ponto em que ela ainda não escolheu o nome, então é onde o texto
            // do projeto precisa estar na frente dela.
            if (amb.convencaoBranch && !branch) {
              return erro(
                `o ambiente "${ambiente}" declara uma convenção de nome de branch neste projeto: "${amb.convencaoBranch}" — preencha "branch" seguindo essa convenção e chame de novo.`
              )
            }
          }
          if (branch !== undefined) {
            const invalido = validarNomeDeBranch(branch)
            if (invalido) return erro(`branch "${branch}" inválida: ${invalido}`)
          }
          // Bloco 6: o `partir_de` é conferido (e a ref buscada) ANTES de abrir qualquer coisa — ref que não existe recusa limpo.
          const partirDe = validarPartirDe(opts, partir_de)
          if (!partirDe.ok) return erro(partirDe.mensagem)
          const r = atividades.iniciar(
            titulo,
            objetivo,
            ambiente,
            branch,
            opts.modo,
            opts.documento?.criterios
          )
          if (!r.ok) return erro(r.mensagem)
          atividades.definirPerfil(tipo as (typeof TIPOS_ATIVIDADE)[number], porte as (typeof PORTES_ATIVIDADE)[number])
          atividades.gravarPartirDe(partirDe.mapa)
          let mensagem = r.mensagem
          // G30 §3: a sessão nasceu como rodada de teste (o `pedido.json` trouxe `teste`) — a marca vai para a atividade AGORA, na
          // abertura, e o slug ganha `-teste-N`. É a ponte quem lê a marca do disco depois (dublê, instantâneos, fim sem merge).
          mensagem += blocoDaMarcaDeTeste(opts, atividades)
          mensagem += gateUnico({ tipo: tipo as (typeof TIPOS_ATIVIDADE)[number], porte: porte as (typeof PORTES_ATIVIDADE)[number] })
            ? `\n\nTipo ${tipo}, porte ${porte}: SPEC e plano vão num ok só (definir_fases com spec_trivial: true e aprovar_plano). Fase de teste no fim, no tamanho do tipo.`
            : `\n\nTipo ${tipo}, porte ${porte}: fluxo completo — aprovar_spec, depois definir_fases (com escopo_de_teste) e aprovar_plano.`
          // G.29: tipo sem desenvolvimento e desenvolvimento pequeno não têm PO (decisão 3 do Jean, 27/10). Quem abriu a
          // atividade foi a PO (a atividade nasce nela); a ferramenta diz de quem é o caminho, e a ponte, lendo o perfil em
          // disco, passa a bola à Arquiteta. A PO não escreve SPEC nem plano aqui.
          if (gateUnico({ tipo: tipo as (typeof TIPOS_ATIVIDADE)[number], porte: porte as (typeof PORTES_ATIVIDADE)[number] }) && papelDaPerna().papel === 'po') {
            mensagem +=
              '\n\nEste caminho é da ARQUITETA, não da PO: tipo e porte dispensam a PO (SPEC e plano num ok só, escritos por quem planeja). A atividade já está aberta com o título e o objetivo que você deu — ' +
              'ENCERRE o seu turno agora, sem escrever SPEC nem plano: a ponte passa a bola à Arquiteta.'
          }
          // Decisão do Jean (2026-10-24): os clones do projeto sobem para a base do remoto ANTES do discovery (ver `atualizarClonesDoProjeto`).
          // (com o `partir_de` já gravado: é a atividade lida de novo, não a devolvida por `iniciar`)
          mensagem += blocoDosClonesAtualizados(opts, atividades.obterAtiva() ?? r.atividade)
          // G.25 §13 (rodada 4g, item 6) — projeto SEM `branchBase` (o
          // laboratório, ou um ambiente sem a base declarada): não passa
          // pela trava de árvore suja que `aprovar_plano`/`criarBranchDaAtividade`
          // já faz em projeto COM base (linha ~1514 — não duplicada aqui,
          // que é só AVISO, a atividade abre do mesmo jeito). Achado do §13:
          // o cancelamento de uma atividade anterior deixou a árvore suja, o
          // executor da fase 1 descobriu sozinho ("já está implementado"), e
          // a Arquiteta gastou três fases (US$ 0,45) redescobrindo a mesma
          // coisa sem `ja_existia` e sem perguntar. O aviso aqui dá a ela a
          // chance de decidir ANTES de gastar o primeiro executor.
          if (r.atividade && ehMultiRepo(opts.projeto)) {
            // Fase 3: a pasta do projeto não é repositório — o aviso olha cada um.
            const sujos = (opts.projeto.repositorios ?? [])
              .filter((x) => !x.somenteLeitura)
              .flatMap((x) => arquivosModificados(x.pasta).map((c) => `${x.nome}/${c}`))
            if (sujos.length) {
              mensagem +=
                `\n\nÁrvore suja ANTES de começar: ${sujos.length} arquivo(s) modificado(s) sem commit — ${sujos.map((c) => `\`${c}\``).join(', ')}. ` +
                'Isso não é desta atividade: decida antes de executar (consolidar, ja_existia ou perguntar ao Jean). Com árvore suja, aprovar_plano recusa criar a branch nesse repositório.'
              opts.emitir({ event: 'arvore-suja-ao-iniciar', arquivos: sujos })
            }
          } else if (r.atividade && !branchBaseDaAtividade(opts, r.atividade)) {
            const sujos = arquivosModificados(opts.projeto.pasta)
            if (sujos.length) {
              const lista = sujos.map((c) => `\`${c}\``).join(', ')
              mensagem +=
                `\n\nÁrvore suja ANTES de começar: ${sujos.length} arquivo(s) modificado(s) sem commit — ${lista}. ` +
                'Isso não é desta atividade. Decida antes de executar: `consolidar` como resto da anterior (se ' +
                'for trabalho bom), marcar as fases já prontas com `ja_existia` em `marcar_fase` sem gastar ' +
                'executor, ou perguntar ao Jean. Não mande um executor descobrir.'
              opts.emitir({ event: 'arvore-suja-ao-iniciar', arquivos: sujos })
            }
          }
          // 14/11 (ponto 6): os parâmetros do legado que mudam regra, lidos uma vez quando a atividade nasce (e guardados na pasta dela).
          const ativaNova = atividades.obterAtiva()
          const legado = ativaNova ? await prepararLegadoDaAtividade(opts, ativaNova.pasta) : ''
          const resultado = texto(legado ? `${mensagem}\n\n${legado}` : mensagem)
          // Situação `arquiteta:homolog` (item 18): revelada AQUI, na abertura,
          // por dois sinais — `ambiente` preenchido (o sinal certo, ela mesma
          // já declarou) ou o título/objetivo mencionando homolog/produção (o
          // reforço, para quando ela ainda não preencheu — ver RE_HOMOLOG).
          const eHomolog = ambiente !== undefined || RE_HOMOLOG.test(`${titulo} ${objetivo}`)
          return eHomolog && primeiraVez('arquiteta:homolog', r.atividade?.slug)
            ? comSituacional(resultado, 'arquiteta:homolog')
            : resultado
        }
      ),

      tool(
        'registrar_atividade',
        `Registra um trecho de texto nos artefatos da atividade ativa — SEMPRE redigido por você, nunca copiado do relato do executor. Seção contendo "spec" vai para o SPEC.md; começando com "plano" vai para o PLAN.md; contendo "review" (ou "O que a Arquiteta decidiu com cada achado") vai para o REVIEW.md; o resto vai para o historico.md — inclusive "Achado — C1" de uma investigação, que é relatório. O HISTORIADOR (G.25 §8) já escreve, sozinho e em segundo plano, as seções de fase do historico.md a partir dos eventos da sessão — não repita o que ele cobre. Use esta ferramenta só para o que ELE não sabe: uma decisão sua e por quê, o que deu errado e a causa. TETO DE CADA SEÇÃO (texto acima do teto é RECUSADO e nada é gravado — escreva do tamanho certo de primeira, mirando uns 15% abaixo): seção comum (decisão, causa, plano e afins) até ${LIMITE_SECAO_REGISTRO} caracteres; seção de discovery/evidência (o nome contém "discovery", "descoberta" ou "evidência" — é onde ficam as medidas: caminho:linha, contagens, SQL e o que ela devolveu) até ${LIMITE_SECAO_DISCOVERY}; SPEC que você escreve até ${LIMITE_SECAO_REGISTRO} (a SPEC vai ao cartão do Jean: curta; discovery, evidência e contexto NÃO ficam nela — vão numa seção "${SECAO_DISCOVERY_SUGERIDA}", registrada à parte); SPEC de /exec-spec e /exec-plan, que é o documento dele LITERAL, até ${LIMITE_SPEC_EXEC_PRONTA}; a seção "História da atividade" é RECUSADA (avaliação de 30/10, C7: o historiador a escreve, e 7 de 8 atividades a tiveram em dobro) — registre só Decisão, causa e pendências. NA SEÇÃO SPEC (a que você mesma escreve, no modo normal — item 2 da metodologia): a "Como saber que ficou certo" precisa ser uma LISTA de critérios testáveis, um por linha, numerados "C1", "C2"… na forma "quando X, Y deve acontecer" (G.28 §3 E5) — é o que definir_fases exige em "atende" depois. Sem identificador nenhum, a Mikoshi numera por posição, mas prefira escrever "Cn" você mesma: é o que evita a fase citar o critério errado. Cada critério numa linha que começa pelo identificador, com ou sem "- ": "- C1: …", "- C1. …", "C1: …" e "C1. …" são lidos; SPEC que fala de critérios mas não traz nenhum nesse formato (e a atividade ainda não tem) é RECUSADA antes de gravar — nada vai ao SPEC.md. Com a SPEC escrita, o próximo passo é o ok do Jean nela (aprovar_spec), não definir_fases; depois do ok, mudar o texto da SPEC não reabre o gate, mas mudar os critérios reabre. UMA SEÇÃO POR VEZ (H da rodada 0 da REIN, 28/10: a PO reescreveu a SPEC inteira três vezes contra o teto): para mudar uma parte da SPEC, chame com secao "SPEC — <seção>" (objetivo | escopo | decisoes | criterios | experiencia | perguntas) e SÓ o texto dessa seção — o teto vale por seção, o SPEC.md acumula e a última versão de cada seção é a que vale; não reenvie o resto.`,
        {
          secao: z
            .string()
            .min(2)
            .describe(
              'Nome da seção, ex.: "SPEC", "Plano — teste final", "Decisão". "História da atividade" é recusada: a história é do historiador.'
            ),
          texto: z
            .string()
            .min(1)
            .max(
              // G.25 §10 item 2: o teto do SCHEMA precisa ser o MAIOR dos
              // tetos possíveis (a SPEC pronta de exec-spec/exec-plan, até
              // LIMITE_SPEC_EXEC_PRONTA) — quem decide o teto de CADA chamada
              // é o handler, abaixo, que conhece a seção e o `modo` da
              // atividade; aqui só se evita que o SDK recuse ANTES do handler
              // rodar uma SPEC legítima de até 6.000 caracteres.
              tetoComFolga(Math.max(LIMITE_HISTORIA_ATIVIDADE, LIMITE_SPEC_EXEC_PRONTA)),
              recusaDeLimite(
                'texto',
                Math.max(LIMITE_HISTORIA_ATIVIDADE, LIMITE_SPEC_EXEC_PRONTA),
                'nem a SPEC pronta de /exec-spec/exec-plan (o maior teto que existe aqui) passa disso — divida em duas chamadas, com seções de nome diferente.'
              )
            )
            .describe(
              `O texto em si, já redigido por você — para MÁQUINA que vai reler, não para narrar o processo: até ${LIMITE_SECAO_REGISTRO} caracteres numa seção comum, até ${LIMITE_SECAO_DISCOVERY} numa seção de discovery/evidência, até ${LIMITE_HISTORIA_ATIVIDADE} só na seção "História da atividade" (só uma vez). Numa atividade nascida de /exec-spec ou /exec-plan, a seção SPEC é o documento do Jean, LITERAL, e vai até ${LIMITE_SPEC_EXEC_PRONTA} caracteres — não resuma nem divida a SPEC dele.`
            )
        },
        async ({ secao, texto: corpo }) => {
          // Avaliação de 30/10 (C7, Arquiteta do fechamento): a "História da atividade" é do HISTORIADOR (G.25 §8), que a escreve em segundo
          // plano a partir dos eventos — 7 de 8 atividades da REIN ficaram com a história em dobro (Opus + Haiku). Recusa reparadora.
          if (ehSecaoHistoriaDaAtividade(secao)) {
            return erro(
              'a "História da atividade" é do historiador: ele a escreve sozinho, em segundo plano, a partir dos eventos da sessão — não registre outra (7 de 8 atividades ficaram com a história em dobro). ' +
                'Registre só o que ele não sabe: uma seção "Decisão" (o que você decidiu e por quê) ou as pendências (registrar_pendencias). Nada foi gravado.'
            )
          }
          const atividadeAtiva = atividades.obterAtiva()
          const ehSpecDeAtividadeExec =
            ehSecaoSpec(secao) &&
            (atividadeAtiva?.modo === 'exec-spec' || atividadeAtiva?.modo === 'exec-plan')
          const limiteDestaSecao = ehSecaoHistoriaDaAtividade(secao)
            ? LIMITE_HISTORIA_ATIVIDADE
            : ehSpecDeAtividadeExec
              ? LIMITE_SPEC_EXEC_PRONTA
              : ehSecaoDeDiscovery(secao)
                ? LIMITE_SECAO_DISCOVERY
                : LIMITE_SECAO_REGISTRO
          // Até 10% acima do teto grava e avisa (`FOLGA_DE_TAMANHO`); só acima disso é recusa.
          // A SPEC fica de fora da segunda chance: ela vai ao cartão do Jean, e a recusa dela tem regra própria (abaixo).
          const tetoDestaSecao = ehSecaoSpec(secao) ? tetoComFolga(limiteDestaSecao) : tetoDaVez(`registrar:${secao}`, limiteDestaSecao)
          if (corpo.length > limiteDestaSecao && corpo.length <= tetoDestaSecao) avisarTamanho('texto', corpo.length, limiteDestaSecao)
          if (corpo.length > tetoDestaSecao) {
            lembrarRecusaDeTamanho(`registrar:${secao}`)
            // SPEC da própria Arquiteta (não a do /exec-spec, que é literal): 25/10, 2.938 → 2.284 → 2.228 → 2.115 contra 2.000
            // (quatro tentativas aparando pouco cada vez) e a 1.1 de 22/10 (cinco recusas). A mensagem manda cortar DE UMA VEZ
            // abaixo da meta e tirar o detalhe para a seção de discovery, que cabe mais; a segunda recusa seguida é mais firme.
            if (ehSecaoSpec(secao) && !ehSpecDeAtividadeExec && limiteDestaSecao === LIMITE_SECAO_REGISTRO) {
              const chave = `${atividadeAtiva?.slug ?? '-'}|spec`
              const recusas = (recusasDeTamanhoDaSpec.get(chave) ?? 0) + 1
              recusasDeTamanhoDaSpec.set(chave, recusas)
              const meta = Math.floor(limiteDestaSecao * 0.85)
              const falta = corpo.length - limiteDestaSecao
              const mover = `MOVA o que for detalhe (discovery, evidência, contexto, "o que existe hoje") para uma chamada à parte com a seção "${SECAO_DISCOVERY_SUGERIDA}" (teto ${LIMITE_SECAO_DISCOVERY}, vai ao historico.md); a SPEC fica com objetivo, escopo, decisões e critérios.`
              // PENDENCIAS-V2 H (rodada 0: a PO reescreveu a SPEC inteira três vezes contra o teto): a recusa sugere regravar UMA seção.
              const parte = secaoDaSpecNomeada(secao)
              const sugestao = parte
                ? ` A seção "${parte}" sozinha passou de ${limiteDestaSecao}: corte-a, ou divida o detalhe para a seção de discovery.`
                : ` ${SUGESTAO_DE_REGRAVAR_UMA_SECAO}`
              return erro(
                (recusas >= 2
                  ? `SPEC recusada de novo: ${corpo.length} caracteres, ${falta} acima do teto de ${limiteDestaSecao} (segunda recusa seguida). Aparar aos poucos não funciona — pare de editar o texto e ${mover} Depois corte a SPEC de uma vez para até ${meta} caracteres e registre as duas seções.`
                  : `SPEC com ${corpo.length} caracteres; o limite da seção "${secao}" é ${limiteDestaSecao} — corte DE UMA VEZ para até ${meta} (tirar só os ${falta} a mais e mirar no teto estoura de novo) e ${mover}`) + sugestao
              )
            }
            return erro(
              `"texto" com ${corpo.length} caracteres; o limite da seção "${secao}" é ${limiteDestaSecao} — corte pelo menos ${corpo.length - limiteDestaSecao} caracteres (mire em ${Math.floor(limiteDestaSecao * 0.85)}), ou registre o que não couber numa chamada nova com outra seção, de nome diferente.`
            )
          }
          // A contagem é POR ATIVIDADE e só a SPEC aceita a zera: gravar outra seção no meio (a de discovery que a recusa mandou
          // criar, uma decisão) não pode devolver a mensagem "firme" da segunda recusa para a "primeira" (25/10: 4 voltas).
          if (ehSecaoSpec(secao)) recusasDeTamanhoDaSpec.delete(`${atividadeAtiva?.slug ?? '-'}|spec`)
          // Na 1.1 e na 1.2 da REIN, a lista de critérios foi escrita três vezes até a ferramenta reconhecer — e
          // ela só soube no aprovar_spec. Depois veio um AVISO na hora, mas a SPEC já estava gravada: em 25/10, nas duas
          // atividades seguidas da REIN (critérios como "C1. texto", sem o "- "), ela regravou a SPEC inteira e o
          // SPEC.md ficou com dois blocos "## SPEC". Agora a recusa vem ANTES de gravar, com o formato que a extração
          // entende; o gatilho é o mesmo do aviso (a SPEC fala de critérios e a atividade ainda não tem nenhum).
          // Atividade que já tem critérios válidos (revisão parcial, devolução do gate, `/exec-spec` com `Cn`
          // estruturados) não cai aqui: a revisão que não repete a lista continua passando e `registrar` mescla por id.
          // Cabeçalho `#` não recusa: `localizarSecaoComoSaber` e `extrairObjetivoDaSpec` aceitam `#` a `######`.
          // Rodada 1 da REIN (28/10): a reescrita por seção (H) de "SPEC — decisoes" citava um critério e caiu aqui antes de a
          // lista existir. A regra só vale para a SPEC inteira ou para a parte dos critérios: outra parte não traz lista nenhuma.
          const parteRecusavel = secaoDaSpecNomeada(secao)
          if (
            ehSecaoSpec(secao) &&
            (parteRecusavel === null || parteRecusavel === 'criterios') &&
            /como saber|crit[ée]rio|\bC1\b/i.test(corpo) &&
            !(atividadeAtiva?.criterios ?? []).length &&
            !extrairCriteriosDoRegistro(secao, corpo).length
          ) {
            return erro(
              'SPEC NÃO gravada (o SPEC.md não mudou): não reconheci critérios nela, e esta atividade ainda não tem nenhum. ' +
                'O formato que a ferramenta lê é uma seção "## Como saber que ficou certo" (qualquer nível de "#" serve) com UM critério por linha, ' +
                'cada linha começando pelo identificador — "- C1: texto", "- C1. texto", "C1: texto" e "C1. texto" valem. ' +
                'Não vale o critério em parágrafo corrido, em tabela, nem com o identificador no meio da frase. Exemplo:\n\n' +
                '## Como saber que ficou certo\n' +
                '- C1: quando abro a tela, a versão do web aparece\n' +
                '- C2: quando a api não responde, a tela mostra "indisponível"\n\n' +
                'Corrija e chame registrar_atividade UMA vez só, com a SPEC inteira (nada dela foi gravado).'
            )
          }
          // G.29 ("1c confere", regras §7): valor de segredo nunca vai para texto gravado. O valor VEM do `segredos.env` do projeto (a
          // ficha que o Jean grava); se a Arquiteta o colou na SPEC, no histórico ou numa decisão, ele é trocado por •••• antes de
          // gravar, e a resposta diz que foi. Só valor conhecido: nada de heurística sobre prosa ("senha: obrigatória" fica como está).
          const mascarado = mascararSegredosConhecidos(corpo, segredosDoProjeto(opts.home, opts.projeto.apelido))
          const r = atividades.registrar(secao, mascarado.texto)
          if (!r.ok) return erro(r.mensagem)
          // PENDENCIAS-V2 H: a chamada que regrava UMA seção da SPEC diz isso de volta — e lembra que o resto não precisou vir.
          const parteRegravada = ehSecaoSpec(secao) && !ehSpecDeAtividadeExec ? secaoDaSpecNomeada(secao) : null
          const notaDaParte = parteRegravada ? ` (seção "${parteRegravada}" da SPEC regravada sozinha, com ${corpo.length} de ${LIMITE_SECAO_REGISTRO} caracteres; o SPEC.md acumula e a última versão da seção vale — as outras seções seguem como estavam)` : ''
          const resultado = texto(mascarado.trocados ? `${r.mensagem}${notaDaParte}\n\n⚠ ${mascarado.trocados} valor(es) de segredo do projeto (segredos.env) estavam no texto e foram trocados por •••• antes de gravar — valor de segredo nunca entra em registro; cite só o NOME da chave.` : `${r.mensagem}${notaDaParte}`)
          // Segundo ponto onde `arquiteta:homolog` pode se revelar (item 18):
          // a menção pode só aparecer quando ela registra a SPEC, não na
          // abertura — mesmo texto, mesmo regex, mesma trava de "uma vez".
          if (!RE_HOMOLOG.test(`${secao} ${corpo}`)) return resultado
          const slug = atividades.obterAtiva()?.slug
          return primeiraVez('arquiteta:homolog', slug)
            ? comSituacional(resultado, 'arquiteta:homolog')
            : resultado
        }
      ),

      tool(
        'definir_fases',
        'Grava o PLANO da atividade ativa, substituindo o que houver. Para corrigir poucos campos depois (uma recusa de forma, um texto), use ajustar_plano, que manda só o que muda. Recusa antes do ok do Jean na SPEC (aprovar_spec) — salvo SPEC trivial, com spec_trivial. Recusa depois do plano aprovado — para acrescentar a um plano em execução é acrescentar_fase. Deixa a atividade em "aguardando-ok", de onde só se sai por aprovar_plano. Como cortar as fases e o que preencher em cada campo: item 2 do seu contrato. Quando a SPEC desta atividade tem critérios numerados (G.28 §3 E5), toda fase precisa de "atende" — recusa fase sem o campo, e recusa citar um "Cn" que não existe na SPEC; critério que nenhuma fase atende não recusa, só avisa no retorno, para você reler antes do gate.' + ACRESCIMO_DEFINIR_FASES,
        esquemaDefinirFases(camposDosGates),
        (definirFasesCore = (args) => definirFases(ganchosDosGates, args)) && comRascunho
      ),

      tool(
        'ajustar_plano',
        'Corrige o plano mandando SÓ o que muda — sobre o último definir_fases desta atividade (gravado ou recusado), que a plataforma guardou. Use depois de uma recusa de forma ("diga o repositorio da fase 2") ou para trocar poucos campos antes do gate: cada fase por "numero" (a posição dela no plano), com os campos novos; "null" apaga um campo opcional (ex.: repositorio de uma fase de ambiente). O resultado passa pelas MESMAS recusas e gravação do definir_fases. Reescrever o plano inteiro (18 KB, ~95 s) para mudar uma linha é o que este caminho evita.',
        {
          ajustes: z
            .array(
              z.object({
                numero: z.number().int().min(1).describe('A fase, pela posição no plano (1 = a primeira).'),
                remover: z.boolean().optional().describe('true: tira esta fase do rascunho (as outras não são renumeradas aqui; o definir_fases renumera ao gravar).'),
                nome: z.string().min(2).optional(),
                instrucao: z.string().min(10).optional(),
                teste: z.string().min(10).optional(),
                depende: z.array(z.number().int().min(1)).optional(),
                repositorio: z.string().nullable().optional(),
                documentacao: z.boolean().nullable().optional(),
                medicao: z.boolean().nullable().optional(),
                tipo: z.enum(['ambiente']).nullable().optional(),
                atende: z.union([z.array(z.string()), z.string()]).nullable().optional(),
                comoProvar: z.string().nullable().optional(),
                padroes: z.array(z.string()).nullable().optional()
              })
            )
            .optional()
            .describe('As fases que mudam, cada uma só com os campos novos.'),
          teste_final: z.string().min(10).optional(),
          criterios_aceite: z.string().min(10).optional(),
          escopo_de_teste: z.string().optional(),
          qa: z
            .object({
              exigida: z.boolean().optional(),
              motivo: z.string().optional(),
              modelo: z.enum(['claude-haiku-5-5', 'claude-sonnet-5-5']).optional(),
              motivo_do_modelo: z.string().optional()
            })
            .optional()
        },
        async ({ ajustes, teste_final, criterios_aceite, escopo_de_teste, qa }) => {
          const ativa = atividades.obterAtiva()
          if (!ativa) return erro('sem atividade ativa')
          const rascunho = lerRascunhoDoPlano(ativa.pasta)
          if (!rascunho) return erro('não há rascunho do plano nesta atividade: o primeiro plano vai inteiro, por definir_fases.')
          const r = aplicarAjustesAoRascunho(rascunho, { ajustes, teste_final, criterios_aceite, escopo_de_teste, qa })
          if (!r.ok) return erro(r.motivo)
          return comRascunho(r.args)
        }
      ),

      tool(
        'acrescentar_fase',
        'ACRESCENTA fase(s) a um plano JÁ APROVADO, sem tocar no que já rodou — use quando o teste de uma fase revelar trabalho que serve ao MESMO objetivo desta atividade (docs/G8 §6.4). Não substitui nada: as fases concluídas mantêm número, nome, estado e evidência, e nenhuma entrada aqui consegue apagá-las. Se o que apareceu serve a OUTRO objetivo, não force aqui — é registrar_sub_atividade. Para reescrever um plano que ainda não foi aprovado, é definir_fases. Mesma regra de "atende" de definir_fases (G.28 §3 E5): obrigatório quando a SPEC tem critérios numerados. LIMITE: quando as fases acrescentadas passam do número que o Jean aprovou, a ferramenta NÃO acrescenta — devolve o texto de UMA perguntar_ao_jean (continuar, parar aqui ou replanejar) e só volta a aceitar se ele responder "Continuar" (com ou sem número: "Continuar, mais 3" libera 3). NÃO pergunte ao Jean antes de acrescentar, nem para "confirmar que pode": a ferramenta pergunta sozinha quando passar do limite, e cada resposta dela diz quantas fases ainda cabem sem perguntar. Fase de documentação e de só-comentário não contam. Várias fases de uma vez: o número de cada uma é o próximo livre do plano, na ordem da lista (se o plano vai até a 13, as novas são 14, 15, 16…), e uma fase pode depender das anteriores da MESMA chamada.' + ACRESCIMO_ACRESCENTAR_FASE,
        {
          // G.25 §12 item 3 — `instrucao`/`teste` (aninhados em `fases[]`) e
          // `motivo` sem `.min()`/`.max()` no schema (ver `validarTetos`); o
          // handler valida cada item de `fases` e o `motivo` de fora.
          fases: z
            .array(
              z.object({
                nome: z.string().min(2).describe('Nome curto da fase nova.'),
                instrucao: z
                  .string()
                  .describe(
                    `Instrução completa e atômica para o executor — o QUE fazer e COMO entregar, até ${LIMITE_INSTRUCAO_FASE} caracteres.`
                  ),
                teste: z
                  .string()
                  .describe(
                    `COMO saber que esta fase passou: o comando ou a observação concreta, e o que na saída significa passou versus falhou, até ${LIMITE_TESTE_FASE} caracteres. Escreva o comando ENTRE CRASES (ex.: \`node testar.mjs\`) — executar_fase roda esse comando sozinha ao fim da fase e devolve a saída junto com o relato do executor. Liste os CASOS (entrada → o que sai, datas e valores entre crases), não só "a suíte passa": é o que o techlead e a conferência dos valores cobram no diff.`
                  ),
                depende: z
                  .array(z.number().int().min(1))
                  .describe(
                    'Numeros das fases que precisam estar OK antes desta comecar. Lista VAZIA significa que ela nao depende de nada e pode rodar EM PARALELO — o que e uma afirmacao sua sobre o trabalho, e verificavel: se duas fases declaradas independentes colidirem no merge, o plano estava errado. Na duvida, declare a dependencia; serializar demais custa tempo, paralelizar de menos nao custa nada. Duas fases que mexem no mesmo arquivo NUNCA sao independentes. Aqui os numeros sao os do PLANO (nao a posicao nesta lista): uma fase existente (ex.: 12) OU uma fase NOVA desta mesma chamada que vem ANTES desta na lista — as novas recebem o proximo numero livre do plano, em ordem (se o plano vai ate a 13, a 1a da lista e a 14, a 2a e a 15…). Nao vale depender de si mesma nem de uma posterior da lista (seria ciclo).'
                  ),
                repositorio: z.string().optional().describe('Em qual REPOSITÓRIO a fase trabalha — obrigatório quando o projeto tem vários (ver "Repositórios deste projeto" no seu contrato), recusado quando tem uma pasta só. O executor roda dentro dele, o teste da fase roda nele e os comandos de teste aceitos são os do ambientes.json dele. Uma fase, um repositório: trabalho que cruza dois vira duas fases. "projeto" é a PASTA-RAIZ do projeto (que não é repositório): sem branch nem commit ali. Use para a .IA e o CLAUDE.md da raiz (com documentacao: true) e para prova ou consulta que não muda repositório nenhum — script descartável na pasta da atividade (`~/atividades/<slug>/`; o executor não escreve em /tmp).'),
                documentacao: z.boolean().optional().describe('Fase de DOCUMENTAÇÃO: a única que pode escrever em `docs/.IA` e no `CLAUDE.md`/`AGENTS.md` (o envelope recusa nas outras). SÓ em atividade de tipo `documentacao` (cujo objetivo É a `.IA`: onboarding, destilar). Em qualquer outra a documentação NÃO é fase: é do agente de documentação, no `concluir_atividade` (decisão 9 do Jean), e a ferramenta recusa a fase. Fase de código nunca leva isto.'),
                so_comentario: z.boolean().optional().describe('Ajuste só de comentário em código que esta atividade já mudou, para achado do review final; não muda lógica. A plataforma confere no diff, ao fechar a fase, que só linhas de comentário mudaram — com qualquer outra, a fase não fecha como ok.'),
                tipo: z.enum(['ambiente']).optional().describe('"ambiente": fase SEM executor. O trabalho é seu, nas ferramentas de ambiente (consultar_ambiente, publicar_no_ambiente, executar_no_ambiente, enviar_ao_ambiente), ou do Jean com você (uma prova no navegador, com o roteiro e a resposta dele por perguntar_ao_jean). executar_fase só a marca em curso e devolve a instrução para você cumprir; marcar_fase fecha com a evidência que você colheu (a observação conta por essas ferramentas e pela resposta do Jean). Sem repositório, sem review de fase. Use quando o trabalho é publicar, conferir ou provar em homologação — nunca invente fase de executor só para ter fase.'),
                atende: z
                  .union([z.array(z.string()), z.string()])
                  .optional()
                  .describe(
                    'G.28 §3 E5 — quais critérios (os `Cn` da SPEC desta atividade) esta fase deixa OBSERVÁVEL, ex.: ["C1", "C3"]. [] é "nada" (o texto "nada" também vale) — só para fase de infraestrutura, cujo porquê vai na `instrucao`. Obrigatório quando a SPEC tem critérios numerados, EXCETO em fase de documentação, `so_comentario` ou de AMBIENTE (sem executor), que podem omitir o campo (vale []). Recusa citar um que não existe; critério sem fase nenhuma só AVISA.'
                  ),
                comoProvar: z
                  .string()
                  .optional()
                  .describe('G.29 — como a QA prova o que esta fase entrega (passos que não dependem de ler o código). Vai para o plano.json e para a fase; escreva quando a fase deixa observável um critério de tela ou API.'),
                padroes: z
                  .array(z.string())
                  .optional()
                  .describe(`G.29 melhorias por agente, bloco 1 — as convenções do projeto que ESTA fase segue, cada uma com a fonte ("CLAUDE.md: todo comando novo entra na linha de uso", "como bin/tarefa.js faz com o comando prazo: caso de CLI em testar.mjs"), até ${TETOS_DOS_AGENTES.padroesPorFase} itens de ${TETOS_DOS_AGENTES.padrao} caracteres. Obrigatório (não vazio) em fase de código de atividade de desenvolvimento quando o repositório da fase tem CLAUDE.md ou uma .IA com conteúdo, salvo documentação, so_comentario e ambiente; "nenhum: <porquê>" é aceito e fica registrado. O dev lê, o techlead cobra.`),
                medicao: z.boolean().optional().describe('Avaliação de 30/10 (C2): fase de MEDIÇÃO — o dev SÓ roda o comando do campo "teste" (a suíte inteira que o review não rodou, uma contagem) e relata; não muda código (julgar_fase recusa o ok com arquivo tocado). Aceita DEPOIS da rodada de correção do review, não conta como rodada nem no teto de fases de código, dispensa atende e padroes; a publicação pendente passa a depender dela. O "teste" leva o comando entre crases: é a medida que fica em testeDaFase.')
              })
            )
            .min(1),
          motivo: z
            .string()
            .describe(
              `Por que isto é o MESMO objetivo da atividade (e não outra atividade), e o que no teste da fase anterior revelou a necessidade — até ${LIMITE_MOTIVO_FASE} caracteres. Vai para o PLAN.md — é o critério da §6.4 ficando escrito, curto.`
            ),
          depois_da: z
            .number()
            .int()
            .min(1)
            .optional()
            .describe(
              'Número da fase depois da qual esta entra. Sem isto, entra no fim. Só é aceito se nada que já rodou vier adiante — a fase nova nunca se mete antes do que já aconteceu.'
            ),
          origem: z
            .enum(['triagem', 'review', 'techlead'])
            .optional()
            .describe('G.29 — de onde a fase vem: "triagem" (você, respondendo ao techlead; é o padrão na triagem) ou "review" (correção do review final, no fechamento; é o padrão em "revisao"). Depois do review final só a fase com origem review é aceita (além de documentação e so_comentario). "techlead" (decisão 8 do Jean) é SÓ da perna do techlead — correção pequena dentro dos limites que a ferramenta mede; é o padrão dele.'),
          achados: z
            .array(z.string())
            .optional()
            .describe('G.29 — ids a-N da fila de achados (fases/achados.jsonl) que esta(s) fase(s) resolve(m); o destino deles passa a ser fase:N.')
        },
        async ({ fases: fasesPedidas, motivo, depois_da, origem, achados }) => {
          // 14/11 (ponto 5 da avaliação da semana): a fase de correção que atende um critério já descrito herda o `comoProvar` e o
          // `repositorio` da fase que já o atende (ou deduz o repositório dos arquivos citados). Eram 26 + 7 recusas da Arquiteta na semana
          // de 09/11, por campo que o plano já tinha. A resposta diz o que foi herdado.
          const herdadas = completarFasesDeCorrecao(fasesPedidas, atividades.obterAtiva(), opts.projeto.repositorios ?? [])
          const fases = herdadas.fases
          // Decisão do Jean (2026-10-22, ver `REVIEW_POR_FASE`): depois da fase de teste, achado não vira fase.
          // Exceção (2026-10-24): a etapa DOCUMENTAR vem DEPOIS do review final por desenho (item 5 da metodologia),
          // e a única forma de executá-la é uma fase de documentação — recusá-la deixava a Arquiteta sem como
          // documentar (um parágrafo de documentação virou cinco atividades em 24/10). Passa só quando TODAS as
          // fases novas são `documentacao: true`; qualquer fase de código junto continua recusada, com o texto de sempre.
          // Mesma exceção (2026-10-24) para o achado do review final que é SÓ comentário no código que a própria atividade
          // mudou: uma fase `so_comentario`, conferida por máquina ao fechar (`conferirSoComentario`), sem novo review.
          // Antes, corrigir um comentário que dizia "fase 1 desta atividade" gerou uma atividade inteira (gate, review, merge).
          // Avaliação de 30/10 (C2): a fase de MEDIÇÃO (`medicao: true`) entra na mesma exceção — não é código, não é correção, não invalida o review.
          const soDocumentacao = fases.length > 0 && fases.every((f) => f.documentacao === true || f.so_comentario === true || f.medicao === true)
          // G.29 (regras §5, "ajuste do 1c"): depois do review final, a fase de correção com `origem: review` é ACEITA — o que está no
          // escopo da SPEC vira fase, sem gate e sem atividade nova (o que está fora é pendência). O padrão da origem sai do estado:
          // `revisao`/`aguardando-merge` = review; a perna de triagem da Arquiteta = triagem. Atividade do fluxo antigo (sem origem
          // dita, em `executando`) continua recusando, com o texto de sempre.
          const ativaAntes = atividades.obterAtiva()
          const perna = papelDaPerna()
          const origemEfetiva: 'triagem' | 'review' | 'techlead' | undefined =
            origem ?? (perna.papel === 'techlead' ? 'techlead' : ativaAntes?.estado === 'revisao' || ativaAntes?.estado === 'aguardando-merge' ? 'review' : perna.papel === 'arquiteta' && perna.momento === 'triagem' ? 'triagem' : undefined)
          // Decisão 8 do Jean (G29): a origem "techlead" é do techlead e o techlead só tem essa — as duas pontas da mesma regra.
          if (origem === 'techlead' && perna.papel !== 'techlead') {
            return erro('origem "techlead" é da perna do techlead (correção pequena dentro do escopo, com os limites que esta ferramenta mede). Você, arquiteta, acrescenta com origem "triagem" (na triagem) ou "review" (no fechamento).')
          }
          if (perna.papel === 'techlead' && origem && origem !== 'techlead') {
            return erro(`o techlead acrescenta fase só com origem "techlead" (veio "${origem}"): "triagem" e "review" são da arquiteta. Fora dos limites da correção do techlead, o caminho é pedir_triagem.`)
          }
          // 07/11 (REIN, aceite da 6.2): a fase de ambiente acrescentada passa pela mesma guarda dos comandos de servidor.
          {
            const proximo = Math.max(0, ...(ativaAntes?.fases ?? []).map((f) => f.numero)) + 1
            const doServidor = await recusaDosComandosDeAmbienteDoPlano(fases, proximo, ativaAntes?.fases ?? [])
            if (doServidor) return erro(`fase não acrescentada:\n${doServidor}`)
          }
          // G29 melhorias por agente, item 13 (c): UMA rodada de correção por review. Depois do 2º review final (`LIMITE_DE_REVIEWS_FINAIS`) a
          // fase com origem "review" não existe: o 2º final já leu a correção, e o que ele apontou vira pendência ou pergunta ao Jean. A
          // correção do techlead (origem techlead), a fase só de comentário e `documentar` seguem livres.
          // PENDENCIAS-V2 item 13 (28/10): na atividade com agentes há UM review final e UMA rodada de correção — a rodada já rodou quando uma
          // fase de correção (origem review, de código) está ok ou a conferência (`conferir_correcao`) foi gravada; daí em diante o que sobrou
          // é pendência ou pergunta ao Jean. Na atividade legada vale a conta de finais de antes (`LIMITE_DE_REVIEWS_FINAIS_LEGADO`).
          const rodadaDeCorrecaoJaRodou = rodadaDeCorrecaoDoReviewJaRodou(ativaAntes)
          if (origemEfetiva === 'review' && !soDocumentacao && rodadaDeCorrecaoJaRodou) {
            return erro(
              `uma rodada de correção por review; o resto é pendência: ${ativaAntes?.agente ? 'a correção do review final já rodou (e a Arquiteta a confere com conferir_correcao, sem segundo revisor)' : `o 2º review final já leu a correção (${ativaAntes?.totalReviewsFinais} finais rodaram, o limite é ${limiteDeReviewsFinais(ativaAntes)}) e não há terceiro`}. ` +
                'O que sobrou vira registrar_pendencias (o que fica para depois) ou uma pergunta ao Jean (perguntar_ao_jean). Achado de documentação vira nota em para_documentar; comentário em código, fase so_comentario.'
            )
          }
          if (ativaAntes?.primeiroReviewFinalEm && !soDocumentacao && !origemEfetiva) {
            return erro(
              'Depois do review final, achado não vira fase (decisão do Jean, 2026-10-22). Os achados ficam no REVIEW.md; antes de documentar, pergunte ao Jean numa pergunta só se eles viram uma atividade nova AGORA ou DEPOIS — nos dois casos é registrar_sub_atividade com a lista inteira, vinculada a esta. Esta atividade segue para documentar e concluir.'
            )
          }
          // G.25 §12 item 3 — teto/piso de verdade, no handler (ver
          // `validarTetos`). `fases` é ARRAY: cada item passa pela mesma
          // checagem, e a mensagem cita a posição para a arquiteta saber
          // qual das fases errou.
          for (const [i, fase] of fases.entries()) {
            const dosPadroes = problemaDosPadroes(validarTetos, fase.padroes, `fases[${i}]`)
            if (dosPadroes) return erro(dosPadroes)
            const problemaFase = validarTetos(
              { instrucao: fase.instrucao, teste: fase.teste },
              {
                instrucao: [
                  10,
                  LIMITE_INSTRUCAO_FASE,
                  'curta demais — o QUE fazer e COMO entregar.',
                  'a instrução é o QUE fazer e COMO entregar, não uma explicação — corte para o essencial, e o porquê vai em "motivo".'
                ],
                teste: [
                  10,
                  LIMITE_TESTE_FASE,
                  'curto demais — como saber que a fase passou?',
                  'o teste é o comando (entre crases) e o critério de passou/falhou, não prosa — resuma.'
                ]
              }
            )
            if (problemaFase) return erro(`fases[${i}].${problemaFase}`)
          }
          const problemaMotivo = validarTetos(
            { motivo },
            {
              motivo: [
                10,
                LIMITE_MOTIVO_FASE,
                'diga por que isto é o mesmo objetivo — não é "nada" ou uma palavra só.',
                'diga em uma ou duas frases por que é o mesmo objetivo — não é uma redação sobre o achado.'
              ]
            }
          )
          if (problemaMotivo) return erro(problemaMotivo)
          const proibidas = [...problemasDoPlano(fases), ...fasesDeAmbienteComLogin(fases)]
          if (proibidas.length) return erro(`fase recusada, nada foi acrescentado:\n${proibidas.map((p) => `- ${p}`).join('\n')}`)
          // 15/11 (rodada 4 da REIN, item 3): fase que só roda a suíte inteira é recusada — a plataforma já a mede (`suite-medida`).
          const soSuite = recusaDeFaseSoDeSuite(
            fases,
            ativaAntes ? suiteDaPlataformaCobre({ fases: ativaAntes.fases, suitesMedidas: ativaAntes.suitesMedidas ?? [] }) : false,
            (repositorio) => temSuiteNoRepositorio(opts, atividades, repositorio)
          )
          if (soSuite) return erro(soSuite)
          // 16/11 (rodada 8 da REIN, item 4): a fase de código de API que o review ou a triagem acrescenta leva a linha `ensaio:`/`depois:`, como a do plano.
          if (origemEfetiva === 'review' || origemEfetiva === 'triagem') {
            const specDoEnsaio = lerSpec(ativaAntes?.pasta ?? '')
            const semEnsaio = fasesNovasDeApiSemEnsaio(fases, specDoEnsaio.ok ? specDoEnsaio.valor : null, coberturaDoAmbienteDe(opts), Math.max(0, ...(ativaAntes?.fases ?? []).map((f) => f.numero)) + 1)
            if (semEnsaio.length) return erro(`fase recusada, nada foi acrescentado:\n${semEnsaio.map((p) => `- ${p}`).join('\n')}`)
          }
          // Decisão 9 do Jean (G29): fase cujo alvo é só documentação não existe — nem a do techlead, nem a da triagem, nem a do review. A
          // Arquiteta a faz no fechamento com `documentar`. (O techlead passa pelos limites (a)-(e) abaixo, que já recusam documento. `so_comentario`, comentário em CÓDIGO, continua fase; a atividade de tipo
          // `documentacao` também.) Antes desta regra a etapa "documentar" era uma fase `documentacao: true` depois do review final.
          if (fluxoComAgentes() && perna.papel !== 'techlead' && ativaAntes?.tipo !== 'documentacao') {
            // C2: a fase de medição não cita arquivo de código (só roda um comando) — a régua de "só documento" não é dela.
            const soDoc = recusaDeFasesSoDeDocumentacao(fases.filter((f) => f.medicao !== true), arquivosCitados)
            if (soDoc) return erro(`fase recusada, nada foi acrescentado:\n${soDoc}`)
          }
          // Decisão 8 do Jean (G29): a correção pequena do techlead, com os limites MEDIDOS aqui (critério já aprovado, arquivos já tocados
          // ou os testes deles, instrução curta, motivo, teto de 3). Fora deles a recusa diz qual estourou e manda pedir_triagem.
          let fasesParaGravar = fases
          let notaDoTechlead = ''
          if (perna.papel === 'techlead' && ativaAntes) {
            const tocados = arquivosTocadosPelaAtividade(ativaAntes.pasta, ativaAntes.fases, arquivosCitados)
            const dosLimites = problemaDaCorrecaoDoTechlead({
              fases,
              motivo,
              criterios: (ativaAntes.criterios ?? []).map((c) => c.id),
              jaAbertas: ativaAntes.correcoesDoTechlead ?? 0,
              tocados,
              citados: arquivosCitados
            })
            if (dosLimites) return erro(`correção do techlead recusada, nada foi acrescentado:\n${dosLimites}`)
            // `depende`: as fases ok que tocaram os mesmos arquivos (a correção conserta o que elas fizeram e não pode rodar antes).
            const fasesOk = ativaAntes.fases.filter((f) => f.estado === 'ok').map((f) => ({ numero: f.numero, tocados: [...(f.arquivosTocados ?? []), ...arquivosCitados(f.instrucao)] }))
            fasesParaGravar = fases.map((f) => ({ ...f, depende: [...new Set([...(f.depende ?? []), ...fasesQueTocaramOsMesmosArquivos(arquivosCitados(f.instrucao), fasesOk)])].sort((x, y) => x - y) }))
            notaDoTechlead = `Correção do techlead (decisão 8 do Jean): ${fases.length} fase(s), ${(ativaAntes.correcoesDoTechlead ?? 0) + fases.length} de ${TETO_DE_CORRECOES_DO_TECHLEAD} por atividade; sem triagem e sem gate, e não conta no checkpoint de replanejamento. Rode executar_fase nela.`
          }
          // PENDENCIAS-V2 item 5: a fase de correção que atende critério de tela/API também diz como a QA prova — com a rota e o login. Não vale
          // para a correção do techlead (pequena, dentro de fase que já tem o roteiro) nem para fase só de documentação/comentário.
          let avisosDoPreview: string[] = []
          if (perna.papel !== 'techlead' && ativaAntes && !soDocumentacao) {
            const specDaAtiva = lerSpec(ativaAntes.pasta)
            if (specDaAtiva.ok && specDaAtiva.valor) {
              const proximo = Math.max(0, ...ativaAntes.fases.map((f) => f.numero)) + 1
              const temPreview = projetoTemPreview(opts, ativaAntes.pasta)
              const semComoProvar = problemasDeComoProvar(fases, specDaAtiva.valor, { logins: [...loginsDaFicha(), ...(temPreview ? [LOGIN_DO_PREVIEW] : [])], numeroInicial: proximo })
              if (semComoProvar.length) return erro(`fase recusada, nada foi acrescentado:\n${semComoProvar.map((p) => `- ${p}`).join('\n')}`)
              const depoisMalFeito = problemasDeLinhaDepois(fases, proximo)
              if (depoisMalFeito.length) return erro(`fase recusada, nada foi acrescentado:\n${depoisMalFeito.map((p) => `- ${p}`).join('\n')}`)
              // PENDENCIAS-V2 D1 (rodada 0): a fase de correção de tela que manda o login da ficha numa atividade com preview — aviso.
              avisosDoPreview = avisosDeLoginDaFichaNoPreview(fases, specDaAtiva.valor, { temPreview, logins: loginsDaFicha(), numeroInicial: proximo })
            }
          }
          // PENDENCIAS-V2 item 6: o comando que o CLAUDE.md exige para o tipo de arquivo que a fase toca precisa estar nos `padroes` (aviso).
          const avisosDoClaudeMd = ativaAntes ? avisosDePadroesExigidosPeloClaudeMd(fases, lerClaudeMdDoRepositorio, arquivosCitados, Math.max(0, ...ativaAntes.fases.map((f) => f.numero)) + 1) : []
          // Os achados citados precisam existir na fila — antes de acrescentar, para a recusa não deixar fase solta.
          const naFila = new Set(ativaAntes ? listarAchados(ativaAntes.pasta).map((x) => x.id) : [])
          const inexistentes = (achados ?? []).filter((id) => !naFila.has(id))
          if (ativaAntes && inexistentes.length) return erro(`achados: ${inexistentes.join(', ')} não existe(m) em fases/achados.jsonl (existem: ${[...naFila].join(', ') || 'nenhum'}).`)
          const antes = new Set((ativaAntes?.fases ?? []).map((f) => f.numero))
          const r = atividades.acrescentarFases(fasesParaGravar.map((f) => ({ ...f, ...(origemEfetiva ? { origem: origemEfetiva } : {}) })), motivo, depois_da)
          if (!r.ok) return erro(r.mensagem)
          const depois = atividades.obterAtiva()
          const novos = (depois?.fases ?? []).filter((f) => !antes.has(f.numero)).map((f) => f.numero)
          // Item 12: as fases novas entram na conta do paralelismo (grupos sem arquivo citado em comum), no atividade.json e no plano.json.
          let notaDoParalelo = ''
          if (depois) {
            // Item 14: em multi-repositório o grupo é por repositórios distintos (ver definir_fases); no mesmo repositório, por arquivo citado.
            const calculado = ehMultiRepo(opts.projeto)
              ? { grupos: gruposEntreRepositorios(depois.fases.map((f) => ({ numero: f.numero, depende: f.depende, estado: f.estado, tipo: f.tipo, documentacao: f.documentacao, so_comentario: f.so_comentario, repositorio: f.repositorio }))), avisos: [] as string[] }
              : paralelizavelDoPlano(depois.fases.map((f) => ({ numero: f.numero, instrucao: f.instrucao, depende: f.depende, estado: f.estado, tipo: f.tipo, documentacao: f.documentacao, so_comentario: f.so_comentario, repositorio: f.repositorio })), arquivosCitados, novos)
            atividades.gravarParalelizavel(calculado.grupos)
            const porque = ehMultiRepo(opts.projeto) ? 'repositórios distintos e sem dependência entre si' : 'sem arquivo citado em comum e sem dependência entre si'
            notaDoParalelo =
              (calculado.grupos.length ? `\ngrupos que podem rodar juntos: ${textoDosGrupos(calculado.grupos)} (${porque}).` : '') +
              (calculado.avisos.length ? `\n${calculado.avisos.map((x) => `⚠ ${x}`).join('\n')}` : '')
          }
          // plano.json acompanha o atividade.json (as fases novas, com a origem que o estado gravou).
          const depoisDoParalelo = atividades.obterAtiva()
          const avisoDoPlanoJson = depoisDoParalelo ? acrescentarAoPlanoJson(depoisDoParalelo, novos) : ''
          for (const id of achados ?? []) if (ativaAntes) marcarDestinoDoAchado(ativaAntes.pasta, id, `fase:${novos[0]}`)
          // Correção do review final: o final que já rodou não viu o código novo, e o concluir fica segurado até um final novo.
          // Documentação e só-comentário não invalidam (são conferidas por outro caminho e nunca pediram um final novo).
          let notaDoFinal = ''
          if (ativaAntes?.primeiroReviewFinalEm && origemEfetiva === 'review' && !soDocumentacao && novos.length) {
            if (atividades.segurarConclusaoAteNovoFinal(novos[0], `fase de correção ${novos[0]} do review final: o código mudou depois dele`)) {
              // Item 13 da PENDENCIAS-V2: com agentes, quem confere a correção é a própria Arquiteta (`conferir_correcao`), não um 2º revisor.
              notaDoFinal = ativaAntes.agente
                ? ` O review final que já tinha rodado deixou de valer: depois da fase, o techlead entrega de novo e VOCÊ confere a correção com conferir_correcao (fases: [${novos.join(', ')}]) — lê o diff dela e a verificação mecânica, dá baixa nos achados que ela resolveu; concluir_atividade recusa até lá. Não chame revisar_mudanca de novo (um review final por atividade). É a ÚNICA rodada de correção: o que a correção não resolver vira pendência (registrar_pendencias) ou pergunta ao Jean.`
                : ' O review final que já tinha rodado deixou de valer: depois da fase, o techlead entrega de novo e o fechamento roda o review final outra vez (concluir_atividade recusa até lá). É a ÚNICA rodada de correção por review: o 2º final é o último, e o que ele ainda achar vira pendência (registrar_pendencias) ou pergunta ao Jean.'
            }
          }
          if (notaDoTechlead && novos.length) opts.emitir({ event: 'correcao-do-techlead', fases: novos, motivo: motivo.slice(0, TETOS_DOS_AGENTES.motivoDaCorrecao), restantes: Math.max(0, TETO_DE_CORRECOES_DO_TECHLEAD - (depois?.correcoesDoTechlead ?? 0)) })
          // K: o critério de documentação não entra no "sem fase" (é do `documentar`, no fechamento).
          const specParaK = ativaAntes ? lerSpec(ativaAntes.pasta) : null
          const mensagemDaFase = ajustarAvisoDeCriteriosSemFase(r.mensagem, criteriosDeDocumentacao(specParaK?.ok ? specParaK.valor : null))
          return texto(`${mensagemDaFase}${herdadas.notas.length ? `\n\nHerdado: ${herdadas.notas.join('; ')}.` : ''}${notaDoFinal}${notaDoTechlead ? `\n\n${notaDoTechlead}` : ''}${notaDoParalelo}${avisosDoClaudeMd.length ? `\n${avisosDoClaudeMd.map((x) => `⚠ ${x}`).join('\n')}` : ''}${avisosDoPreview.length ? `\n${avisosDoPreview.map((x) => `⚠ ${x}`).join('\n')}` : ''}${avisoDoPlanoJson ? `\n${avisoDoPlanoJson}` : ''}`)
        }
      ),

      tool(
        'registrar_sub_atividade',
        'Registra um achado que serve a OUTRO objetivo como atividade nova, VINCULADA a esta (docs/G8 §6.4) — vale tanto para achado do code-review quanto para achado no teste de uma fase. É também o destino dos achados do review FINAL (decisão do Jean, 2026-10-22): todos eles, com arquivo:linha, numa atividade só — depois de UMA pergunta ao Jean, agora ou depois. Sem atividade em curso, serve para o "anota para depois": ela nasce registrada, sem atividade de origem. Ela nasce com pasta, SPEC e o vínculo dos dois lados, mas NÃO começa: a trava de uma atividade ativa por projeto continua valendo, e a atividade em curso não é sequestrada para caber o que apareceu. Fica no registro de dívida do projeto até alguém assumir. Se o achado serve ao MESMO objetivo desta atividade, é acrescentar_fase.',
        {
          titulo: z
            .string()
            .min(3)
            .describe('Título curto da atividade nova — o slug da pasta sai daqui, capriche.'),
          objetivo: z
            .string()
            .min(10)
            .describe('O que se busca com ela e por quê — o objetivo, não o como.'),
          motivo: z
            .string()
            .min(10)
            .describe(
              'Por que isto é OUTRO objetivo, e não uma fase desta atividade — e onde o achado apareceu. Vai para a SPEC dela e para o histórico daqui.'
            ),
          entrega_o_pedido: z
            .boolean()
            .describe(
              'Sem ESTA atividade, o que o Jean pediu não existe? `true` quando você decompôs o pedido dele e esta é a parte que entrega o resultado que ele nomeou — a atual é o caminho até aqui. `false` para tudo que apareceu no caminho: achado de review, dívida, melhoria adjacente, ideia adjacente. Não é sobre tamanho nem sobre ordem: é sobre se ele reconheceria o pedido dele como atendido sem isto. Item 1 do seu contrato.'
            )
        },
        async ({ titulo, objetivo, motivo, entrega_o_pedido }) => {
          // Bloco 6: se a atividade de origem deixou branch que o Jean ainda mergeia, a filha leva a sugestão de `partir_de`.
          const origem = atividades.obterAtiva()
          const sugerido = origem ? branchesSemMergeNaBase(opts, origem) : {}
          const r = atividades.registrarSubAtividade(titulo, objetivo, motivo, entrega_o_pedido, sugerido)
          return r.ok ? texto(`${r.mensagem}${Object.keys(sugerido).length ? textoDoPartirDeSugerido(sugerido) : ''}`) : erro(r.mensagem)
        }
      ),

      tool(
        'assumir_atividade',
        'Começa uma atividade que estava REGISTRADA esperando a vez (nasceu de um achado de outra), levando-a de "registrada" para "spec". Recusa se ainda houver atividade ativa neste projeto — uma de cada vez, sempre.',
        {
          slug: z
            .string()
            .min(3)
            .describe(
              'O slug da pasta da atividade registrada, como veio de registrar_sub_atividade.'
            ),
          tipo: z
            .enum(TIPOS_ATIVIDADE as [string, ...string[]])
            .describe('O tipo dela, como em iniciar_atividade: decide o caminho.'),
          porte: z
            .enum(PORTES_ATIVIDADE as [string, ...string[]])
            .describe('O porte dela, como em iniciar_atividade.'),
          partir_de: partirDeSchema
        },
        async ({ slug, tipo, porte, partir_de }) => {
          // Bloco 6: igual a iniciar_atividade — conferido antes de assumir, para a ref que não existe não deixar a atividade pela metade.
          const partirDe = validarPartirDe(opts, partir_de)
          if (!partirDe.ok) return erro(partirDe.mensagem)
          // Remédio do aviso de `avisoDoPartirDeSugerido`: a atividade já foi assumida, ainda está na SPEC e nenhuma branch nasceu —
          // assumir de novo com `partir_de` só registra a origem e põe o clone nela, em vez de recusar por "já há uma ativa".
          const jaAssumida = atividades.obterAtiva()
          if (jaAssumida && jaAssumida.slug === slug && jaAssumida.estado === 'spec' && !jaAssumida.branch && !jaAssumida.branches && Object.keys(partirDe.mapa).length) {
            atividades.gravarPartirDe(partirDe.mapa)
            return texto(`A atividade "${jaAssumida.titulo}" já estava assumida (spec): registrei o partir_de e a branch dela nasce dele.${blocoDosClonesAtualizados(opts, atividades.obterAtiva() ?? undefined)}\n\nRefaça no discovery o que foi lido na base: o clone agora está na branch de origem.`)
          }
          const r = atividades.assumir(slug)
          if (r.ok) atividades.definirPerfil(tipo as (typeof TIPOS_ATIVIDADE)[number], porte as (typeof PORTES_ATIVIDADE)[number])
          if (r.ok) atividades.gravarPartirDe(partirDe.mapa)
          // G30 §3: mesma marca de `iniciar_atividade` — a registrada assumida numa rodada de teste também vira `-teste-N`.
          const marcaDeTeste = r.ok ? blocoDaMarcaDeTeste(opts, atividades) : ''
          // Mesma regra de iniciar_atividade: o discovery de uma atividade assumida também lê clones em dia.
          const assumida = r.ok ? atividades.obterAtiva() ?? undefined : undefined
          const clones = r.ok ? blocoDosClonesAtualizados(opts, assumida) : ''
          // A sub-atividade veio de uma atividade cuja branch o Jean mergeia: se ela não pediu `partir_de` para isso, lembra — e diz se a branch já está na base.
          const sugestao = r.ok && assumida && !Object.keys(partirDe.mapa).length ? avisoDoPartirDeSugerido(opts, assumida) : ''
          // 14/11 (ponto 6): os parâmetros do legado, lidos uma vez quando a atividade é assumida.
          const legado = r.ok && assumida ? await prepararLegadoDaAtividade(opts, assumida.pasta) : ''
          return r.ok ? texto(`${r.mensagem}${marcaDeTeste}\n\nTipo ${tipo}, porte ${porte}: ${gateUnico({ tipo: tipo as (typeof TIPOS_ATIVIDADE)[number], porte: porte as (typeof PORTES_ATIVIDADE)[number] }) ? 'SPEC e plano num ok só.' : 'fluxo completo, com o gate da SPEC à parte.'}${clones}${sugestao}${legado ? `\n\n${legado}` : ''}`) : erro(r.mensagem)
        }
      ),

      tool('escrever_spec', DESCRICAO_ESCREVER_SPEC, ESQUEMA_ESCREVER_SPEC, async (args) => resposta(escreverSpecEstruturada(agentes, args))),

      tool(
        'aprovar_spec',
        'Leva a SPEC ao Jean e ESPERA — o ok dele no entendimento ANTES de existir plano (docs/PLANO-GATE-SPEC.md). A chamada fica parada até ele responder. Aprovada, definir_fases passa a aceitar; devolvida, o comentário dele vai literal para o SPEC.md e você volta ao discovery, revisa a SPEC (registrar_atividade) e pede de novo — quantas vezes precisar. O objetivo e os critérios C1…Cn saem do disco (a SPEC precisa ter critérios numerados); você preenche o escopo, as decisões e o resumo do discovery. Não existe em /exec-spec nem /exec-plan (a SPEC é do Jean). Item 1 do seu contrato.' + ACRESCIMO_APROVAR_SPEC + ACRESCIMO_APROVAR_SPEC_DA_PO,
        esquemaAprovarSpec(camposDosGates),
        (args) => aprovarSpec(ganchosDosGates, args)
      ),

      tool(
        'aprovar_plano',
        'Leva o plano ao Jean e ESPERA — a chamada fica parada até ele responder, quanto tempo for preciso (pode ser horas). É a única forma de sair de "aguardando-ok". A resposta dele volta aqui: aprovada, a atividade passa a "executando"; recusada, você revisa com definir_fases e chama de novo. O que declarar no campo `decisoes`, e por que a recusa pode significar voltar ao discovery: item 3 do seu contrato. Se a SPEC veio da PO com o contrato a confirmar (projeto com vários repositórios), rode procurar_consumidores e declare o campo `contrato` completo AQUI: sem ele a chamada é recusada. Recusa também o critério de API cuja linha "ensaio: <MÉTODO> <rota> → <status>" do comoProvar não bate com uma chamada (chamar_api ou ler_legado) feita nesta atividade.',
        esquemaAprovarPlano(camposDosGates),
        async (args) => {
          const antes = atividades.obterAtiva()?.estado
          const r = await aprovarPlano(ganchosDosGates, args)
          // 15/11 (rodada 2 da REIN, item 2): plano aprovado = o ambiente começa a subir já, para o dump do banco e o build existirem na 1ª fase de código.
          const depois = atividades.obterAtiva()
          if (antes === 'aguardando-ok' && depois?.estado === 'executando' && !r.isError) preAquecerAmbienteNoOkDoPlano(opts, depois)
          return r
        }
      ),

      tool(
        'perguntar_ao_jean',
        'Faz uma pergunta ao Jean e ESPERA a resposta. Use quando faltar uma decisão que é dele — uma ambiguidade da SPEC, uma escolha de produto, uma confirmação que nenhuma evidência do repositório responde. A chamada fica parada até ele responder; se ele estiver com a Mikoshi fechada, a pergunta aparece quando ele voltar. Não use para o ok do plano (isso é aprovar_plano) nem para o que você mesma pode descobrir com observar_projeto. Ele vai ver um CARTÃO de decisão no chat — a pergunta em prosa, as "opcoes" (se você as escreveu) como botões, a "recomendacao" marcada, e um campo "outro" para ele escrever livre. G.17 §A: sempre que a dúvida tiver caminhos claros, dê as opções e recomende uma — poupa ele de digitar a resposta óbvia.' + ACRESCIMO_PERGUNTAR_AO_JEAN,
        {
          // G.25 §12 item 3 — sem `.min()` no schema (ver `validarTetos`); o
          // piso de verdade é checado no topo do handler. `opcoes`/`rotulo`/
          // `porque`/`recomendacao` ficam de fora desta etapa: são campos
          // curtos, de teto baixo por natureza (botão, legenda), fora da
          // lista de campos do G.25 §12 item 3.
          pergunta: z
            .string()
            .describe(
              'A pergunta, em português, com o contexto mínimo para ele responder sem abrir nada. Se a dúvida tiver caminhos claros, prefira descrevê-los em "opcoes" (vira botão) em vez de listá-los aqui dentro do texto.'
            ),
          opcoes: z
            .array(
              z.object({
                rotulo: z
                  .string()
                  .min(2)
                  .max(TETOS_DOS_AGENTES.rotuloDaOpcao)
                  .describe('O texto do botão — curto, ex.: "Manter compatibilidade".'),
                porque: z
                  .string()
                  .min(10)
                  .max(TETOS_DOS_AGENTES.porqueDaOpcao)
                  .describe('Por que esta é uma opção razoável — aparece como legenda do botão.')
              })
            )
            .min(2)
            .max(5)
            .optional()
            .describe(
              'G.17 §A: de 2 a 5 caminhos que ele pode escolher, cada um com "rotulo" (o botão) e "porque" (a legenda). Opcional, mas fortemente sugerido: sempre que a dúvida tiver caminhos claros, dê as opções e recomende uma em "recomendacao" — o cartão que ele vê mostra as duas coisas, e ele ainda pode escrever "outro" livre.'
            ),
          recomendacao: z
            .string()
            .min(2)
            .max(TETOS_DOS_AGENTES.rotuloDaOpcao)
            .optional()
            .describe(
              'O "rotulo" (idêntico, letra por letra) da opção de "opcoes" que você recomenda. Só faz sentido junto de "opcoes" — precisa bater com um dos rótulos, ou a chamada é recusada.'
            ),
          fraseParaOJean: campoFraseParaOJean
        },
        async ({ pergunta: perguntaDita, opcoes: opcoesDitas, recomendacao: recomendacaoDita, fraseParaOJean }) => {
          // G.25 §12 item 3 — teto/piso de verdade, no handler (ver `validarTetos`).
          const problemaFrase = problemaFraseParaOJean(fraseParaOJean)
          if (problemaFrase) return erro(problemaFrase)
          // PENDENCIAS-V3 1.2 (decisão AD, 28/10): depois da rodada de correção do review, "corrigir agora / nesta atividade" não é
          // uma opção que a plataforma aceita (`acrescentar_fase` recusa) — a pergunta só oferece o que o estado permite.
          const ativaDaPergunta = atividades.obterAtiva()
          // 11/11 (E da 7.3): prova passada ao Jean só depois dos outros caminhos (problemaDeProvaPeloJean).
          const provaPeloJean = ativaDaPergunta?.agente ? problemaDeProvaPeloJean(perguntaDita, opcoesDitas) : null
          if (provaPeloJean) return erro(provaPeloJean)
          if (ativaDaPergunta?.agente && rodadaDeCorrecaoDoReviewJaRodou(ativaDaPergunta)) {
            // Avaliação de 30/10 (C2): a fase de MEDIÇÃO (só rodar a suíte/medir, sem código) continua cabendo depois da rodada — a opção que a oferece passa.
            const ehDeMedicao = (o: { rotulo: string; porque: string }): boolean => /medi[çc][ãa]o|\bmedir\b|rodar a su[íi]te|s[óo] (?:a )?su[íi]te|pend[êe]ncia/i.test(`${o.rotulo} ${o.porque}`)
            const oferecida = (opcoesDitas ?? []).find((o) => /corrig|nova fase|acrescent|nesta atividade|mais uma fase/i.test(`${o.rotulo} ${o.porque}`) && !ehDeMedicao(o))
            if (oferecida) {
              return erro(
                `a rodada de correção do review já rodou nesta atividade: a opção "${oferecida.rotulo}" não existe (acrescentar_fase recusa fase de correção agora). ` +
                  'Ofereça só o que cabe — uma fase de MEDIÇÃO (acrescentar_fase com medicao: true: só rodar a suíte/medir, sem código), registrar como pendência (registrar_pendencias; [bloqueia] nasce atividade) ou descartar com motivo — ou nem pergunte: registre a pendência e siga para concluir_atividade. O achado fica no REVIEW.md e no histórico.'
              )
            }
          }
          // Decisão do Jean (2026-10-25), o plano estourado para e pergunta: com o checkpoint armado (o
          // `acrescentar_fase` barrou o acréscimo) a pergunta que começa com o texto fixo sai EXATAMENTE como o código
          // a monta — texto com os números do plano e as três opções —, não como a Arquiteta a digitou. A resposta
          // vira estado no atividade.json (`registrarRespostaDoCheckpointDeFases`); ela não decide por ele.
          const textoDoCheckpoint = ehPerguntaDoCheckpointDeFases(perguntaDita) || pareceCheckpointDeFases(perguntaDita) ? atividades.perguntaDoCheckpointDeFasesAtual() : null
          // Uma pergunta que IMITA a do checkpoint sem checkpoint armado (26/10: três vezes numa atividade, a Arquiteta
          // perguntou por conta própria "já foram acrescentadas N, continuar?") não vai ao Jean: a resposta dele
          // ("Continuar, com no máximo mais 3") não viraria limite nenhum, e ele ia ter de responder tudo de novo na
          // pergunta de verdade. Quem pergunta é o `acrescentar_fase`, quando passar do limite. A pergunta comum que só
          // começa parecido ("O plano aprovado tinha uma fase só, quer outra coisa?") não fala de fases acrescentadas e passa.
          if (!textoDoCheckpoint && pareceCheckpointDeFases(perguntaDita)) {
            return erro(
              'não há checkpoint de fases armado, então esta pergunta não vai ao Jean: quem pergunta sobre o tamanho do plano é o acrescentar_fase, sozinho, quando as fases acrescentadas passarem do limite — e a resposta dele só vira limite por esse caminho. Chame acrescentar_fase (a resposta diz quantas ainda cabem) e, se ela devolver a pergunta, faça-a com o texto exato que ela mandou.'
            )
          }
          const pergunta = textoDoCheckpoint ?? perguntaDita
          const opcoes = textoDoCheckpoint ? OPCOES_CHECKPOINT_FASES.map((o) => ({ ...o })) : opcoesDitas
          const recomendacao = textoDoCheckpoint ? undefined : recomendacaoDita
          const problemaPergunta = validarTetos(
            { pergunta },
            { pergunta: [10, Infinity, 'curta demais — dê o contexto mínimo para ele responder sem abrir nada.'] }
          )
          if (problemaPergunta) return erro(problemaPergunta)
          // G.17 §A: a recomendação PRECISA apontar para um rótulo de verdade —
          // sem isto o cartão marcaria "recomendada" uma opção que não existe,
          // e o Jean veria um botão em destaque que não bate com texto nenhum.
          if (recomendacao !== undefined) {
            const rotulos = (opcoes ?? []).map((o) => o.rotulo)
            if (!rotulos.includes(recomendacao)) {
              return erro(
                `"recomendacao" precisa ser igual, letra por letra, ao "rotulo" de uma das "opcoes" — recebi "${recomendacao}" e ${rotulos.length ? `os rótulos são: ${rotulos.join(', ')}` : 'você não mandou "opcoes" nenhuma'}. Corrija e chame de novo.`
              )
            }
          }
          // BC (1.28): pergunta que pede uma AÇÃO do Jean no servidor com botão no imperativo ("Faça o reload") — o clique não roda
          // nada e a Arquiteta seguiu como se estivesse feito (19:18 da prova da P2b). O botão é confirmação no passado, ou a ação
          // vai pelo cartão "faça você" de executar_no_ambiente (do techlead), que já mede depois.
          if (!textoDoCheckpoint && PERGUNTA_DE_ACAO_NO_SERVIDOR.test(pergunta)) {
            const imperativa = (opcoes ?? []).find((o) => OPCAO_NO_IMPERATIVO.test(o.rotulo.trim()))
            if (imperativa) {
              return erro(
                `a opção "${imperativa.rotulo}" está no imperativo, e a pergunta pede uma ação do Jean no servidor: o clique não roda nada, e a atividade seguiria como se estivesse feito (foi assim com o reload do php-fpm em 29/10). ` +
                  `Ofereça a confirmação no PASSADO — "Rodei" (ele rodou e a atividade confere) e "Ainda não" (a atividade espera) — ou, melhor, deixe o techlead pedir pelo executar_no_ambiente com o comando exato: sudo/systemctl viram o cartão "faça você" com esses dois botões e a conferência em seguida. ` +
                  `Se a pergunta é uma decisão do plano e quem faz é a atividade, não o Jean, reescreva a opção como decisão ("Sim, a atividade faz") e pergunte de novo: a recusa é da forma, e não autoriza decidir sozinha o contrário da sua recomendação.`
              )
            }
          }
          // VPN da atividade (decisão do Jean, 09/11): na atividade do preview ctrle, 6 dos 14 cartões pediram ao Jean que ligasse a
          // ReinVPN ou desligasse o timer dela (2h de espera). A VPN agora é da plataforma: as ferramentas de ambiente e o preview
          // com "vpn" ligam sozinhos, sem timer, até o fim da atividade.
          if (!textoDoCheckpoint && pedeAoJeanParaLigarAVpn(pergunta, opcoes)) {
            return erro(
              'a pergunta pede ao Jean que ligue a VPN ou mexa no timer dela, e isso não é mais dele (decisão do Jean, 09/11): numa atividade viva, consultar_ambiente, executar_no_ambiente, publicar_no_ambiente e subir_preview (com "vpn": true no preview.json) ligam a VPN do projeto sozinhos, sem desligamento automático, e ela cai no fim da atividade. ' +
                'Rode a ferramenta que precisa da VPN. Se ela não alcançar o servidor mesmo assim, o problema é de rede (a ReinVPN aceita uma conexão por vez: outra máquina com o mesmo login derruba esta) — aí pergunte isso ao Jean, com o que a ferramenta disse.'
            )
          }
          // BI (1.34, 30/10): pergunta ao Jean sobre o ESTADO do servidor ("o dist/ está atualizado?", opção "conferir no servidor —
          // você acessa") num projeto com ambiente na ficha — isso ela mede com consultar_ambiente; o Jean respondeu em 18 s mandando medir.
          if (!textoDoCheckpoint) {
            const trecho = perguntaSobreEstadoDoServidor(pergunta, opcoes)
            if (trecho) {
              let nomesDosAmbientes: string[] = []
              try {
                nomesDosAmbientes = Object.keys(lerAmbientes(opts.projeto.pasta))
              } catch {
                nomesDosAmbientes = []
              }
              if (nomesDosAmbientes.length) return erro(recusaDePerguntaSobreOServidor(trecho, nomesDosAmbientes))
            }
            // Rodada 4 da REIN (08/11): "crie uma OS de teste no site de homologação" com a opção "Criei". Quem opera a tela é a QA.
            const acaoNaTela = perguntaPedeAcaoNaTela(pergunta, fraseParaOJean, opcoes)
            if (acaoNaTela) {
              let logins: string[] = []
              try {
                logins = Object.keys(lerConfigNavegador(opts.projeto.pasta)?.logins ?? {})
              } catch {
                logins = []
              }
              if (logins.length) return erro(recusaDePerguntaDeAcaoNaTela(acaoNaTela, logins))
            }
          }
          // G.24 A4 (docs/G24-ANALISE-DE-USO-E-UX.md §3.A, "uma decisão por
          // pergunta"): duas vezes em 2026-09-12 uma mensagem empacotou três
          // decisões e o Jean respondeu só duas. Cada "?" fora de crases/aspas é
          // uma decisão pedida — mais de uma no texto livre é recusado ANTES de
          // chamar `opts.perguntar` (não gasta o turno dele). Com "opcoes", o
          // texto pode ter até um "?" A MAIS por opção (perguntas do tipo "prefere
          // X, que faz A, ou Y, que faz B?" legitimamente citam mais de uma
          // dúvida dentro das próprias opções sem serem três decisões soltas).
          const maxPerguntas = 1 + (opcoes?.length ?? 0)
          const numPerguntas = contarPerguntas(pergunta)
          if (numPerguntas > maxPerguntas) {
            return erro(
              `uma decisão por pergunta: divida em chamadas separadas de perguntar_ao_jean, a mais importante primeiro. Este texto tem ${numPerguntas} "?" fora de crases/aspas${opcoes?.length ? ` (o teto com ${opcoes.length} opções era ${maxPerguntas})` : ' (o teto sem "opcoes" é 1)'} — parece mais de uma decisão na mesma chamada.`
            )
          }
          // G.24 A4: a mesma dúvida repetida na mesma atividade — a arquiteta
          // perde o fio e pergunta de novo o que o Jean já respondeu. Comparado
          // contra o histórico GUARDADO NA ATIVIDADE (não em memória do
          // processo): sobrevive a uma reconexão no meio dela.
          const atividadeAtiva = atividades.obterAtiva()
          const respondidas = atividadeAtiva?.perguntasRespondidas ?? []
          // A pergunta do checkpoint é de ESTADO (o plano estourou de novo), não a mesma dúvida de antes: fora disto.
          const repetida = textoDoCheckpoint ? null : perguntaRepetida(pergunta, respondidas)
          if (repetida) {
            return erro(`você já tem a resposta: ${repetida.resposta}`)
          }
          const resposta = await opts.perguntar({
            tipo: 'pergunta',
            natureza: textoDoCheckpoint ? 'replanejamento' : 'pergunta',
            rotulo: textoDoCheckpoint ? 'Replanejamento · novas fases' : opcoes?.length ? 'Pergunta · com opções' : 'Pergunta',
            texto: pergunta,
            frase: fraseParaOJean,
            ...(opcoes ? { opcoes } : {}),
            ...(recomendacao ? { recomendacao } : {})
          })
          // G.29: a hora da resposta — `responder_triagem` com decisão "jean" só vale depois de uma pergunta respondida DEPOIS da triagem.
          ultimaRespostaDoJeanEm = Date.now()
          // Numa fase de ambiente em curso, o que o Jean viu (a prova no navegador) é a evidência da fase.
          if (atividades.obterAtiva()?.fases.some((f) => f.estado === 'em-curso' && f.tipo === 'ambiente')) atividades.registrarObservacao()
          if (textoDoCheckpoint) {
            const decisao = atividades.registrarRespostaDoCheckpointDeFases(resposta.texto)
            const o = `O Jean respondeu:\n\n${resposta.texto}`
            if (decisao?.resposta === 'continuar') return texto(`${o}\n\nRegistrado: o limite de fases acrescentadas subiu para ${decisao.limite}${decisao.fases !== undefined ? ` (o número que ele escreveu: mais ${decisao.fases})` : ''}. Chame acrescentar_fase de novo, com os mesmos argumentos — e não pergunte de novo até a ferramenta pedir.`)
            if (decisao) return texto(`${o}\n\nRegistrado: ${decisao.resposta === 'parar' ? 'parar aqui' : 'replanejar'}. NÃO acrescente a fase. ${decisao.resposta === 'parar' ? 'Registre o que falta com registrar_sub_atividade (uma só, com a lista inteira, vinculada a esta) e siga para fechar o que já está feito.' : 'Registre o plano novo como atividade (registrar_sub_atividade) e conclua o que já está pronto — ou cancele esta, dizendo o porquê.'}`)
            return texto(`${o}\n\nEsta resposta não é "Continuar", "Parar aqui" nem "Replanejar", então nada mudou no plano e o limite segue o mesmo. Se ela deixa claro o que ele quer, aja por ela (parar e registrar o resto, ou replanejar); para continuar acrescentando, ele precisa responder "Continuar" — refaça a pergunta do checkpoint se for o caso.`)
          }
          if (atividadeAtiva) {
            atividades.registrarPerguntaRespondida(
              normalizar(pergunta).slice(0, 120),
              truncarNaFrase(resposta.texto, 300)
            )
          }
          return texto(`O Jean respondeu:\n\n${resposta.texto}`)
        }
      ),

      tool(
        'executar_fase',
        'Roda UMA fase do plano aprovado: abre (ou retoma) a sessão do executor na pasta do projeto com a instrução da fase e o contrato do executor. Fases rodam em ordem — a anterior precisa estar concluída (marcar_fase). G.25 §8: ao voltar, esta ferramenta JÁ RODA o comando de teste da fase (o primeiro comando entre crases no campo "teste" que ela reconhecer) e devolve a saída junto com o relato — julgue em um passo, e só peça observar_projeto de novo se aquilo não bastar.' + ACRESCIMO_EXECUTAR_FASE,
        {
          numero: z.number().int().min(1).describe('Número da fase, na ordem do plano.'),
          instrucao: z
            .string()
            .min(10)
            .optional()
            .describe('Só se precisar AJUSTAR a instrução da fase — senão usa a do plano.'),
          modelo: z
            .enum(MODELOS)
            .optional()
            .describe(
              'Modelo desta fase, só para SUBIR em relação ao que a régua mecânica sugeriria (item 8 da metodologia, G.28 §3 E9) — pedir um degrau abaixo é ignorado, com aviso no retorno. O padrão é o Haiku 5.5 em toda fase (o dev executa e devolve DÚVIDA no que a instrução não diz); a 2ª tentativa sobe para Sonnet sozinha. Suba só quando a fase é escrever muito código novo de uma vez a partir de uma instrução que já fechou o desenho (sonnet).'
            ),
          resposta_ao_dev: z
            .string()
            .min(10)
            .max(TETOS_DOS_AGENTES.respostaAoDev)
            .optional()
            .describe(
              'Só quando a última volta desta fase foi DÚVIDA do dev (ou ele parou com o teste vermelho), ou depois de julgar_fase passou: false com ajuste_na_fase: a sua decisão ou o ajuste, em poucas linhas, com arquivo:linha quando houver. A MESMA sessão do dev continua com ela — sem tentativa nova, sem reler o pacote. Decisão de desenho que o plano não fechou não se responde aqui: pedir_triagem.'
            )
        },
        async ({ numero, instrucao, modelo, resposta_ao_dev }) => {
          // 08/11: a resposta à DÚVIDA do dev não abre tentativa — a fase continua em curso e a mesma sessão do dev retoma.
          const daDuvida = resposta_ao_dev !== undefined ? conferirRespostaAoDev(atividades.obterAtiva(), numero) : null
          if (daDuvida && !daDuvida.ok) return erro(daDuvida.mensagem)
          const check = daDuvida?.ok ? { ok: true, mensagem: '', fase: daDuvida.fase, atividade: daDuvida.atividade } : atividades.podeExecutarFase(numero)
          if (!check.ok || !check.fase || !check.atividade) return erro(check.mensagem)
          const retomada = daDuvida?.ok && resposta_ao_dev ? { sessionId: daDuvida.sessionId, modelo: daDuvida.modelo, resposta: resposta_ao_dev, daReprovacao: daDuvida.daReprovacao } : undefined
          // 15/11 (avaliação de 14/11, 1.1): fase de CÓDIGO com fase de ambiente em curso de que outra depende — recusa uma vez, com a explicação
          // (R5 da REIN: a prova no teste05, caminho crítico, ficou 17 min parada enquanto o `executar_fase` da Web bloqueava até o dev terminar).
          // Na segunda chamada passa: pode haver espera legítima por cartão do Jean. Só na perna do techlead e fora da resposta a uma dúvida do dev.
          if (!daDuvida && check.fase.tipo !== 'ambiente' && papelDaPerna().papel === 'techlead') {
            const chaveDaBarreira = recusaDeFaseDeCodigoComAmbienteEmCurso(check.atividade.fases, numero, false)?.chave
            const barreira = chaveDaBarreira === undefined ? null : recusaDeFaseDeCodigoComAmbienteEmCurso(check.atividade.fases, numero, barreiraDoAmbienteJaAvisou.has(`${check.atividade.slug}#${chaveDaBarreira}`))
            if (barreira) {
              barreiraDoAmbienteJaAvisou.add(`${check.atividade.slug}#${barreira.chave}`)
              return erro(barreira.mensagem)
            }
          }
          // Fase de ambiente (2026-10-22): sem executor. Fica em curso para as observações contarem nela. Dono: o TECHLEAD (a fase de ambiente é dele
          // desde o G.29; o comentário antigo dizia "volta para a Arquiteta", de antes de existir o techlead — 15/11, avaliação de 14/11, 1.6).
          if (check.fase.tipo === 'ambiente') {
            const instrucaoAmbiente = instrucao ?? check.fase.instrucao
            atividades.marcarFaseEmCurso(numero, instrucaoAmbiente)
            // BF (1.31): a receita da ficha vai no pacote da fase; BE (1.30): a publicação é UM plano — soltos valem para dois passos.
            const receita = publicacaoDaFicha(check.atividade.ambiente)
            const blocoDaReceita = receita && check.atividade.ambiente ? `\n\n${textoDaReceita(check.atividade.ambiente, receita)}` : ''
            // G4 (15/11): o comando do kit de prova já montado, com a base e a raiz da ficha.
            const blocoDoKit = await blocoDoKitNaFaseDeAmbiente(opts.projeto.pasta, check.atividade.pasta, CAMINHO_AMBIENTE_MJS)
            return texto(
              `A fase ${numero} ("${check.fase.nome}") é de AMBIENTE: não abro executor. Ela está em curso e é sua:\n\n${avisoDaFaseDeAmbienteQueAbreCaminho(numero, check.atividade.fases)}${instrucaoAmbiente.trim()}${blocoDaReceita}${blocoDoKit}\n\n` +
                `Cumpra com consultar_ambiente, publicar_no_ambiente (a publicação INTEIRA num plano e num ok só: o passo \`build\` do plano roda o build nesta VPS, na pasta do repositório, ANTES do envio — quando a receita tem build, ele é passo do plano, não fase; depois envios, \`mv\`, \`rm\` de sobras, migrate, caches, conferências), executar_no_ambiente, enviar_ao_ambiente ou testar_na_tela (a prova de tela, no navegador). Comando ou envio SOLTO (um cartão cada) vale para no máximo ${MAX_ESCRITAS_SOLTAS_POR_FASE} nesta fase — do terceiro em diante a ferramenta recusa e manda para o plano. O passo que é do Jean (sudo, systemctl, o reload do php-fpm) vai por executar_no_ambiente com o comando exato: vira o cartão "faça você" (Rodei / Ainda não), e você mede o efeito em seguida com consultar_ambiente. ` +
                `Cada uma dessas chamadas conta como observação desta fase. Depois, marcar_fase com a evidência e o teste da fase: ${check.fase.teste.trim()}`
            )
          }
          // Regra do teste (decisão do Jean, 28/10): o techlead decide o teste ANTES de a fase rodar — a recusa é reparadora e traz
          // os testes existentes da área (mapaDeTestes + git grep), que é o que ele confere para a redundância de `decidir_teste`.
          if (semTesteDecidido(check.fase)) return erro(recusaSemTesteDecidido(check.fase, testesDaAreaDaFase(check.fase), sugestaoDeDecisaoDoPlano(check.fase, pastaDaFaseDe(check.fase))))
          // 06/11 (segunda atividade teste do Laboratório): o techlead chamou executar_fase 3 e 4 no mesmo turno, e as duas rodaram
          // juntas na mesma árvore, sem isolamento. A trava de só-comentário da 3 viu o código da 4: uma volta e duas triagens.
          // Uma fase por vez aqui; duas ao mesmo tempo é o executar_fases, que isola (e recusa o que não pode ir junto).
          // Só na perna do techlead (G.29): no fluxo antigo, da Arquiteta única, duas fases em curso eram deliberadas (item 6).
          const doTechleadAqui = papelDaPerna().papel === 'techlead'
          // 14/11 (ponto 5 da avaliação da semana): só a fase em curso do MESMO repositório trava — a mistura é na mesma pasta. Das 32 recusas
          // "ainda rodando ou sem julgamento" da semana de 09/11, 21 ou mais eram a fase de OUTRO repositório de um lote paralelo, sem julgar.
          const repoDaFase = check.fase?.repositorio ?? ''
          const mesmoRepositorio = (f: Fase): boolean => (f.repositorio ?? '') === repoDaFase
          const outraEmCurso = doTechleadAqui ? check.atividade.fases.find((f) => f.numero !== numero && f.estado === 'em-curso' && f.tipo !== 'ambiente' && mesmoRepositorio(f)) : undefined
          if ((doTechleadAqui && faseRodandoAgora !== null) || outraEmCurso) {
            const qual = faseRodandoAgora ?? outraEmCurso!.numero
            return erro(`a fase ${qual} ainda está rodando ou sem julgamento${outraEmCurso ? ` no mesmo repositório (${outraEmCurso.repositorio ?? 'o projeto'})` : ''}: julgue-a primeiro (julgar_fase ${qual}) — duas na mesma pasta se misturam e a conferência de uma vê o código da outra. Para rodar fases ao mesmo tempo, use executar_fases.`)
          }
          faseRodandoAgora = numero
          let rodada: Awaited<ReturnType<typeof rodarFaseNaPasta>>
          try {
            rodada = await rodarFaseNaPasta({ fase: check.fase, atividade: check.atividade }, instrucao, modelo, [], retomada)
          } finally {
            faseRodandoAgora = null
          }
          if ('erro' in rodada) return erro(rodada.erro)
          const { r, resolvido, blocoTeste, blocoVerificacao, avisoBarrado, avisoDoTeste } = rodada
          const doTechlead = papelDaPerna().papel === 'techlead'
          // ...e, para o techlead, os padrões que o `julgar_fase` vai pedir que ele declare conferidos.
          const blocoDosPadroes = doTechlead ? blocoDePadroesParaOTechlead(numero, check.fase.padroes) : ''

          // G.29: o PACOTE da fase para o techlead — `git diff --stat`, o snapshot `fases/fase-N.diff`, o resumo do dev em
          // `fases/fase-N.resumo.md` e (item 12 do PENDENCIAS-V2) o diff inteiro desta fase. É isso que `julgar_fase` julga, e por
          // isso conta como a observação da tentativa (`contarPacoteComoObservacao`: só no papel do techlead, para o modo antigo
          // seguir exigindo `observar_projeto`).
          let blocoPacote = ''
          if (doTechlead) {
            const faseAgora = atividades.obterAtiva()?.fases.find((f) => f.numero === numero)
            let diffAgora = ''
            try {
              diffAgora = diffDoProjeto(opts, atividades.obterAtiva())
            } catch (err) {
              blocoPacote = `\n\n(não consegui medir o diff da fase ${numero}: ${String((err as Error)?.message ?? err)} — julgue com observar_projeto.)`
            }
            if (faseAgora && !blocoPacote) {
              const pacote = gravarPacoteDaFase(check.atividade, faseAgora, diffAgora, r.resultado)
              // Decisão 8: o que a fase tocou fica na fase — é com isso que a correção do techlead escolhe de que fases depende.
              if (pacote.gravou) atividades.gravarArquivosTocadosDaFase(numero, pacote.tocados)
              blocoPacote = `\n\n${pacote.texto}`
              if (pacote.gravou) contarPacoteComoObservacao(agentes)
            }
          }

          // G.25 §15 item 5 (rodada 4i, item b) — frase FIXA, não uma
          // detecção do relato (não há como saber com confiança que o
          // executor disse "já estava feito" sem reler prosa livre, e
          // inventar aqui seria a mesma mentira que a §0.3.2 proíbe):
          // sempre lembra que outras fases também podem ser marcadas
          // `ja_existia` sem gastar um executor cada, para quando o
          // relato desta fase disser isso.
          // Avaliação de 30/10 (C5): para o techlead o relato do dev volta resumido (o inteiro está em fases/fase-N.resumo.md).
          const relatoDoDev = doTechlead ? resumirRelatoDoDev(r.resultado, numero) : r.resultado
          return texto(
            `${resposta_ao_dev && respostaDispensaOTeste(resposta_ao_dev) ? 'Atenção: a resposta dispensa o teste da fase; o dev vai entregar sem rodar. O teste continua obrigatório: a linha fixa do pacote diz isso ao dev.\n\n' : ''}${avisoBarrado}${relatoDoDev}${blocoTeste}${avisoDoTeste ? `\n\n${avisoDoTeste}` : ''}${blocoVerificacao}${blocoDosPadroes}${blocoPacote}\n\n${r.impasse && ehDuvidaDoDev(r.impasse) ? `(Fase ${numero} parada com DÚVIDA do dev: responda com executar_fase ${numero} e \`resposta_ao_dev\` — não julgue esta volta; se a resposta é decisão de desenho fora do plano, pedir_triagem.)` : r.impasse ? `(Fase ${numero} em IMPASSE: registre o achado e chame pedir_triagem (fase ${numero}, bloqueia: true) com o fato e as alternativas do dev. Depois, julgar_fase passou: false grava a falha desta tentativa; a próxima só roda com a decisão da Arquiteta, e sem subir o modelo.)` : `(O relato do executor mais a saída do teste da fase — julgue em um passo com ${doTechlead ? 'julgar_fase' : 'marcar_fase'}; só observe de novo se isto não bastar.)`}${resolvido.aviso}${lembreteDoPreviewNaFase(opts, check.atividade, check.fase, 'durante')}\n\n` +
              'Se o executor relatou que o trabalho desta ou de outras fases JÁ ESTAVA feito, marque as demais com `marcar_fase` + `ja_existia: true` citando `observar_projeto` como evidência, sem executá-las.'
          )
        }
      ),

      tool(
        'executar_fases',
        'Roda VÁRIAS fases ao mesmo tempo, cada uma na sua worktree isolada (etapa 8.7c). Só aceita fases que já podem começar e que NÃO dependem umas das outras — dependência é ordem, não paralelo. Quando todas terminam, o trabalho de cada uma é fundido de volta na árvore do projeto, uma a uma; se duas colidirem, aquele merge é desfeito e o conflito volta para você como evidência. Num projeto com VÁRIOS repositórios (item 14): sem worktree — aceita só fases de repositórios DIFERENTES entre si, cada uma rodando na pasta do seu repositório, com o pacote, o teste e a verificação da fase em série; duas do mesmo repositório são recusadas. Para uma fase só, use executar_fase: é mais simples e não paga worktree.' + ACRESCIMO_EXECUTAR_FASES,
        {
          numeros: z
            .array(z.number().int().min(1))
            .min(2)
            .describe('Números das fases a rodar juntas — pelo menos duas, e independentes entre si.'),
          modelo: z
            .enum(MODELOS)
            .optional()
            .describe(
              'Só para SUBIR o modelo de TODAS as sessões deste conjunto em relação ao que a régua mecânica sugere PARA CADA FASE (item 8 da metodologia, G.28 §3 E9) — cada fase continua calculando o próprio padrão (haiku para só-documentação ou curta+um arquivo, sonnet no resto); pedir um degrau abaixo do que uma fase específica sugeriria é ignorado só para ela, com aviso no retorno.'
            )
        },
        async ({ numeros, modelo }) => {
          if (ehMultiRepo(opts.projeto)) {
            // Item 14 do PENDENCIAS-V2 (REIN 27/10: as fases 1 (Api) e 2 (Web) eram independentes e rodaram em série, 10 min). Num
            // projeto com vários repositórios NÃO há worktree a criar: cada fase roda na pasta do seu repositório, com a mesma
            // mecânica da fase em série (`rodarFaseNaPasta`: pacote do dev, teste, verificação, snapshot). A condição é que os
            // repositórios do conjunto sejam todos DIFERENTES — duas fases no mesmo repositório precisariam de worktree, e
            // worktree em projeto com vários repositórios continua não existindo (docs/PLANO-MULTI-REPO.md).
            const unicos = [...new Set(numeros)]
            if (unicos.length < 2) return erro('executar_fases é para duas ou mais; para uma só, use executar_fase')
            const conjunto: Array<{ fase: Fase; atividade: Atividade; repo: RepositorioDoProjeto }> = []
            for (const nu of unicos) {
              const check = atividades.podeExecutarFase(nu)
              if (!check.ok || !check.fase || !check.atividade) return erro(`fase ${nu}: ${check.mensagem}`)
              if (check.fase.repositorio === RAIZ_DO_PROJETO) return erro(`fase ${nu}: trabalha na pasta-raiz do projeto, que não tem git — rode com executar_fase`)
              if (check.fase.tipo === 'ambiente') return erro(`fase ${nu}: é de ambiente, sem executor — abra com executar_fase e cumpra você mesma`)
              if (check.fase.so_comentario) return erro(`fase ${nu}: é de só-comentário, e a plataforma confere o que ela mudou na árvore do projeto — rode com executar_fase`)
              // Regra do teste (28/10): cada fase do conjunto precisa do teste decidido; a recusa traz os testes da área daquela fase.
              if (semTesteDecidido(check.fase)) return erro(`fase ${nu}: ${recusaSemTesteDecidido(check.fase, testesDaAreaDaFase(check.fase), sugestaoDeDecisaoDoPlano(check.fase, pastaDaFaseDe(check.fase)))}`)
              const repo = repositorioPorNome(opts.projeto, check.fase.repositorio)
              if (!repo) return erro(`a fase ${nu} não diz em qual repositório trabalha ("${check.fase.repositorio ?? ''}") — num projeto com vários, redefina ou acrescente a fase com "repositorio"`)
              conjunto.push({ fase: check.fase, atividade: check.atividade, repo })
            }
            const numerosDoConjunto = new Set(unicos)
            for (const { fase: f } of conjunto) {
              const dentro = (f.depende ?? []).filter((d) => numerosDoConjunto.has(d))
              if (dentro.length) {
                return erro(`a fase ${f.numero} depende da(s) fase(s) ${dentro.join(', ')}, que estão neste mesmo conjunto — dependência declarada é ordem, não paralelo. Rode primeiro as de que ela depende.`)
              }
            }
            const porRepositorio = new Map<string, number[]>()
            for (const { fase: f, repo } of conjunto) porRepositorio.set(repo.nome, [...(porRepositorio.get(repo.nome) ?? []), f.numero])
            const repetidos = [...porRepositorio].filter(([, ns]) => ns.length > 1)
            if (repetidos.length) {
              return erro(
                `as fases ${repetidos.map(([nome, ns]) => `${ns.join(' e ')} (${nome})`).join('; ')} são do MESMO repositório: no mesmo repositório, worktree; em multi-repositório só repositórios distintos — e worktree num projeto com vários repositórios ainda não existe (docs/PLANO-MULTI-REPO.md). Rode essas em série com executar_fase, e junte por executar_fases só fases de repositórios diferentes.`
              )
            }

            const atividadeAtiva = conjunto[0]!.atividade
            const doTechlead = papelDaPerna().papel === 'techlead'
            // O marco do pacote (o snapshot anterior ao conjunto) é lido UMA vez, ANTES de qualquer fase rodar: medido depois, o
            // snapshot da primeira já traria o trabalho da segunda, e "o que ESTA fase tocou" sairia errado.
            const pastaFases = join(atividadeAtiva.pasta, 'fases')
            const marcoAnterior = doTechlead ? snapshotAnterior(pastaFases, unicos) : ''
            opts.emitir({ event: 'paralelo-inicio', fases: unicos, repositorios: conjunto.map((c) => c.repo.nome), base: '' })
            const rodadas = await Promise.all(
              conjunto.map((c) =>
                rodarFaseNaPasta(
                  { fase: c.fase, atividade: c.atividade },
                  undefined,
                  modelo,
                  conjunto.filter((o) => o !== c).map((o) => o.repo.nome)
                ).catch((err): { erro: string } => ({ erro: `Não consegui rodar a fase ${c.fase.numero}: ${String(err)}` }))
              )
            )

            // O pacote de cada fase: o diff do projeto medido uma vez, depois de todas; o de CADA fase é o delta contra o marco
            // anterior restrito aos caminhos do repositório dela (`nome/…`, o prefixo que `diffDoProjeto` põe num projeto multi).
            let diffAgora = ''
            let erroDoDiff = ''
            if (doTechlead) {
              try {
                diffAgora = diffDoProjeto(opts, atividades.obterAtiva())
              } catch (err) {
                erroDoDiff = String((err as Error)?.message ?? err)
              }
            }
            const relato: string[] = []
            let pacotesGravados = 0
            // Avaliação de 30/10 (C5): a resposta inteira mira `respostaDeExecutarFases` — o diff inline e o relato de cada fase encolhem com o conjunto.
            const porFase = Math.floor(TETOS_DOS_AGENTES.respostaDeExecutarFases / conjunto.length / 3)
            const tetoDoDiffInline = Math.min(TETOS_DOS_AGENTES.diffInlineNoPacote, porFase)
            const tetoDoRelato = Math.min(TETOS_DOS_AGENTES.relatoDoDevNoPacote, porFase)
            for (let i = 0; i < conjunto.length; i++) {
              const { fase: f, repo } = conjunto[i]!
              const rodada = rodadas[i]!
              if ('erro' in rodada) {
                relato.push(`**Fase ${f.numero}** (repositório ${repo.nome}) — NÃO RODOU: ${rodada.erro}`)
                continue
              }
              let blocoPacote = ''
              if (doTechlead) {
                const ativaAgora = atividades.obterAtiva()
                const faseAgora = ativaAgora?.fases.find((x) => x.numero === f.numero)
                if (erroDoDiff || !ativaAgora || !faseAgora) {
                  blocoPacote = `\n\n(não consegui medir o diff da fase ${f.numero}: ${erroDoDiff || 'a fase sumiu da atividade'} — julgue com observar_projeto.)`
                } else {
                  const prefixo = `${repo.nome}/`
                  const pacote = gravarPacoteDaFase(ativaAgora, faseAgora, diffAgora, rodada.r.resultado, { anterior: marcoAnterior, soCaminhosCom: (c) => c.startsWith(prefixo), tetoDoDiffInline })
                  if (pacote.gravou) {
                    atividades.gravarArquivosTocadosDaFase(f.numero, pacote.tocados)
                    pacotesGravados++
                  }
                  blocoPacote = `\n\n${pacote.texto}`
                }
              }
              relato.push(
                `**Fase ${f.numero}** (repositório ${repo.nome}, em \`${repo.pasta}\`) — rodou.\n\n${rodada.avisoBarrado}${doTechlead ? resumirRelatoDoDev(rodada.r.resultado, f.numero, tetoDoRelato) : rodada.r.resultado}${rodada.blocoTeste}${rodada.avisoDoTeste ? `\n\n${rodada.avisoDoTeste}` : ''}${rodada.blocoVerificacao}${doTechlead ? blocoDePadroesParaOTechlead(f.numero, f.padroes) : ''}${blocoPacote}${rodada.resolvido.aviso}`
              )
            }
            // Uma vez por conjunto: `registrarObservacao` credita TODAS as fases em curso (é a decisão do paralelo, ver o método).
            if (pacotesGravados) contarPacoteComoObservacao(agentes)
            opts.emitir({ event: 'paralelo-fim', fases: unicos, conflitos: [] })
            return texto(
              `${relato.join('\n\n---\n\n')}\n\n(Cada fase rodou na pasta do SEU repositório, sem worktree nem merge — item 14: repositórios distintos não colidem. Julgue UMA POR UMA com ${doTechlead ? 'julgar_fase' : 'marcar_fase'}: o pacote, o teste e a verificação de cada uma são só dela.)`
            )
          }
          const unicos = [...new Set(numeros)]
          if (unicos.length < 2) {
            return erro('executar_fases é para duas ou mais; para uma só, use executar_fase')
          }

          // Cada fase precisa poder começar POR SI, e a checagem é a mesma do
          // caminho serial, reusada de propósito: dois critérios para "pode
          // rodar" seria o segundo lugar que desatualiza (§0.3.2).
          const fases: Fase[] = []
          for (const nu of unicos) {
            const check = atividades.podeExecutarFase(nu)
            if (!check.ok || !check.fase) return erro(`fase ${nu}: ${check.mensagem}`)
            // Paralelo é worktree do git, e a pasta-raiz não tem git.
            if (check.fase.repositorio === RAIZ_DO_PROJETO) return erro(`fase ${nu}: trabalha na pasta-raiz do projeto, que não tem git — rode com executar_fase`)
            if (check.fase.tipo === 'ambiente') return erro(`fase ${nu}: é de ambiente, sem executor — abra com executar_fase e cumpra você mesma`)
            // O diff de antes de uma fase só-comentário é o da árvore principal; em worktree isolada ele não vale.
            if (check.fase.so_comentario) return erro(`fase ${nu}: é de só-comentário, e a plataforma confere o que ela mudou na árvore do projeto — rode com executar_fase`)
            // Regra do teste (28/10): a fase paralela também precisa do teste decidido antes de rodar.
            if (semTesteDecidido(check.fase)) return erro(`fase ${nu}: ${recusaSemTesteDecidido(check.fase, testesDaAreaDaFase(check.fase), sugestaoDeDecisaoDoPlano(check.fase, pastaDaFaseDe(check.fase)))}`)
            fases.push(check.fase)
          }
          const conjunto = new Set(unicos)
          for (const f of fases) {
            const dentro = (f.depende ?? []).filter((d) => conjunto.has(d))
            if (dentro.length) {
              return erro(
                `a fase ${f.numero} depende da(s) fase(s) ${dentro.join(', ')}, que estão neste mesmo conjunto — dependência declarada é ordem, não paralelo. Rode primeiro as de que ela depende.`
              )
            }
          }

          // Árvore suja e merge não combinam: o merge de volta falharia por um
          // motivo que nada tem a ver com o conflito entre as fases, e o
          // diagnóstico sairia errado.
          const sujo = git(opts.projeto.pasta, ['status', '--porcelain'])
          if (sujo.ok && sujo.saida) {
            // G.25 §12 item 4 (rodada 4f) — antes só dizia "resolva isso
            // antes", sem dizer COMO: o caminho é `consolidar`, não uma
            // fase inteira só para um `git commit` (alavanca 3, item 6 da
            // metodologia) — ver o mesmo parágrafo em `ponte/metodologia.md`.
            return erro(
              `a árvore do projeto tem mudança não commitada:\n${sujo.saida}\n\nParalelo funde branches, e fundir sobre árvore suja falha por motivo alheio ao trabalho. Chame consolidar com as fases já ok (ex.: "fases 1–3: domínio das etiquetas") e tente de novo — paralelo exige árvore limpa.`
            )
          }
          const cabeca = git(opts.projeto.pasta, ['rev-parse', 'HEAD'])
          if (!cabeca.ok) return erro(`não consegui ler o HEAD do projeto: ${cabeca.saida}`)

          const preparadas: Array<{ fase: Fase; pasta: string; branch: string }> = []
          for (const f of fases) {
            const pasta = pastaWorktree(opts.home, f.numero)
            const branch = `mikoshi-fase-${f.numero}`
            rmSync(pasta, { recursive: true, force: true })
            git(opts.projeto.pasta, ['worktree', 'prune'])
            const criada = git(opts.projeto.pasta, [
              'worktree',
              'add',
              '-f',
              '-B',
              branch,
              pasta,
              cabeca.saida
            ])
            if (!criada.ok) {
              for (const p of preparadas) {
                git(opts.projeto.pasta, ['worktree', 'remove', '--force', p.pasta])
              }
              return erro(`não consegui criar a worktree da fase ${f.numero}: ${criada.saida}`)
            }
            // O que da `.IA` NÃO vem no checkout precisa ser copiado: sem isto o
            // executor da fase paralela nasce cego — o mesmo defeito que já
            // mordeu no review e no benchmark, e a terceira vez é a que vira lei.
            // Na `docs/.IA` (versionada) só as partes locais faltam; na `.IA`
            // antiga da raiz, ignorada inteira pelo git, falta tudo.
            const ia = pastaIA(opts.projeto.pasta)
            const iaNaFase = join(pasta, relative(opts.projeto.pasta, ia))
            if (iaVersionada(ia)) {
              for (const parte of PARTES_LOCAIS_DA_IA)
                if (existsSync(join(ia, parte))) cpSync(join(ia, parte), join(iaNaFase, parte), { recursive: true })
            } else if (existsSync(ia)) cpSync(ia, iaNaFase, { recursive: true })
            preparadas.push({ fase: f, pasta, branch })
            atividades.marcarFaseEmCurso(f.numero, f.instrucao)
          }

          opts.emitir({ event: 'paralelo-inicio', fases: unicos, base: cabeca.saida.slice(0, 8) })

          const contratoDaFase = (n: number, p: { pasta: string }): string =>
            // A seção da fase paralela é ANEXADA aqui e só aqui: quem roda em
            // série nunca a recebe, porque para ele ela é ruído que rouba
            // atenção das regras que valem sempre. O texto continua no
            // metodologia.md — isto escolhe, não escreve.
            // Item 10 do PENDENCIAS-V2: o mesmo prefixo estável do repositório (CLAUDE.md e mapa da .IA) da fase em série — lido da
            // worktree, que é um checkout do mesmo repositório, então o texto é o mesmo e o cache do prefixo continua valendo.
            `${opts.contratoExecutor}${anexarSituacional(opts, 'executor:paralela')}${blocoDoRepositorioParaODev(p.pasta)}\n\n---\n\nEste pedido é a **fase ${n}** de uma atividade em andamento, e ela está rodando EM PARALELO com outras, na worktree ${p.pasta} — valem as regras de fase e as de fase paralela do seu contrato. ${REGRA_CONTRATO_MUDADO}`

          // Sessão NOVA para cada uma: retomar a mesma sessão do executor em
          // duas fases simultâneas seria duas conversas no mesmo histórico.
          const atividadeAtiva = atividades.obterAtiva()
          const branchBase = atividadeAtiva ? branchBaseDaAtividade(opts, atividadeAtiva) : undefined
          // G.28 §3 E9 — modelo por FASE, não por conjunto: cada worktree
          // pode ter uma instrução bem diferente das outras (uma fase de
          // README ao lado de uma fase de código), e a régua mecânica lê a
          // instrução de cada uma.
          const resolvidos = preparadas.map((p) => resolverModeloDaFase(p.fase.instrucao, tentativaParaOModelo(p.fase), modelo))
          // G.29 melhorias por agente, bloco 1: a fase paralela também leva os padrões no pedido, e a verificação do projeto roda na
          // WORKTREE dela (a base antes do dev, o "depois" antes do commit mecânico). A worktree é um checkout limpo: sem
          // `node_modules` ou `vendor`, um lint falha igual antes e depois ("já falhava") — vale mais na fase serial.
          const verificacaoDasParalelas = comandosDeTesteDaAtividade(opts, atividades, undefined, 'comandosDeVerificacao')
          const comandosDaParalela = (f: Fase): readonly string[] => (f.documentacao ? [] : verificacaoDasParalelas)
          const basesDasParalelas = new Map<number, ResultadoDeVerificacao[]>()
          if (verificacaoDasParalelas.length && atividadeAtiva) {
            await Promise.all(
              preparadas
                .filter((p) => comandosDaParalela(p.fase).length)
                .map(async (p) => {
                  const medida = await rodarVerificacoesDoProjeto(p.pasta, comandosDaParalela(p.fase))
                  basesDasParalelas.set(p.fase.numero, gravarBaseDaVerificacao(join(atividadeAtiva.pasta, 'fases'), p.fase.numero, p.fase.tentativa, medida))
                })
            )
          }
          const pedidoDaFaseParalela = (f: Fase, pastaDaWorktree: string): string => {
            // Item 4: a pasta do projeto vai junto — é o caminho absoluto que o `ambientes.json` declara e que a fase pode ter escrito como `"$PWD"`.
            // Regra do teste (28/10): na fase paralela o comando também é o do teste decidido (arquivo/caso), com o bloco do dev.
            const extrasParalela = comandosDeTesteDaAtividade(opts, atividades)
            const montagemParalela = f.testeDecidido ? comandoDoTesteDecidido(f.teste, f.testeDecidido, extrasParalela, opts.projeto.pasta) : null
            const linha = linhaDoComandoDaMaquina(extrasParalela, montagemParalela?.montado ? `\`${montagemParalela.montado}\`` : f.teste, opts.projeto.pasta)
            const base = linha ? `${f.instrucao.trimEnd()}\n\n${linha}` : f.instrucao
            // 15/11 (1.3): as mesmas checagens estáticas rápidas do pacote do dev em série.
            const extra = blocoDePadroesEVerificacaoParaODev(f.padroes, comandosDaParalela(f), checagensEstaticasRapidas(comandosDaParalela(f)), atividadeAtiva && comandosDaParalela(f).length ? testesRapidosDaFase({ home: opts.home, apelido: opts.projeto.apelido, repositorio: f.repositorio ?? '', pastaFases: join(atividadeAtiva.pasta, 'fases'), comandosDeVerificacao: comandosDaParalela(f), arquivosDeclarados: arquivosCitados(f.instrucao), mapa: mapaDeTestesDe(pastaDaWorktree), comandosDeTeste: extrasParalela, pastaDaFase: pastaDaWorktree }) : [])
            // Item 22: os trechos citados também no pedido da fase paralela do techlead (a worktree é um checkout do mesmo projeto).
            const trechos = papelDaPerna().papel === 'techlead' ? blocoDosTrechosCitados(f.instrucao, [pastaDaWorktree, opts.projeto.pasta], arquivosCitados) : ''
            const blocoDecidido = f.testeDecidido && atividadeAtiva ? blocoDoTesteDecididoParaODev(f.testeDecidido, montagemParalela?.montado ?? null, join(atividadeAtiva.pasta, 'provas')) : ''
            // 15/11 (avaliação de 14/11, 3.1): também na fase paralela, o que já foi decidido (comentários do Jean em aberto e o plano).
            const jaDecidido = papelDaPerna().papel === 'techlead' && atividadeAtiva ? blocoJaDecididoParaODev(atividadeAtiva, f, f.instrucao) : ''
            // 14/11 (ponto 5): também na fase paralela, a retentativa leva o que a anterior errou.
            const daAnterior = atividadeAtiva ? blocoDaTentativaAnterior(join(atividadeAtiva.pasta, 'fases'), f) : ''
            const daProva = papelDaPerna().papel === 'techlead' && atividadeAtiva ? blocoDaEvidenciaDaProvaParaODev(atividadeAtiva, f) : ''
            return `${extra ? `${base.trimEnd()}${extra}` : base}${trechos}${blocoDecidido}${jaDecidido}${daProva}${daAnterior}\n\n${BLOCO_DE_IMPASSE_DO_DEV}`
          }
          // 15/11 (1.2): a chamada do dev da fase paralela vira função — a volta da verificação retoma a MESMA sessão (resume) pelo mesmo caminho.
          const chamarODevDaParalela = (i: number, pedido: string, systemPrompt: string, sessao: string | null, folga = false): Promise<RespostaDoDev> => {
            const p = preparadas[i]
            return rodarExecutor(
              opts,
              pedido,
              systemPrompt,
              resolvidos[i].modelo,
              sessao,
              false,
              // Item J (28/10): a pasta da atividade também na fase paralela — o envelope recusa escrita em outra pasta de `~/atividades`.
              { cwd: p.pasta, fase: p.fase.numero, ...(p.fase.documentacao ? { liberarIA: true, basesDasAdrs: basesDasAdrs(opts, atividadeAtiva) } : {}), ...(atividadeAtiva ? { pastaDaAtividade: atividadeAtiva.pasta } : {}), valoresDoTeste: valoresParaConferir(p.fase), ...(folga ? { folgaDoVermelho: true } : {}), ...(p.fase.medicao ? { faseDeMedicao: true } : {}) },
              branchBase
            )
          }

          const sistemasParalelos: string[] = []
          const saidas = await Promise.allSettled(
            preparadas.map((p, i) => {
              // 25/10, sobras ("o executor usou o Docker do CLAUDE.md"): a linha do comando de teste da máquina também vale
              // na fase paralela — a decisão de 24/10 só tinha chegado a `executar_fase`. Só o pedido ganha a linha; a
              // instrução gravada na fase (`marcarFaseEmCurso`, acima) continua a que a Arquiteta escreveu.
              const pedido = pedidoDaFaseParalela(p.fase, p.pasta)
              const systemPrompt = contratoDaFase(p.fase.numero, p)
              // Item 19 (a parte do dev): o pacote inteiro de cada fase paralela gravado em `prompts/dev-fase-N-tT.md` antes de o dev começar.
              if (atividadeAtiva) gravarPromptDoDev(atividadeAtiva.pasta, p.fase, { modelo: resolvidos[i].modelo, pasta: p.pasta, systemPrompt, pedido })

              sistemasParalelos[i] = systemPrompt
              return chamarODevDaParalela(i, pedido, systemPrompt, null)
            })
          )

          // Commit MECÂNICO na worktree: o contrato do executor proíbe commitar
          // sem instrução, e merge precisa de commit. Quem commita aqui é a
          // ferramenta, não ele — a consolidação de verdade continua sendo da
          // arquiteta, no fim do ciclo.
          // 15/11 (1.2): a verificação DEPOIS do dev roda aqui, na worktree de cada fase e AO MESMO TEMPO (a volta ao dev de uma fase não segura as outras
          // além do que o grupo já esperaria); a falha NOVA de comando do projeto volta à MESMA sessão do dev daquela fase (até 2 voltas, só os comandos
          // que falharam), antes do commit e do merge. As exclusões são as da fase em série. O teste da fase não é rodado pelo harness neste caminho.
          const verificadas = await Promise.all(
            preparadas.map(async (p, i) => {
              const saida = saidas[i]
              const base = basesDasParalelas.get(p.fase.numero)
              if (saida.status === 'rejected' || !base || !atividadeAtiva) return null
              const pastaFases = join(atividadeAtiva.pasta, 'fases')
              const depois0 = await rodarVerificacoesDoProjeto(p.pasta, comandosDaParalela(p.fase))
              const comparada0 = fecharVerificacao(pastaFases, p.fase.numero, base, depois0, null, vermelhosAceitos(opts.home, opts.projeto.apelido, p.fase.repositorio ?? ''))
              lembrarMedidasDaVerificacao(opts.home, opts.projeto.apelido, p.fase.repositorio ?? '', depois0, atividadeAtiva.slug)
              atividades.gravarVerificacaoDaFase(p.fase.numero, comparada0.verificacao)
              // Item 1: em paralelo (worktree, checkout limpo) a base continua medida — nunca reaproveitada.
              opts.emitir({ event: 'verificacao-da-fase', numero: p.fase.numero, resultados: comparada0.resultados, antesReaproveitado: false })
              return voltasDaVerificacaoAoDev({
                numero: p.fase.numero,
                pastaDaFase: p.pasta,
                repositorio: p.fase.repositorio ?? '',
                pastaFases,
                base,
                depois: depois0,
                comparada: comparada0,
                r: saida.value,
                podeVoltar: !p.fase.medicao && !p.fase.so_comentario && !saida.value.impasse && !!saida.value.sessionId,
                chamarODev: (pedido, sessao, folga) => chamarODevDaParalela(i, pedido, sistemasParalelos[i], sessao, folga),
                modelo: resolvidos[i].modelo,
                motivo: resolvidos[i].motivo,
                antesReaproveitado: false
              })
            })
          )
          const relato: string[] = []
          const conflitos: number[] = []
          const doTechlead = papelDaPerna().papel === 'techlead'
          let pacotesGravados = 0
          // Avaliação de 30/10 (C5): a mesma dieta do conjunto multi-repositório — diff inline e relato encolhem com o número de fases.
          const porFaseParalela = Math.floor(TETOS_DOS_AGENTES.respostaDeExecutarFases / preparadas.length / 3)
          const tetoDoDiffInlineParalelo = Math.min(TETOS_DOS_AGENTES.diffInlineNoPacote, porFaseParalela)
          const tetoDoRelatoParalelo = Math.min(TETOS_DOS_AGENTES.relatoDoDevNoPacote, porFaseParalela)
          for (let i = 0; i < preparadas.length; i++) {
            const { fase, pasta, branch } = preparadas[i]
            const saida = saidas[i]
            if (saida.status === 'rejected') {
              relato.push(`**Fase ${fase.numero}** — a sessão falhou: ${String(saida.reason)}`)
              continue
            }
            // `resp` é o relato final do dev: o da primeira rodada, mais as voltas da verificação (custo e sessão já gravados pelas voltas).
            const resp = verificadas[i]?.r ?? saida.value
            atividades.somarCusto(saida.value.custoUsd)
            atividades.gravarSessionIdDaFase(fase.numero, resp.sessionId, resolvidos[i].modelo, resolvidos[i].motivo)
            if (saida.value.impasse) atividades.gravarImpasseDaFase(fase.numero, saida.value.impasse)
            // G.29 melhorias por agente, bloco 1: a verificação DEPOIS do dev (feita acima, ainda na worktree, antes do commit e do merge).
            const blocoVerificacaoParalela = verificadas[i]?.comparada.bloco ?? ''
            git(pasta, ['add', '-A'])
            // Commit vazio = a fase nao mudou NADA. Sem dizer isso, o merge
            // seguinte funde o nada com sucesso e o relatorio fica idêntico ao
            // de uma fase que entregou — foi assim que uma fase falhou em
            // silencio no primeiro eval do paralelo.
            const mudou = git(pasta, ['status', '--porcelain']).saida
            // O NOME da fase entra na mensagem (revisão de 2026-09-06): quem
            // abrir `git log --all` durante um conflito precisa entender o que
            // está vendo sem ir ao `PLAN.md`. O commit some no merge, mas é
            // exatamente durante o conflito — quando ele NÃO some — que alguém
            // vai lê-lo.
            git(pasta, [
              'commit',
              '-m',
              `fase ${fase.numero} (paralela): ${fase.nome}`,
              '--allow-empty'
            ])
            if (!mudou) {
              relato.push(
                `**Fase ${fase.numero}** — NAO MUDOU NADA no projeto (o commit da worktree saiu vazio). O merge dela nao traz nada; trate como fase que nao entregou e leia o relato abaixo antes de marcar.

${resp.resultado}`
              )
              continue
            }
            const merge = git(opts.projeto.pasta, [
              'merge',
              '--no-ff',
              '-m',
              `funde a fase ${fase.numero}`,
              branch
            ])
            if (!merge.ok) {
              const colididos = git(opts.projeto.pasta, ['diff', '--name-only', '--diff-filter=U'])
              git(opts.projeto.pasta, ['merge', '--abort'])
              conflitos.push(fase.numero)
              relato.push(
                `**Fase ${fase.numero}** — rodou, mas o merge COLIDIU e foi desfeito. Arquivos em conflito: ${colididos.saida || '(não identificados)'}. O trabalho dela está preservado na branch ${branch}.\n\n${resp.resultado}`
              )
              continue
            }
            // G.29: o pacote da fase paralela — o diff é o DELA (a branch contra a cabeça de onde saiu), medido antes da worktree sumir.
            let pacoteParalelo = ''
            if (doTechlead) {
              const d = git(opts.projeto.pasta, ['diff', `${cabeca.saida}...${branch}`])
              const ativaAgora = atividades.obterAtiva()
              const faseAgora = ativaAgora?.fases.find((f) => f.numero === fase.numero)
              if (d.ok && ativaAgora && faseAgora) {
                const pacote = gravarPacoteDaFase(ativaAgora, faseAgora, d.saida, resp.resultado, { tetoDoDiffInline: tetoDoDiffInlineParalelo })
                if (pacote.gravou) atividades.gravarArquivosTocadosDaFase(fase.numero, pacote.tocados)
                pacoteParalelo = `\n\n${pacote.texto}`
                pacotesGravados++
              }
            }
            relato.push(`**Fase ${fase.numero}** — fundida.\n\n${doTechlead ? resumirRelatoDoDev(resp.resultado, fase.numero, tetoDoRelatoParalelo) : resp.resultado}${blocoVerificacaoParalela}${pacoteParalelo}${doTechlead ? blocoDePadroesParaOTechlead(fase.numero, fase.padroes) : ''}${resolvidos[i].aviso}`)
          }
          // Uma vez por conjunto: `registrarObservacao` credita TODAS as fases em curso (é a decisão do paralelo, ver o método).
          if (pacotesGravados) contarPacoteComoObservacao(agentes)

          // A `.IA` DESCARTADA DEIXA DE SER SILENCIOSA (revisão de 2026-09-06).
          //
          // A cópia da `.IA` na worktree é de LEITURA: o que a fase escrever
          // nela morre com a worktree, de propósito — conhecimento durável quem
          // redige é a arquiteta (item 7), e duas fases paralelas produziriam
          // duas versões divergentes sem forma de conciliar.
          //
          // O que estava errado não era o descarte: era ele acontecer sem
          // ninguém saber. O contrato manda a fase dizer no resumo em vez de
          // escrever, mas contrato é prosa e prosa se esquece — e a assimetria
          // incomodava, porque no caso simétrico (o git não mostra a mudança) a
          // gente MEDE e entrega ao revisor uma linha que ele não consegue
          // omitir. Aqui confiávamos.
          //
          // `diff -rq` é barato e responde a pergunta que ninguém tinha: com que
          // frequência isto acontece. Se nunca acender, a regra estava certa e o
          // aviso sobra. Se acender sempre, a decisão está errada e o número diz.
          const escreveramNaIA: number[] = []
          for (const { pasta, fase } of preparadas) {
            // Na `docs/.IA` o que a fase escreve na parte versionada vai no diff
            // dela e passa pela revisão como código (regra 2 do PADRAO-IA); só o
            // que ela escreveu nas partes LOCAIS morre com a worktree — é isso
            // que se mede aqui. Na `.IA` antiga, a pasta inteira.
            const iaProjeto = pastaIA(opts.projeto.pasta)
            const pares = iaVersionada(iaProjeto)
              ? PARTES_LOCAIS_DA_IA.map((p) => [join(iaProjeto, p), join(pasta, relative(opts.projeto.pasta, iaProjeto), p)] as const)
              : ([[iaProjeto, join(pasta, relative(opts.projeto.pasta, iaProjeto))]] as const)
            for (const [iaOriginal, iaDaFase] of pares) {
              if (!existsSync(iaOriginal) || !existsSync(iaDaFase)) continue
              // `--no-index` compara duas pastas quaisquer, fora do controle do
              // git — que é o caso, já que a `.IA` é ignorada. Ele sai != 0
              // quando há diferença, então é a SAÍDA que interessa, não o `ok`.
              const d = git(opts.projeto.pasta, [
                'diff',
                '--no-index',
                '--name-only',
                iaOriginal,
                iaDaFase
              ])
              if (d.saida.trim() && !escreveramNaIA.includes(fase.numero)) escreveramNaIA.push(fase.numero)
            }
            const r = git(opts.projeto.pasta, ['worktree', 'remove', '--force', pasta])
            if (!r.ok) {
              opts.emitir({
                event: 'erro',
                mensagem: `a worktree da fase ${fase.numero} ficou para trás: ${r.saida}`
              })
            }
          }
          git(opts.projeto.pasta, ['worktree', 'prune'])
          opts.emitir({ event: 'paralelo-fim', fases: unicos, conflitos })

          const aviso = conflitos.length
            ? `\n\n**${conflitos.length} fase(s) colidiram no merge (${conflitos.join(', ')}).** Você declarou independentes fases que não eram. Colha o conflito como evidência e crie uma fase de RESOLUÇÃO com acrescentar_fase, com os dois lados na instrução. Se o MESMO par colidir de novo depois disso, não crie outra fase de resolução: volte ao gate, porque aí o defeito é do plano, e replanejar é decisão do Jean.`
            : ''
          const notaIA = escreveramNaIA.length
            ? `\n\n**A(s) fase(s) ${escreveramNaIA.join(', ')} escreveram na parte local da \`.IA\` da worktree (environment/, state/ ou rascunho/ — ou na \`.IA/\` antiga, fora do git), e isso foi DESCARTADO** — é o desenho (item 7: conhecimento durável quem redige é você). Mas descartado sem você saber seria perda silenciosa, então fica dito: leia o resumo delas procurando o que elas queriam registrar, e escreva você, se merecer ficar.`
            : ''

          // O CONFLITO PASSA A ALCANÇAR O JEAN JÁ NA PRIMEIRA VEZ (decisão dele,
          // 2026-09-06). O limiar de escalada continua sendo DUAS colisões do
          // mesmo par — colisão mecânica é comum e não merece um gate. O que
          // mudou é que a primeira deixou de ser invisível: ela virava uma fase
          // acrescentada indistinguível das outras na deriva.
          //
          // Vai pelo canal do aviso (item 2), que sobrevive ao app fechado e não
          // espera resposta. Quando esta regra foi escrita esse canal não
          // existia, e "voltar ao gate" era a única forma de alcançá-lo.
          if (conflitos.length) {
            const a = atividades.obterAtiva()
            opts.avisar?.({
              tipo: 'conflito',
              atividade: { titulo: a?.titulo ?? '(sem título)', slug: a?.slug ?? '' },
              texto: `As fases ${conflitos.join(' e ')} colidiram no merge — elas foram aprovadas no plano como independentes. A arquiteta vai resolver com uma fase nova; se o mesmo par colidir de novo, ela volta ao gate.`
            })
          }
          const resultado = texto(
            `${relato.join('\n\n---\n\n')}${aviso}${notaIA}\n\n(Isto é o RELATO de cada executor — colha evidência POR FASE com observar_projeto antes de marcar_fase. O git diff do conjunto inteiro não diz qual fase fez o quê.)`
          )
          // Situação `arquiteta:paralela` (item 18): revelada aqui — chegar
          // até este ponto É a prova de que fases rodaram em paralelo nesta
          // atividade. Uma vez por atividade: a segunda leva de fases
          // paralelas do mesmo trabalho não precisa reouvir a regra.
          // G.29: quem conduz as fases é o techlead, e para ele a seção é a dele (`techlead:paralela`); a Arquiteta que conduz tudo
          // (modo antigo) continua com a de sempre. `comSituacional` devolve o resultado intacto quando a chave não está no arquivo.
          // (As chaves vão por extenso nos dois ramos: `scripts/testar-situacionais.mjs` procura cada chave no texto de um `comSituacional`.)
          if (doTechlead) {
            return primeiraVez('techlead:paralela', atividadeAtiva?.slug) ? comSituacional(resultado, 'techlead:paralela') : resultado
          }
          return primeiraVez('arquiteta:paralela', atividadeAtiva?.slug)
            ? comSituacional(resultado, 'arquiteta:paralela')
            : resultado
        }
      ),

      tool(
        'estado_da_atividade',
        'Diz em que pé está o trabalho DESTE projeto, sem mudar nada: a atividade em curso, o estado dela, o checklist das fases com o que cada uma espera, quais podem começar agora (e quais podem começar JUNTAS), o custo acumulado e a pasta onde tudo mora. Também lista as sub-atividades registradas esperando a vez.',
        {},
        async () => {
          const a = atividades.obterAtiva()
          // 15/11 (rodada 2 da REIN, item 5): numa rodada de teste, a registrada nascida depois do fim do mundo não existe para a sessão.
          const posterioresDoMundo = new Set(rodadasEscondidasDaSessao(opts)?.posteriores ?? [])
          const registradas = atividades.listarRegistradas().filter((r) => !posterioresDoMundo.has(r.slug))
          // A mesma separação da conclusão, e aqui ela pesa ainda mais: esta é a
          // ferramenta pela qual toda sessão começa, inclusive a que o vigia
          // retomou. Uma sessão que nasce depois de a anterior ter fechado o
          // pré-requisito precisa saber, na primeira linha que lê, que o pedido
          // ainda não existe — senão ela olha um projeto sem atividade ativa e
          // conclui que não há nada a fazer.
          const nomear = (l: typeof registradas): string =>
            l.map((r) => `"${r.titulo}" (${r.slug})`).join(', ')
          const doPedido = registradas.filter((r) => r.origem?.entregaOPedido)
          const daFila = registradas.filter((r) => !r.origem?.entregaOPedido)
          const espera =
            (doPedido.length
              ? `\n\n⚠ ${nomear(doPedido)} está registrada como A ATIVIDADE QUE ENTREGA O PEDIDO do Jean — o que ele pediu ainda não existe. Se a vaga estiver livre, assumir_atividade é o próximo passo, não uma opção.`
              : '') +
            (daFila.length
              ? `\n\nEsperando a vez (trabalho que apareceu no caminho): ${nomear(daFila)} — assumir_atividade começa a SPEC de uma delas quando a vaga estiver livre.`
              : '')
          if (!a) {
            const vpnSemAtividade = linhaDaVpn(opts)
            return texto(
              `Nenhuma atividade em curso no "${opts.projeto.apelido}". O projeto fica em ${opts.projeto.pasta}.${resumoRepositorios(opts.projeto)}${espera}${vpnSemAtividade ? `\n\n${vpnSemAtividade}` : ''}`
            )
          }
          const { prontas, motivoDeQuemNao } = atividades.fasesProntas()
          const numerosProntos = new Set(prontas.map((f) => f.numero))
          const fases = a.fases.length
            ? a.fases
                .map((f) => {
                  const dep = f.depende?.length ? ` · depende de ${f.depende.join(', ')}` : ''
                  const pronta = numerosProntos.has(f.numero) ? ' · PRONTA' : ''
                  const presa = f.aguardaTriagem ? ' · AGUARDA TRIAGEM' : ''
                  // Regra do teste (decisão do Jean, 28/10): o teste que o techlead decidiu para a fase (`decidir_teste`) aparece no checklist;
                  // fase pendente sem decisão, na perna do techlead, lembra de decidir (a recusa de executar_fase lista os testes da área).
                  const t = f.testeDecidido
                  const teste = t
                    ? ` · teste: ${t.arquivo} · ${t.caso}${t.outros?.length ? ` +${t.outros.length} caso(s)` : ''} (${t.situacao})`
                    : f.estado === 'pendente' && papelDaPerna().papel === 'techlead' && !f.documentacao && f.tipo !== 'ambiente' && !f.so_comentario
                      ? ' · sem teste decidido: decidir_teste (ela lista os testes da área)'
                      : ''
                  return `  ${f.numero}. [${f.estado === 'ok' ? 'x' : ' '}] ${f.nome} — ${f.estado}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}${dep}${pronta}${presa}${teste}`
                })
                .join('\n')
            : '  (o plano ainda não foi definido)'
          // O que pode rodar JUNTO sai calculado daqui, e não da cabeça dela: o
          // grafo está no `atividade.json`, e derivá-lo de cabeça a cada turno é
          // onde ela erraria em silêncio — com o preço de duas sessões
          // escrevendo no mesmo arquivo (etapa 8.7c).
          // Item 12: os grupos que o PLANO mostra poderem rodar juntos (sem arquivo citado em comum, sem dependência entre si). Só as fases
          // que ainda esperam entram. Item 14 (28/10): com vários repositórios o grupo é de repositórios distintos, e `executar_fases` roda
          // cada fase na pasta do seu repositório.
          const porqueDoGrupo = ehMultiRepo(opts.projeto) ? 'repositórios distintos' : 'o plano mostra que não compartilham arquivo'
          const gruposAbertos = (a.paralelizavel ?? []).map((g) => g.filter((n) => a.fases.find((f) => f.numero === n)?.estado === 'pendente')).filter((g) => g.length >= 2)
          const linhaDosGrupos = gruposAbertos.length
            ? `\n\nGrupos que podem rodar juntos (${porqueDoGrupo}): ${textoDosGrupos(gruposAbertos)} — um grupo por chamada de executar_fases, quando todas as fases dele estiverem prontas. Grupo pronto roda junto; em série só o que o plano não agrupou.`
            : ''
          const agoraComAmbiente = linhaDeAgoraComAmbienteEmCurso(a.fases, prontas)
          const agora =
            agoraComAmbiente !== null
              ? agoraComAmbiente
              : prontas.length > 1
              ? ehMultiRepo(opts.projeto)
                ? `\n\nPodem começar agora: ${prontas.map((f) => f.numero).join(', ')} — as de repositórios distintos AO MESMO TEMPO (executar_fases); duas do mesmo repositório, uma de cada vez (executar_fase).`
                : `\n\nPodem rodar AO MESMO TEMPO agora: ${prontas.map((f) => f.numero).join(', ')} — uma chamada de executar_fases.`
              : prontas.length === 1
                ? `\n\nPode rodar agora: fase ${prontas[0].numero} (executar_fase).`
                : motivoDeQuemNao.length
                  ? `\n\nNenhuma fase pode começar: ${motivoDeQuemNao.join('; ')}.`
                  : ''
          // O custo acumulado aparece AQUI porque este e o unico lugar que ela
          // le todo turno. Gravado num campo do atividade.json que ninguem
          // abre, ele existia e nunca era lido (item 9 do contrato).
          //
          // TRÊS PARCELAS, NUNCA SÓ UMA (ver custos.ts). `custoFasesUsd` é só
          // o custo das FASES (sessões-filhas) — o custo da CONDUÇÃO, o
          // turno da própria arquiteta, não entrava em lugar nenhum que ela
          // pudesse ler, e chegou a ser mais da metade do gasto real medido
          // (US$ 16,88 de condução contra US$ 31,70 de fases). Sem
          // `custoDaConducaoUsd` (ponte antiga) mostra só as fases, como
          // sempre mostrou — nada quebra. G.25 §11: `a.custoTotalUsd` só é
          // confiável DEPOIS de `concluir_atividade`/`cancelar_atividade` —
          // aqui, no meio da atividade, o total é sempre calculado na hora.
          const conducaoUsd = opts.custoDaConducaoUsd?.() ?? null
          const totalUsd = a.custoFasesUsd + (conducaoUsd ?? 0)
          const linhaCusto =
            conducaoUsd === null
              ? `Custo ate agora: US$ ${a.custoFasesUsd.toFixed(2)} (fases)`
              : `Custo ate agora: US$ ${totalUsd.toFixed(2)} — fases US$ ${a.custoFasesUsd.toFixed(2)} + conducao ~US$ ${conducaoUsd.toFixed(2)} (estimada)`
          // 2026-10-22: a atividade que a plataforma abriu no envio, ainda sem a Arquiteta. Ela decide o que é.
          if (a.estado === 'recebida') {
            return texto(
              `A plataforma abriu a atividade \`${a.slug}\` quando o Jean enviou o pedido — ainda é só o pedido, sem SPEC:\n\n> ${a.objetivo.replace(/\n/g, '\n> ')}\n\n` +
                'Se é trabalho: iniciar_atividade (com o título e o objetivo que você redigir) ASSUME esta atividade — mesma pasta, e a tela do Jean já está nela. ' +
                'Se é só uma pergunta: responda e encerre o turno — ela fecha sozinha como respondida. Precisa perguntar algo antes de decidir: perguntar_ao_jean (a pergunta já fica nesta atividade).'
            )
          }
          // Bloco 4 (2026-10-26): ela disse "a VPN só o Jean liga" sem saber que estava ligada (21/10).
          const vpnDaAtividade = linhaDaVpn(opts)
          // G.29: quem está com a bola, a QA, a triagem, a fila de achados e as pendências — o que cada agente precisa saber
          // ao entrar na pasta, sem reler tudo. Só aparece o que existe (atividade sem agentes não ganha linha nenhuma).
          const linhasDosAgentes: string[] = []
          if (a.agente) linhasDosAgentes.push(`Com quem: ${a.agente}`)
          // qa.modelo (decisão do Jean, 28/10): na perna da QA o estado diz em que modelo ela roda (do plano; sem o campo, Sonnet).
          const modeloDaQa = papelDaPerna().papel === 'qa' && a.qa?.exigida ? ` · QA em ${a.qa.modelo ?? 'claude-haiku-5-5'}${a.qa.motivoDoModelo ? ` (${a.qa.motivoDoModelo})` : ''}` : ''
          if (a.qa) linhasDosAgentes.push(`QA: ${a.qa.exigida ? `exigida (rodada ${a.qa.rodada}; ${rodadasQueContam(a)} de ${limiteDeRodadasDaQa(a)} com defeito de código; teto total ${tetoTotalDeRodadas(a)}${a.qa.ultimoVeredito ? `; último veredito: ${a.qa.ultimoVeredito}` : ''})` : `não exigida — ${a.qa.motivo ?? ''}`}${modeloDaQa}`)
          // 14/11 (ponto 1): a reprovação que espera a causa, e o que o Jean pediu junto com a rodada extra.
          if (a.qa?.aClassificar) {
            linhasDosAgentes.push(
              `REPROVAÇÃO A CLASSIFICAR (rodada ${a.qa.aClassificar.rodada}): ${a.qa.aClassificar.criterios.map((c) => `${c.id} — a QA viu: ${(c.oQueVi ?? c.porque ?? '?').slice(0, 200)}`).join(' · ')}. Nada roda antes de classificar_reprovacao: investigue (qa.json, provas/, ler_diff_da_fase, consultar_ambiente) e diga a causa de cada um.`
            )
          }
          if (a.qa?.aProvarDeNovo?.length) linhasDosAgentes.push(`PROVE DE NOVO só ${a.qa.aProvarDeNovo.join(', ')}: o código mudou depois do veredito anterior. Os outros critérios herdam a prova; mande só estes no veredito.`)
          if (a.qa?.condicaoDaExtra) linhasDosAgentes.push(`Rodada extra liberada pelo Jean com a condição: "${a.qa.condicaoDaExtra.slice(0, 600)}"`)
          // 14/11 (ponto 2): a régua do review final no plano — o que o review vai cobrar, para a Arquiteta pedir na fase e o techlead conferir.
          if ((papelDaPerna().papel === 'arquiteta' && papelDaPerna().momento === 'plano') || papelDaPerna().papel === 'techlead') {
            const repos = ehMultiRepo(opts.projeto) ? (opts.projeto.repositorios ?? []).filter((r) => !r.somenteLeitura).map((r) => ({ nome: r.nome, pasta: r.pasta })) : [{ nome: opts.projeto.apelido, pasta: opts.projeto.pasta }]
            const tocados = new Set(a.fases.map((f) => f.repositorio).filter(Boolean))
            for (const r of repos.filter((x) => !tocados.size || tocados.has(x.nome) || !ehMultiRepo(opts.projeto))) {
              const itens = checklistDoReviewCondensado(r.pasta)
              if (itens.length) linhasDosAgentes.push(`Checklist do review final de ${r.nome} (o review cobra isto no fim; o plano já pede o que a mudança toca, como padrão da fase ou caso de teste):\n${itens.join('\n')}`)
            }
          }
          // 14/11 (ponto 2): o kit de prova do legado — cada atividade reescrevia o script de leitura/escrita assinada e os corpos.
          if (['techlead', 'qa', 'arquiteta'].includes(papelDaPerna().papel)) {
            for (const k of copiarKitsDeProva(opts.projeto.pasta, a.pasta)) {
              linhasDosAgentes.push(
                `Kit de prova de "${k.ambiente}"${k.descricao ? ` (${k.descricao})` : ''}, já copiado em ${k.pasta}/: ${k.arquivos.join(', ')}. Use-o em vez de escrever script novo: envie com enviar_ao_ambiente (ou num plano de publicar_no_ambiente) e rode.${k.leia ? `\n${k.leia.slice(0, 1400)}` : ''}`
              )
            }
          }
          if (papelDaPerna().papel === 'qa' && a.qa?.classificacoes?.length) {
            const daUltima = a.qa.classificacoes.filter((c) => c.rodada === a.qa!.rodada)
            if (daUltima.length) linhasDosAgentes.push(`A reprovação da rodada ${a.qa.rodada}, pela causa que o techlead achou: ${daUltima.map((c) => `${c.id} ${c.causa}${c.fase ? ` (corrigido na fase ${c.fase})` : ''}: ${c.evidencia.slice(0, 240)}`).join(' · ')}`)
          }
          // Terceira falha gravada, triagem ainda sem resposta: a fase está `pendente`, mas NÃO é para rodar (executar_fase a recusa).
          for (const f of a.fases) if (f.aguardaTriagem) linhasDosAgentes.push(`Fase ${f.numero} aguarda triagem (terceira falha): pedir_triagem, e só depois da resposta ela roda de novo`)
          const triagemDaVez = triagemAberta(a.pasta)
          if (triagemDaVez) linhasDosAgentes.push(`Triagem ABERTA (${triagemDaVez.id}${triagemDaVez.fase ? `, fase ${triagemDaVez.fase}` : ''}): ${triagemDaVez.motivo.slice(0, 200)}`)
          const naFilaAberta = listarAchados(a.pasta, { soAbertos: true })
          if (naFilaAberta.length) linhasDosAgentes.push(`Fila de achados sem destino: ${naFilaAberta.map((x) => `${x.id} [${x.nivel}]`).join(', ')}`)
          if ((a.pendencias ?? []).length) linhasDosAgentes.push(`Pendências registradas: ${(a.pendencias ?? []).length}`)
          // Decisões 8 e 9 do Jean (G29, 27/10): quantas correções o techlead ainda pode abrir sozinho, e o que `documentar` já escreveu.
          if (papelDaPerna().papel === 'techlead' || a.correcoesDoTechlead) linhasDosAgentes.push(`Correções do techlead: ${a.correcoesDoTechlead ?? 0} de ${TETO_DE_CORRECOES_DO_TECHLEAD} (acrescentar_fase com origem techlead; fora dos limites, pedir_triagem)`)
          if ((a.documentacoes ?? []).length) linhasDosAgentes.push(`Documentação feita por documentar: ${(a.documentacoes ?? []).map((d) => `${d.id} (${d.arquivos.join(', ')})`).join('; ')}`)
          // G.29 melhorias por agente, bloco 5 (item 20): a QA lê aqui o que a ficha do projeto lhe dá — hosts, logins, ambiente de teste, se pode criar
          // dado sem cartão, os comandos da massa e as observações do Jean (a ponte monta o prompt de abertura dela; a ficha entra por esta ferramenta).
          if (papelDaPerna().papel === 'qa') {
            let logins: string[] = []
            try {
              const config = lerConfigNavegador(opts.projeto.pasta)
              logins = Object.keys(config?.logins ?? {})
              // PENDENCIAS-V2 D1 (rodada 0): o preview de pé e o login `preview` entram na linha da ficha — antes da lista de critérios.
              linhasDosAgentes.push(linhaDaFichaDeQa(config, previewAtivoDaAtividade(a.pasta)))
              // Quinta atividade da REIN (30/10): a rodada 2 criou a OS 1018 em vez de reusar a 17 da rodada 1 — o que a anterior criou vai aqui também.
              const dadosDaRodadaAnterior = blocoDosDadosCriados(a.pasta)
              if (dadosDaRodadaAnterior) linhasDosAgentes.push(dadosDaRodadaAnterior)
            } catch (err) {
              linhasDosAgentes.push(`Ficha de QA: não consegui ler o navegador.json (${String((err as Error).message ?? err).slice(0, 200)}) — diga isto no relato`)
            }
            // PENDENCIAS-V2 item 5 (REIN 27/10: 9 provas de tela para achar a rota, e os ids trocados): cada critério com o provaPor, o
            // comoProvar da fase e a rota/login, para a QA não procurar a tela nem provar C3 chamando de C1.
            try {
              const specDaQa = lerSpec(a.pasta)
              // D2: por critério, o comoProvar da fase E a entrada do preview (login `preview`), para a QA não procurar a tela nem o login.
              const linhasDosCriterios = linhasDosCriteriosParaAQa(specDaQa.ok ? specDaQa.valor : null, a.fases, logins, previewAtivoDaAtividade(a.pasta))
              if (linhasDosCriterios) linhasDosAgentes.push(linhasDosCriterios)
            } catch {
              // spec.json ilegível: a QA segue com a ficha e o relato; a recusa de `entregar_veredito_qa` dirá o resto.
            }
          }
          return texto(
            `Atividade em curso: **${a.titulo}** (\`${a.slug}\`)\n` +
              `Estado: ${a.estado}\n` +
              (linhasDosAgentes.length ? `${linhasDosAgentes.join('\n')}\n` : '') +
              `Pasta: ${a.pasta} — SPEC.md, PLAN.md e historico.md estão lá, e é a sua memória sobre este trabalho.${resumoRepositorios(opts.projeto)}\n` +
              `Objetivo: ${a.objetivo}${infoAmbiente(opts, a)}\n` +
              `${linhaCusto}\n\nFases:\n${fases}${agora}${linhaDosGrupos}${espera}${vpnDaAtividade ? `\n\n${vpnDaAtividade}` : ''}` +
              // 14/11 (ponto 3, mudança 3): os comentários do Jean em aberto, com id — o fechamento dá destino a cada um.
              (comentariosEmAberto(a).length
                ? `\n\nComentários do Jean nos cartões, em aberto (cumpra; o fechamento diz como, em comentarios_atendidos):\n${comentariosEmAberto(a)
                    .map((c) => `- ${c.id} (${c.cartao}): "${c.texto.replace(/\s+/g, ' ').slice(0, 300)}"`)
                    .join('\n')}`
                : '') +
              `\n\nLeia a pasta antes de agir: o que você decidiu antes está escrito lá, não aqui.`
          )
        }
      ),

      tool(
        'revisar_mudanca',
        'Abre uma sessão NOVA e SOMENTE LEITURA sobre o diff — nunca a do executor que escreveu o código — e devolve o veredito dela com os achados, e GRAVA o veredito íntegro (pedido, caminhos, cobertura e veredito) em REVIEW.md, na pasta da atividade (G.13 §13). Você precisa dizer QUAIS caminhos a fase tocou: nem tudo o que muda aparece no git (as partes locais da `.IA` — environment/, state/, rascunho/ — são excluídas de propósito), e a ferramenta MEDE isso e devolve junto com o veredito, numa linha que o revisor não consegue omitir. O que fazer com cada achado é decisão sua — item 5 do seu contrato, e o lugar de registrar essa decisão é o próprio REVIEW.md: uma seção "O que a Arquiteta decidiu com cada achado", escrita com registrar_atividade (secao contendo "review" ou "achado"). Só existe o review FINAL (decisão do Jean, 2026-10-22): é a fase de teste, no fim do plano, quando todas as fases estão ok — review da atividade inteira e suíte completa uma vez. `tipo: "fase"` é recusado: não há review nem suíte por fase. O modelo é Opus, a ferramenta ignora qualquer outro, e uma segunda chamada final SUBSTITUI o bloco anterior no REVIEW.md. Os achados que ele devolver NÃO viram fase: vão para UMA atividade nova vinculada (registrar_sub_atividade), depois de UMA pergunta ao Jean (agora ou depois), e concluir_atividade recusa enquanto não forem.' + ACRESCIMO_REVISAR_MUDANCA,
        {
          foco: z
            .string()
            .min(10)
            .describe(
              'O que a mudança deveria ter feito e onde olhar — o pedido original em uma ou duas frases, mais qualquer coisa que você queira que seja conferida de perto. É o único contexto que o revisor tem: ele não viu a atividade.'
            ),
          caminhos: z
            .array(z.string().min(1))
            .optional()
            .describe(
              'Os caminhos que a fase tocou, relativos à raiz do projeto (ex.: ["notas/VIGIA.md", "src/main/risco.ts"]). VOCÊ sabe quais são — escreveu a instrução da fase e colheu a evidência; o revisor não. Isto é onde olhar, não um relato do que mudou: ele confere cada um, e arquivo tocado fora da lista continua sendo achado dele. A ferramenta também usa a lista para medir, antes de te devolver o veredito, se o git enxerga esses caminhos. Pode ficar VAZIO (ou de fora) só no review final de uma atividade SEM commits nem arquivos tocados — publicação, correção ou prova no servidor: aí o revisor revisa as EVIDÊNCIAS (provas/, observacoes/, publicação, consultas ao ambiente) contra a SPEC. Em atividade com diff, vazio é recusado.'
            ),
          tipo: z
            .enum(['fase', 'final'])
            .describe(
              '"fase" — review de UMA fase, no meio da execução; siga a régua do degrau (item 8) para o campo `modelo`. "final" — o review da atividade INTEIRA, o que vem antes de propor commit (item 5): este é sempre Opus, sem exceção — qualquer `modelo` que você mandar junto é ignorado, e a ferramenta diz isso na resposta.'
            ),
          modelo: z
            .enum(MODELOS)
            .optional()
            .describe(
              'Modelo do revisor — só vale para `tipo: "fase"`. Padrão opus, um degrau acima do padrão do executor (item 8 da metodologia): olhos frescos inclui o modelo, não só a sessão nova. Em `tipo: "final"` este campo é ignorado — o final é sempre Opus.'
            ),
          fase: z
            .number()
            .int()
            .positive()
            .optional()
            .describe(
              'Obrigatório em `tipo: "fase"`: o número dela, o mesmo do PLAN.md — é o que dá título à seção no REVIEW.md ("Review da fase N"). Pode haver mais de uma fase em-curso ao mesmo tempo (execução paralela), então a ferramenta não adivinha: sem este número, um review de fase é recusado. Ignorado em `tipo: "final"`.'
            ),
          repositorio: z
            .string()
            .optional()
            .describe(
              'Num projeto com vários repositórios: em qual o revisor trabalha (git, leitura e testes dentro dele). Num review de fase, sem isto vale o repositório da fase. No final, sem isto o revisor fica na pasta do projeto e olha cada repositório da atividade. Nos "caminhos", ponha o nome do repositório na frente (ex.: "api/app/X.php"). Projeto de uma pasta só: não informe.'
            ),
          leituras_do_ambiente: z
            .array(
              z.object({
                tipo: z.enum(['comando', 'sql']).describe('"comando": leitura por SSH na pasta do ambiente; "sql": SELECT/WITH com limite — as mesmas regras do consultar_ambiente.'),
                texto: z.string().min(1).describe('O comando de leitura ou a consulta, exatamente como iria em consultar_ambiente.')
              })
            )
            .max(MAX_LEITURAS_DO_AMBIENTE_NO_REVIEW)
            .optional()
            .describe(
              'Só no review FINAL de uma atividade com `ambiente` (publicação, correção ou prova em homologação): as leituras do SERVIDOR que os critérios de aceite pedem e que ainda não estão medidas (o revisor não alcança o servidor, e critério "relatado, não medido" volta como [corrige]). A ferramenta roda cada uma AGORA, só leitura, pela mesma guarda do consultar_ambiente (escrita é recusada), e anexa as saídas ao pedido do revisor como "evidência medida pela Arquiteta às HH:MM". Vale a pena para o que mudou desde as suas últimas consultas (um deploy, um arquivo, uma contagem); o que você já consultou fica em `observacoes/consultas-ao-ambiente.md`, e o revisor lê. Até 8; sem atividade com ambiente, é ignorado.'
            ),
          provas_de_tela: z
            .array(z.string().min(1))
            .max(8)
            .optional()
            .describe(
              'Só no review FINAL: as pastas `provas/tela-*` que `testar_na_tela` JÁ gravou nesta atividade (ex.: "provas/tela-20261025-143012", do jeito que a ferramenta devolveu). Vão no pedido do revisor com o resumo de cada uma e a hora em que foi medida ("medido pela Arquiteta às HH:MM"), e ele abre as fotos se precisar. Use quando um critério da SPEC fala de tela ou de fluxo de usuário: a prova é esta, não o relato do executor. Rode `testar_na_tela` ANTES do review — esta lista só aponta o que já existe.'
            )
        },
        async ({ foco, caminhos: caminhosInformados, tipo, modelo, fase, repositorio, leituras_do_ambiente, provas_de_tela }) => {
          // G.25 §14, rodada 4h (item a): `ms` do evento `review-veredito`,
          // abaixo — a duração do handler inteiro (inclui a espera de
          // `aguardarPendentes` quando houver), não só a chamada ao revisor.
          const inicioHandler = Date.now()
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          // 26/10 (REIN, atividade de publicação): sem commit e sem arquivo tocado não há caminho a declarar, e o `.min(1)` do
          // schema recusava ("too_small") — a Arquiteta passou a pasta de provas só para cumprir o campo. Vazio vale no final
          // de uma atividade SEM diff (o mesmo critério que já muda o pedido do revisor, `atividadeSemDiff`); com diff, a lista
          // continua sendo o que o revisor confere, e vazia é recusada.
          const caminhos = caminhosInformados ?? []
          if (caminhos.length === 0 && !(tipo === 'final' && atividadeSemDiff(opts, a))) {
            return erro(
              'caminhos vazio só vale no review FINAL de uma atividade sem commits nem arquivos tocados (publicação, correção ou prova no servidor). ' +
                'Esta tem mudança no git (ou o review não é o final): informe os caminhos que ela tocou, relativos à raiz do projeto.'
            )
          }
          // Fase 4 do plano multi-repo: repositório pedido que não existe é
          // recusado ANTES de qualquer caminho (inclusive a síntese dos parciais).
          if (repositorio && !repositorioPorNome(opts.projeto, repositorio)) {
            return erro(
              ehMultiRepo(opts.projeto)
                ? `o repositório "${repositorio}" não existe neste projeto (os que existem: ${(opts.projeto.repositorios ?? []).map((r) => r.nome).join(', ')})`
                : 'este projeto tem uma pasta só — não informe "repositorio"'
            )
          }
          // O final NUNCA é rebaixável (decisão do Jean, G8.8.8b): silêncio
          // aqui vira exatamente o defeito que a decisão nomeou — "pedi
          // sonnet e achei que rodou sonnet". Por isso o aviso só existe
          // quando `modelo` foi de fato mandado E é diferente de Opus; pedir
          // Opus explicitamente no final não gera aviso nenhum, porque nada
          // foi ignorado.
          const modeloEfetivo = tipo === 'final' ? MODELO_REVISOR : (modelo ?? MODELO_REVISOR)
          const avisoModeloIgnorado =
            tipo === 'final' && modelo && modelo !== MODELO_REVISOR
              ? `\n\n[Você pediu o modelo "${modelo}" para este review, mas é o review FINAL da atividade — ele é sempre Opus, sem exceção (item 5/8 da metodologia), e o pedido foi ignorado.]`
              : ''
          // G.13 §13: a seção de fase no REVIEW.md precisa do número — e com
          // execução paralela (item 8.7c) pode haver mais de uma fase
          // em-curso ao mesmo tempo, então não há como adivinhar qual é
          // esta. Falha ANTES de gastar a sessão do revisor, não depois.
          if (tipo === 'fase' && !REVIEW_POR_FASE) {
            return erro(
              'review de fase não existe mais (decisão do Jean, 2026-10-22): o review e a suíte inteira são a fase de teste, no fim do plano — chame revisar_mudanca com tipo "final" quando todas as fases estiverem ok. Dentro da fase, o executor roda só o teste que ele mesmo escreveu.'
            )
          }
          if (tipo === 'fase' && fase === undefined) {
            return erro(
              'review de fase precisa do número dela (`fase`) — é o que dá título à seção no REVIEW.md, e com mais de uma fase em-curso ao mesmo tempo a ferramenta não adivinha qual é esta.'
            )
          }
          // G.25 §13 (rodada 4g, item 1c) — o final espera os parciais
          // pendentes UMA VEZ, aqui, ANTES de qualquer decisão de síntese
          // (`completouPendentes` alimenta o texto do final de VERDADE,
          // mais abaixo). Antes desta rodada a espera só rodava DEPOIS da
          // decisão (no bloco que hoje é `notaParciais`) — e é exatamente
          // isso que causou o achado 1 do §13: a síntese disparou com o
          // parcial da fase 7 ainda rodando, porque `estadoDesdeUltimoFinal`
          // era calculado ANTES de esperar, e uma fase que nem tinha
          // terminado (nem começado) não tinha entrada nenhuma — `[].every
          // (...)` dava `true` por vacuidade. `aguardarPendentes` também é
          // quem CANCELA ("coberto") o que ainda nem começou — o final
          // cobre o diff dessas fases de qualquer jeito, no delta mais
          // abaixo. Nunca lança: falhar em esperar não pode impedir o final
          // de rodar do jeito de sempre.
          let completouPendentes = true
          if (tipo === 'final') {
            try {
              completouPendentes = await revisorDeFundo.aguardarPendentes()
            } catch {
              completouPendentes = true
            }
          }
          // G.25 §9 (R4d, item 7) — achado do ctrle2 (2026-09-14): 2 fases → final → achado de doc → fase de 1 linha → final INTEIRO
          // de novo — 3 finais, US$ 7,70 por uma linha na tela. A resposta de então era a SÍNTESE dos parciais (G.25 §9) e a régua do
          // terceiro final (G.27 §1); as duas saíram desta ferramenta no G29 melhorias por agente, item 13 (abaixo): `podeSintetizarFinal`
          // e `deveForcarSinteseNoTerceiroFinal` seguem exportadas e testadas, mas o fluxo agora é "o anterior vale" ou "no máximo duas rodadas".
          // 2026-10-22 (fase 0 da REIN): atividade SEM diff versionado — só leu, publicou ou provou no servidor. O
          // final revisava o próprio registro (historico/SPEC, fora do git), dava [bloqueia] de redação, abria
          // fase de correção e um segundo final: US$ 5 a 9 por um trabalho cujo resultado estava todo no servidor.
          // Aqui o final confere a evidência contra os critérios UMA vez, e não há segundo.
          const semDiffNoFinal = tipo === 'final' && atividadeSemDiff(opts, a)
          // Item 5 (2026-10-26): fase reaberta DEPOIS do final (`reabrir_fase`) muda a evidência que ele conferiu — aí há um
          // segundo final, e o `concluir_atividade` só libera depois dele. Sem esta exceção a atividade ficava sem saída.
          if (semDiffNoFinal && atividades.temReviewFinal() && !a.reviewFinalInvalidado) {
            return texto(
              'O review final desta atividade já rodou, e ela não tem diff versionado: não há segundo final (ele só repetiria a conferência da mesma evidência). ' +
                'O que o primeiro apontou e você corrigiu fica no registro; siga para concluir_atividade. Se o Jean pediu outra conferência, faça com as ferramentas de ambiente.'
            )
          }
          // G29 melhorias por agente, item 13 (docs/G29-MELHORIAS-POR-AGENTE.md §7; PENDENCIAS-V2, atividade de 27/10): UMA rodada de correção por
          // review. Na atividade "Arquivar tarefas" o 1º final achou dois `corrige`, o 2º achou um de README e a atividade ainda abriu uma
          // fase de documentação e uma triagem — ~7 min e US$ 3 por rodada. As regras, nesta ordem:
          //  (a) o 2º final só roda se alguma fase mudou CÓDIGO depois do 1º (`mudancaDeCodigoDesdeOFinal`: documentação e só-comentário não contam).
          //      Se só documentação mudou, ou nada, o final anterior vale: a resposta diz isso, NÃO abre revisor e NÃO sintetiza, e a marca de
          //      "o final não viu a correção" (`reviewFinalInvalidado`) cai, para o `concluir_atividade` não exigir o que não vai rodar;
          //  (b) não existe 3º final, nem com revisor nem com síntese dos parciais (a síntese saiu daqui: era o 2º final "limpo" do revisor de
          //      fundo, que está desligado — `REVIEW_POR_FASE = false` — e agora é o "vale" da regra (a)): a 3ª chamada é recusada, e o que sobrou vira
          //      `registrar_pendencias` ou pergunta ao Jean;
          //  (c) depois do 2º final `acrescentar_fase` com `origem: review` é recusado (no handler dele). A correção do techlead e `documentar` seguem livres.
          // Itens 16 e 6 da PENDENCIAS-V2: o que o revisor roda (áreas do mapa; verificações da casa), preenchido no bloco do final e
          // gravado no REVIEW.md junto com o veredito.
          let testesPorArea: ReturnType<typeof pedidoDeTestesPorArea> | null = null
          let verificacoesDaCasa: ReturnType<typeof paragrafoDasVerificacoesDaCasa> = { paragrafo: '', comandos: [] }
          if (tipo === 'final' && atividades.temReviewFinal()) {
            const mudanca = mudancaDeCodigoDesdeOFinal(a)
            if (!mudanca.codigo) {
              atividades.validarFinalAnterior()
              return texto(
                'O review final anterior vale: só documentação mudou desde ele (ou nada mudou). Não abri revisor nem síntese — um novo final só roda quando código mudou depois do último. ' +
                  'O que ele apontou e você já deu destino fica no registro; siga para concluir_atividade (a documentação é do agente de documentação, no concluir_atividade, e o Jean a confere no gate do merge).' +
                  notaDoFluxoComAgentes(a)
              )
            }
            // PENDENCIAS-V2 item 13 (28/10): na atividade com agentes há UM review final; o código que mudou depois dele é conferido pela
            // própria Arquiteta (`conferir_correcao`), que conhece o código — sem segundo revisor nem suíte inteira (REIN 27/10: ~19 min).
            if (a.agente) {
              // A correção já conferida por ela não pede nada: o final anterior vale, com a conferência no REVIEW.md.
              const conferidas = a.conferenciaDaCorrecao?.fases ?? []
              if (a.conferenciaDaCorrecao && !a.reviewFinalInvalidado && mudanca.fases.every((n) => conferidas.includes(n))) {
                return texto(
                  `O review final anterior vale: a correção (fases ${conferidas.join(', ')}) já foi conferida por você em conferir_correcao (${a.conferenciaDaCorrecao.em.slice(11, 16)} UTC) — um review final por atividade, sem segundo revisor. Siga para documentar, consolidar e concluir_atividade; o que sobrou vira registrar_pendencias.` +
                    notaDoFluxoComAgentes(a)
                )
              }
              const fasesMudadas = mudanca.fases.length ? mudanca.fases.join(', ') : '(as fases que mudaram depois do final)'
              return erro(
                `um review final por atividade; a correção se confere com conferir_correcao: o revisor de olhos frescos já rodou (${a.totalReviewsFinais ?? 1} final), e o que mudou depois dele (${mudanca.motivo}) é correção — chame conferir_correcao (fases: [${fasesMudadas}]): a 1ª chamada devolve o diff dessas fases e a verificação mecânica, a 2ª (com "conferido" e achados_resolvidos) grava a conferência no REVIEW.md e libera concluir_atividade. ` +
                  'O que a correção não resolveu vira registrar_pendencias (o que fica para depois) ou uma pergunta ao Jean (perguntar_ao_jean).'
              )
            }
            if ((a.totalReviewsFinais ?? 0) >= limiteDeReviewsFinais(a)) {
              return erro(
                `${limiteDeReviewsFinais(a)} rodada(s) de review já rodaram (o limite é ${limiteDeReviewsFinais(a)}): não há outro final, nem com revisor nem síntese. O que sobrou do último vira registrar_pendencias (o que fica para depois) ou uma pergunta ao Jean (perguntar_ao_jean). ` +
                  `O que mudou depois dele (${mudanca.motivo}) você diz no concluir_atividade, em nao_confirmado: o Jean confere no gate do merge.`
              )
            }
          }
          // G.25 §7 (R4c) / §9 (R4d, item 4): o review FINAL já cancelou (em
          // `aguardarPendentes`, acima) os parciais de fundo que ainda não
          // começaram — o final cobre o diff deles de qualquer jeito, no
          // delta abaixo. Recebe a fila de achados deles mais o delta desde
          // o último parcial, em vez de reler o diff inteiro sozinho — é
          // síntese, não releitura. Nunca lança: falhar em ler
          // achados.jsonl não pode impedir o review final de rodar do jeito
          // de sempre.
          let notaParciais = ''
          // G.29: só existe "parcial" quando o revisor de fundo está ligado. Desligado (REVIEW_POR_FASE = false), o snapshot
          // `fases/fase-N.diff` que `executar_fase` grava para o techlead NÃO é um marco de review: sem este corte, o delta
          // diria ao revisor "nenhum arquivo mudou desde o último review parcial — o que os parciais cobriram, cobriram por
          // completo", que é falso (não houve parcial nenhum).
          if (tipo === 'final' && REVIEW_POR_FASE) {
            try {
              // G.25 §13 (rodada 4g, item 3): o final REAL (sessão Opus, não
              // síntese) continua recebendo TODOS os achados desde sempre —
              // sem filtro por `estadoDesdeUltimoFinal().numeros` — ele relê
              // por completo, é a síntese que precisa do delta.
              const achadosTexto = lerAchadosDeFundo(a.pasta)
              const delta = deltaDesdeUltimoParcial(a.pasta, opts.projeto.pasta, ehMultiRepo(opts.projeto) ? diffDoProjeto(opts, a) : undefined)
              const blocos: string[] = []
              if (!completouPendentes) {
                blocos.push(
                  `Um review PARCIAL de fundo ainda estava rodando depois de ${Math.round(TIMEOUT_ESPERA_PARCIAIS_MS / 1000)} segundos de espera — parcial ` +
                    'PENDENTE, NÃO SINTETIZADO: pode estar faltando na lista abaixo, não assuma que essa fase já ' +
                    'foi revisada.'
                )
              }
              if (achadosTexto) {
                blocos.push(
                  `**Achados já levantados por reviews PARCIAIS em segundo plano** (um por fase que passou, Sonnet, rodando em paralelo com a fase seguinte) — confirme, descarte ou acrescente; NÃO precisa reler o que eles já cobriram:\n\n${achadosTexto}`
                )
              }
              if (delta && delta.arquivos.length) {
                blocos.push(
                  `Desde o último review parcial (fase ${delta.ultimoNumero}), estes arquivos mudaram e AINDA não passaram por revisão nenhuma: ${delta.arquivos.map((c) => `\`${c}\``).join(', ')} — revise-os por inteiro. O resto do diff já foi coberto pelos parciais acima; é síntese e delta, não releitura.`
                )
              } else if (delta) {
                blocos.push(
                  'Nenhum arquivo mudou desde o último review parcial — o que os parciais já cobriram, cobriram por completo.'
                )
              }
              notaParciais = blocos.join('\n\n')
            } catch {
              notaParciais = ''
            }
          }
          try {
            // Fase 4 do plano multi-repo: o repositório do revisor (o pedido, o
            // da fase, ou nenhum — o final olhando todos), e o git cego medido
            // em cada repositório pelo prefixo do caminho.
            const multi = ehMultiRepo(opts.projeto)
            if (repositorio && !repositorioPorNome(opts.projeto, repositorio)) {
              return erro(multi ? `o repositório "${repositorio}" não existe neste projeto (os que existem: ${(opts.projeto.repositorios ?? []).map((r) => r.nome).join(', ')})` : 'este projeto tem uma pasta só — não informe "repositorio"')
            }
            const repoAlvo = multi
              ? repositorioPorNome(opts.projeto, repositorio ?? (tipo === 'fase' ? a.fases.find((f) => f.numero === fase)?.repositorio : undefined))
              : null
            const reposDaAtividade = multi ? repositoriosDoDiff(opts, a) : []
            const cegos = multi ? await caminhosCegosPorRepositorio(opts, caminhos) : await caminhosInvisiveisAoGit(opts.projeto.pasta, caminhos)
            const lista = listaDeCaminhos(caminhos)
            const partes = [
              'Revise a mudança que uma fase acabou de fazer neste projeto.',
              '',
              `**O que ela deveria ter feito:** ${foco.trim()}`,
              '',
              caminhos.length
                ? `**Caminhos que ela tocou:** ${lista} — é onde olhar, não o que aconteceu. Confira cada um, e arquivo tocado fora desta lista é achado (item 1 do seu contrato).`
                : // 26/10: atividade sem diff — o que se revisa são as EVIDÊNCIAS; o bloco do "sem diff" (abaixo) diz onde estão.
                  `**Caminhos que ela tocou:** ${lista}`
            ]
            // Decisão do Jean (2026-10-24): o revisor do final escreveu duas vezes "SPEC/PLAN não estão no disco" —
            // procurou no repositório, e os dois arquivos moram na PASTA DA ATIVIDADE (`~/atividades/<slug>`), fora
            // dele. O caminho absoluto vai no pedido, e a pasta entra no envelope só para leitura
            // (`raizesExtras` abaixo; a sessão é `somenteLeitura`, então nada nela se escreve).
            if (tipo === 'final') {
              partes.push(
                '',
                `**A SPEC e o PLAN desta atividade** ficam na pasta dela, FORA do repositório — leia-os por estes caminhos: \`${join(a.pasta, ARQUIVO_SPEC)}\` e \`${join(a.pasta, ARQUIVO_PLANO)}\` (pasta da atividade: \`${a.pasta}\`). Julgue o diff contra a SPEC; só diga que não os encontrou depois de ler esses caminhos.`
              )
            }
            // docs/PLANO-IA-ENXUTA.md (2026-10-19): o checklist da casa roda por fase
            // (revisor de fundo); o final olha a atividade contra a SPEC e o PLAN.
            if (semDiffNoFinal) {
              partes.push(
                '',
                'Este é o review FINAL de uma atividade SEM diff versionado: nada mudou nos repositórios — o trabalho foi ler, publicar ou provar no servidor, ou uma prova com o Jean. ' +
                  'Confira UMA vez a evidência contra os critérios da SPEC, critério por critério (provado, não provado ou sem evidência): as observações e evidências da pasta da atividade (`provas/`, `observacoes/` — inclusive `consultas-ao-ambiente.md` e o que a publicação deixou —, `evidencia-fase*.txt`), e o `historico.md` só como fonte do que foi feito. ' +
                  'NÃO revise a redação do registro da atividade (SPEC, PLAN, histórico): achado de redação é no máximo [nit], nunca [bloqueia]. ' +
                  'Critério sem evidência é [corrige] e diz qual evidência falta. Suíte e conferência visual não se aplicam — diga isso no veredito. O relatório é ESTE veredito, nunca um arquivo do repositório.'
              )
            } else if (tipo === 'final') {
              // Suíte e conferência visual só quando a atividade mexeu em código
              // (2026-10-19): na atividade que só mudou três README, o final rodou
              // a suíte inteira dos três repositórios. Medido no git, não no que a
              // Arquiteta declarou; sem medida, vale a regra cheia.
              const mudou = arquivosDaAtividade(opts, a)
              const soDocs = !!mudou?.length && mudou.every(ehDocumentacao)
              // PENDENCIAS-V2 item 16 (REIN 27/10: as suítes completas dos dois repositórios, duas vezes, ~19 min): o pedido lista, por
              // repositório, as áreas do `mapaDeTestes` que casam com os arquivos tocados pelas fases (fases/fase-N.diff + o medido) e
              // manda rodar SÓ essas; a suíte inteira só quando o plano pediu, ou quando o repositório não tem mapa (dito).
              testesPorArea = soDocs ? null : testesPorAreaDoMapa(a)
              const testes = soDocs
                ? `NÃO rode a suíte nem a conferência visual: a atividade só mudou documentação (${mudou!.map((c) => `\`${c}\``).join(', ')}), e nenhum teste muda de resultado — no veredito, diga "suíte e conferência visual não se aplicam: só documentação"`
                : testesPorArea && !testesPorArea.rodaAlgo
                  ? 'a suíte inteira e as verificações já foram medidas pela plataforma (ver abaixo): rode só o teste pontual de um trecho do diff de que duvidar (um arquivo, um teste); e, se o repositório tiver conferência visual e o diff mudou tela, rode-a uma vez'
                  : testesPorArea
                  ? `rode SÓ as áreas do mapa de testes listadas abaixo em "O que rodar" (mais o escopo de teste do plano); e, se o repositório tiver conferência visual e o diff mudou tela, rode-a uma vez`
                  : a.escopoDeTeste
                    ? `rode o ESCOPO DE TESTE aprovado pelo Jean no plano, e só ele (em modo compacto, se o corredor tiver): ${a.escopoDeTeste} — se ele não cobrir algo que o diff mudou, isso é achado, não motivo para rodar a suíte inteira; e, se o repositório tiver conferência visual e o escopo a incluir, rode-a uma vez`
                    : 'rode a suíte completa uma vez (em modo compacto, se o corredor tiver); e, se o repositório tiver conferência visual (ex.: `npm run conferir:telas`), rode-a uma vez — diferença numa tela que a atividade não tocou é AVISO, não reprovação'
              partes.push('', `Este é o review FINAL: confira a atividade contra o que a SPEC e o PLAN pediram (critério por critério) e a integração entre as fases e entre os repositórios; aplique o checklist do code review da casa (\`skills/code-review-*/SKILL.md\`), se houver, sobre o diff da atividade; ${testes}. Os reviews de cada fase só olharam o lado técnico. O relatório é ESTE veredito, nunca um arquivo do repositório.`)
              if (testesPorArea) partes.push('', testesPorArea.paragrafo)
              // Item 6: o comando que o CLAUDE.md exige para o tipo de arquivo que o diff mudou é verificação do review (não "cobrança").
              verificacoesDaCasa = verificacoesDaCasaDoDiff(a)
              if (verificacoesDaCasa.paragrafo) partes.push('', verificacoesDaCasa.paragrafo)
            }
            if (cegos.length && !semDiffNoFinal) {
              // O FATO, e só ele. A REGRA do que fazer quando o git não mostra
              // mora no contrato (seção situacional, anexada logo abaixo) — até
              // 2026-09-04 ela estava escrita nos dois lugares, e um parágrafo
              // aqui repetindo o contrato é a regra de lugar sendo furada:
              // quem editar o `metodologia.md` mudaria metade do comportamento.
              partes.push(
                '',
                `**O git NÃO mostra ${cegos.map((c) => `\`${c}\``).join(', ')}** — medido antes de te chamar: nada em \`git status --porcelain\` nem em \`git ls-files\` para esses caminhos. Valem as regras do seu contrato para este caso.`
              )
              // Num projeto multi, o "como ver o resto" vale com ou sem caminho cego.
              if (multi && !repoAlvo) {
                partes.push(
                  '',
                  `Este projeto tem vários repositórios e a pasta onde você está NÃO é um deles. Para ver o que mudou, rode em cada um: ${reposDaAtividade.map((r) => `\`git -C ${r.pasta} status --short\` e \`git -C ${r.pasta} diff\` (${r.nome})`).join('; ')}.`
                )
              }
            } else {
              partes.push(
                '',
                multi
                  ? repoAlvo
                    ? `Este projeto tem vários repositórios; você está dentro de \`${repoAlvo.nome}\` (\`${repoAlvo.pasta}\`). Os caminhos acima começam pelo nome do repositório — leia sem esse prefixo. Comece por \`git status --short\` e \`git diff\` para ver o que mudou de fato.`
                    : `Este projeto tem vários repositórios e a pasta onde você está NÃO é um deles. Os caminhos acima começam pelo nome do repositório. Para ver o que mudou, rode em cada um: ${reposDaAtividade.map((r) => `\`git -C ${r.pasta} status --short\` e \`git -C ${r.pasta} diff\` (${r.nome})`).join('; ')}.`
                  : 'Comece por `git status --short` e `git diff` para ver o que mudou de fato.'
              )
            }
            partes.push(
              '',
              'Você só lê: qualquer tentativa de escrever vai ser recusada, e isso é o desenho, não um problema a contornar.'
            )
            // G.22 (2026-09-13): o revisor do ctrle2 não rodou a suíte — tentou
            // `timeout 400 <o comando declarado> 2>&1 | tail -30`, e a
            // igualdade exata de `ehComandoDeTeste` recusou. Os comandos iam
            // para o envelope mas não para o texto que ele lê; agora vão os
            // dois, com a forma exata escrita.
            const testesPorRepo = multi && !repoAlvo
              ? reposDaAtividade.map((r) => ({ r, cmds: comandosDeTesteDaAtividade(opts, atividades, r.pasta) })).filter((x) => x.cmds.length)
              : []
            const comandosDeTeste = repoAlvo
              ? comandosDeTesteDaAtividade(opts, atividades, repoAlvo.pasta)
              : multi
                ? [...new Set(testesPorRepo.flatMap((x) => x.cmds))]
                : comandosDeTesteDaAtividade(opts, atividades)
            // 1.3 da REIN (2026-10-22): cada review de fase rodava a suíte inteira da Api no contêiner (4 a 5 min,
            // às vezes duas vezes, porque a saída estourava e vinha cortada) — 7 a 11 min por fase. O de fase roda só o
            // que cobre a fase; a suíte inteira é do final. Argumentos simples no fim do comando declarado são aceitos
            // pelo envelope (`argumentosParaCorredor`, em comandosDeTeste.ts).
            const argumentos =
              'Pode acrescentar argumentos simples NO FIM do comando (um arquivo de teste, `--filter=…`, `--testsuite=…`); se o corredor tiver modo compacto (o `--compact` do `php artisan test`/Pest), use — a saída longa é cortada e obriga a rodar de novo. Nada de `timeout`, pipe, `2>&1`, redirecionamento ou outro comando junto: isso é recusado.'
            const escopoDaFase =
              tipo === 'fase'
                ? ' Este é review de UMA FASE: NÃO rode a suíte inteira — rode só os testes que cobrem esta fase (os arquivos de teste que ela criou ou mudou, ou `--filter` com o nome deles) e, se o projeto tiver, a suíte de arquitetura (`--testsuite=Arquitetura`). A suíte inteira é do review final.'
                : ''
            partes.push(
              '',
              testesPorRepo.length
                ? `**Testes:** a exceção à leitura é rodar os testes de cada repositório, de DENTRO dele: entre com \`cd <pasta>\` (sozinho, num comando) e rode o comando de teste daquele repositório — ${testesPorRepo.map(({ r, cmds }) => `${r.nome} (\`cd ${r.pasta}\`): ${cmds.map((c) => `\`${c}\``).join(' · ')}`).join('; ')}. ${argumentos}${escopoDaFase} Rode e ponha o resultado de cada um no veredito.`
                : comandosDeTeste.length
                ? `**Testes:** a exceção à leitura é rodar os testes deste projeto, e só com ${comandosDeTeste.length > 1 ? 'estes comandos' : 'este comando'}, da raiz do projeto: ${comandosDeTeste.map((c) => `\`${c}\``).join(' · ')}. Sem \`cd\`. ${argumentos}${escopoDaFase} Rode e ponha o resultado no veredito.`
                : `**Testes:** a exceção à leitura é o comando de teste do projeto (\`npm test\`, \`node testar.mjs\`, \`pytest\`, \`php artisan test\` e afins), sem \`cd\`. ${argumentos}${escopoDaFase} Rode e ponha o resultado no veredito.`
            )
            // Decisão do Jean (2026-10-25): nos reviews de 24/10 o revisor escreveu "types:check / lint / excecoes:contar /
            // conferir:telas fora do escopo aprovado". O `escopo_de_teste` só nomeia testes; a verificação que o PROJETO
            // declara (`comandosDeVerificacao`, no mesmo ambientes.json dos comandos de teste) é parte do review final e
            // tem a mesma permissão do teste. Sem nada declarado, nada muda no pedido.
            const verificacoesPorRepo =
              tipo === 'final' && !semDiffNoFinal && multi && !repoAlvo
                ? reposDaAtividade.map((r) => ({ nome: r.nome, pasta: r.pasta, comandos: comandosDeTesteDaAtividade(opts, atividades, r.pasta, 'comandosDeVerificacao') })).filter((x) => x.comandos.length)
                : []
            const comandosDeVerificacao =
              tipo !== 'final' || semDiffNoFinal
                ? []
                : repoAlvo
                  ? comandosDeTesteDaAtividade(opts, atividades, repoAlvo.pasta, 'comandosDeVerificacao')
                  : multi
                    ? [...new Set(verificacoesPorRepo.flatMap((x) => x.comandos))]
                    : comandosDeTesteDaAtividade(opts, atividades, opts.projeto.pasta, 'comandosDeVerificacao')
            // 16/11 (rodada 10 da REIN, item 4): no repositório cuja suíte a plataforma mede, a verificação da última fase (tipos, lint, format)
            // já rodou sobre esta mesma árvore: o pedido traz o resultado dela e só pede a checagem estática que ela NÃO rodou. O envelope
            // (`comandosDeVerificacao`, abaixo) segue permitindo todas: o revisor pode repetir uma que duvidar, só não é mandado.
            const reposJaMedidos = tipo === 'final' && !semDiffNoFinal ? reposDaSuiteEmParaleloAoReview(opts, atividades, a) : []
            const verificacoesJaRodadas = reposJaMedidos.flatMap((r) => {
              const v = verificacaoJaRodadaDoRepositorio(a, r.nome, r.pasta)
              return v ? [v] : []
            })
            const jaRodadaDe = (nome?: string): VerificacaoJaRodada | undefined => verificacoesJaRodadas.find((v) => v.nome === (nome ?? ''))
            const verificacoesPorRepoPedidas = verificacoesPorRepo.map((x) => ({ ...x, comandos: verificacoesQueFaltam(x.comandos, jaRodadaDe(x.nome)) })).filter((x) => x.comandos.length)
            const comandosDeVerificacaoPedidos = repoAlvo
              ? verificacoesQueFaltam(comandosDeVerificacao, jaRodadaDe(repoAlvo.nome))
              : multi
                ? [...new Set(verificacoesPorRepoPedidas.flatMap((x) => x.comandos))]
                : verificacoesQueFaltam(comandosDeVerificacao, jaRodadaDe(''))
            const paragrafoDeVerificacoes = paragrafoDasVerificacoes(verificacoesPorRepoPedidas, comandosDeVerificacaoPedidos)
            if (paragrafoDeVerificacoes) partes.push('', paragrafoDeVerificacoes)
            const paragrafoDaVerificacaoRodada = paragrafoDaVerificacaoJaRodada(verificacoesJaRodadas)
            if (paragrafoDaVerificacaoRodada) partes.push('', paragrafoDaVerificacaoRodada)
            // 2026-10-25: um review final rodou a suíte 3× porque a saída da rodada anterior se perdia com o contêiner. A
            // plataforma agora grava a saída de cada rodada (ponte/provas-e-conteineres.mjs); o revisor é mandado ler antes de rodar.
            const paragrafoDasProvas = paragrafoDasProvasDeTeste(a.pasta, tipo === 'fase' ? rotuloDaFase(fase ?? 0) : undefined)
            if (paragrafoDasProvas) partes.push('', paragrafoDasProvas)
            // Decisão do Jean (2026-10-25): o revisor lia só o repositório do diff, e contrato que muda numa ponta (rota,
            // campo, retorno) tem o consumidor na outra — o Web usava endereço e vendedor da lista e o achado só veio no
            // review seguinte (item 7 da reavaliação). No final de um projeto com vários repositórios, todos eles e a raiz
            // entram como raiz de LEITURA (`raizesDeLeitura`, abaixo), e o pedido manda procurar os consumidores.
            const raizesDeLeitura =
              tipo === 'final'
                ? [...new Set([a.pasta, opts.projeto.pasta, ...(multi ? (opts.projeto.repositorios ?? []).map((r) => r.pasta) : [])])]
                : undefined
            if (tipo === 'final' && multi && !semDiffNoFinal) {
              const todos = (opts.projeto.repositorios ?? []).map((r) => `${r.nome} (\`${r.pasta}\`)`).join(', ')
              partes.push(
                '',
                `**Os repositórios vizinhos são de LEITURA para você** (Read, Grep, \`git -C <pasta> log/show/diff/grep/ls-tree\`; escrever continua recusado): ${todos}, e a raiz do projeto (\`${opts.projeto.pasta}\`). Se o diff muda contrato (rota, campo, retorno), procure os consumidores nos outros repositórios; o consumidor que você não achou ou não pôde ler vai em "não consegui verificar", não em silêncio.`
              )
            }
            // Item 4 da reavaliação (2026-10-25): a SPEC declarou que a atividade MUDA contrato (`aprovar_spec`/`aprovar_plano`
            // exigem a declaração em projeto com vários repositórios). A lista de consumidores que a Arquiteta procurou vai no
            // pedido, e o revisor confere cada um — foi o que faltou em 18–24/10: `id` virou `codcadgeral` na Api e o Web, que
            // dependia do campo, só apareceu num review seguinte. O revisor já lê os vizinhos (bloco acima); isto diz O QUE ler.
            if (tipo === 'final' && multi && a.contrato?.muda) {
              partes.push('', blocoDosConsumidoresNoReview(a.contrato))
            }
            // Item 7 da reavaliação (2026-10-25): critério que depende do servidor de homologação voltava "relatado, não
            // medido", porque o revisor não alcança o servidor. As leituras que a Arquiteta pediu rodam aqui, ANTES do
            // revisor, e a saída entra no pedido como evidência medida.
            if (tipo === 'final' && a.ambiente) {
              const evidenciaDoServidor = await evidenciaMedidaDoAmbiente(opts, a, leituras_do_ambiente ?? [])
              if (evidenciaDoServidor) partes.push('', evidenciaDoServidor)
              if (existsSync(join(a.pasta, 'observacoes', 'consultas-ao-ambiente.md'))) {
                partes.push(
                  '',
                  `As consultas que a Arquiteta já fez ao ambiente \`${a.ambiente}\` durante a atividade estão em \`${join(a.pasta, 'observacoes', 'consultas-ao-ambiente.md')}\`, cada uma com data/hora e a saída: são leituras MEDIDAS do servidor, não relato — leia-as antes de dizer que um critério não tem evidência.`
                )
              }
            }
            // Item 2 da reavaliação (2026-10-25): se a Arquiteta subiu o preview da atividade durante as fases, a URL vai
            // no pedido — o revisor cita o que viu nela (ou diz que não abriu) em vez de julgar a tela só pelo código.
            // O preview é da árvore de trabalho do momento em que subiu: o pedido diz isso, para não valer como prova do
            // código que mudou depois.
            if (tipo === 'final') {
              const noAr = previewDePe(a.pasta)
              if (noAr) {
                partes.push(
                  '',
                  `**Preview da atividade de pé:** ${noAr.url} — o sistema (Web e Api, dados de demonstração) subido a partir da árvore de trabalho às ${noAr.subiuEm.slice(11, 16)} UTC. Se o critério é de tela e você tem como abrir, cite o que viu nele; se não abriu, diga em "não consegui verificar". O que mudou depois dessa hora não está nele.`
                )
              }
            }
            // Item 1 da reavaliação (2026-10-25): critério que fala de tela voltava "relatado, não medido", porque o revisor não
            // tem navegador. A Arquiteta prova ANTES com `testar_na_tela`; as pastas que ela aponta entram no pedido com o
            // resumo e a hora, como as leituras do servidor acima. Pasta que não é `provas/tela-*` desta atividade é listada
            // como recusada, nunca lida.
            if (tipo === 'final' && provas_de_tela?.length) {
              partes.push('', blocoDeProvasDeTela(a.pasta, provas_de_tela))
            }
            // G.25 §7 (R4c): só existe em tipo "final", e só quando houve
            // review parcial nesta atividade — ver o comentário de
            // `notaParciais`, acima.
            if (notaParciais) partes.push('', notaParciais)
            // G.29: a QA já provou os critérios de tela e de API pela interface (`qa.json`). O revisor julga o DIFF e o código e
            // não repete a prova — sem isto ele pediria de novo "relatado, não medido" para o que a QA mediu.
            if (tipo === 'final') {
              const qaDaAtividade = lerQa(a.pasta)
              if (qaDaAtividade.ok && qaDaAtividade.valor) partes.push('', blocoDaQaNoReview(qaDaAtividade.valor))
            }
            // G.28 §3 E5 — só no review FINAL, e só quando a SPEC desta
            // atividade tem critérios numerados (`a.criterios`, gravado por
            // `registrar()` — ver atividades.ts): a lista completa vai no
            // pedido, com o veredito por critério, e não só "faz o que foi
            // pedido" — é a diferença entre "o diff está bom" e "entreguei o
            // que prometi" (G.28 §3).
            if (tipo === 'final' && a.criterios && a.criterios.length > 0) {
              partes.push(
                '',
                `**Critérios de aceite da SPEC** (${a.criterios.length}): ${a.criterios.map((c) => `${c.id}: ${c.texto}`).join(' | ')}`,
                '',
                'Diga, por critério (um "Cn" por linha), se está ATENDIDO e por qual evidência (arquivo:linha, comando rodado, ou "não consegui verificar" — nunca aprovação por omissão).'
              )
            }
            // G.27 §3 (item 1) — a mesma frase do pedido de `criarRevisorDeFundo`.
            partes.push('', FRASE_NIVEIS_DE_ACHADO)
            // G.25 §9 (R4d, item 5) — repete o teto do contrato do revisor
            // (`metodologia.md`) no PEDIDO em si: os vereditos finais
            // mediram 5.772 e 5.885 caracteres na rodada anterior (84s só
            // de geração num deles) — mais caro que o review em si.
            partes.push(
              '',
              'Veredito até 1.500 caracteres: achados em lista, cada um começando com "- " seguido do marcador de nível, arquivo:linha — o que está errado — por que importa, uma linha de "como olhei" e uma de "não consegui verificar". Sem narrar como revisou, sem repetir o diff.'
            )
            // Avaliação de 30/10 (C1, revisor): a linha "Suíte: …" obrigatória no final — a plataforma a lê (abaixo) e trava a publicação sem suíte.
            if (tipo === 'final') partes.push('', PEDIDO_DA_LINHA_DA_SUITE)
            // PENDENCIAS-V2 Q (rodada 0): o pedido ao revisor de 15 min não ficou gravado — agora vai inteiro (system prompt e pedido) para
            // prompts/revisor-N.md ANTES de a sessão começar, como `gravarPromptDoDev`.
            const systemPromptDoRevisor = opts.contratoRevisor + (cegos.length && !semDiffNoFinal ? anexarSituacional(opts, 'revisor:git-cego') : '')
            gravarPromptDoRevisor(a.pasta, { modelo: modeloEfetivo, tipo, systemPrompt: systemPromptDoRevisor, pedido: partes.join('\n') })
            // 10/11: a suíte inteira roda junto do review final (ver `iniciarSuitesInteiras`); o resultado entra na nota abaixo.
            const suitesInteiras = tipo === 'final' && !semDiffNoFinal ? iniciarSuitesInteiras(opts, atividades, a) : []
            const r = await rodarExecutor(
              opts,
              partes.join('\n'),
              // A seção do git cego entra SÓ quando ele está cego — e a
              // condição não é palpite: `cegos` foi medido acima.
              opts.contratoRevisor + (cegos.length && !semDiffNoFinal ? anexarSituacional(opts, 'revisor:git-cego') : ''),
              modeloEfetivo,
              // Sessão NOVA, sempre — é a coisa toda. Retomar a do executor
              // seria pôr quem escreveu o código para julgá-lo, que é
              // exatamente o que o item 5 existe para evitar.
              null,
              true,
              // O final lê a pasta da atividade (SPEC/PLAN, evidências): ela entra como raiz extra de LEITURA, o mesmo
              // mecanismo do observador. Hoje a raiz do envelope já é o `home` da VPS, que contém `atividades/` — a
              // entrada é explícita para o acesso não depender de onde a raiz fica.
              {
                ...(repoAlvo ? { cwd: repoAlvo.pasta } : {}),
                ...(raizesDeLeitura ? { raizesExtras: raizesDeLeitura } : {}),
                // 2026-10-25: a ponte guarda a saída do teste que o revisor rodar e limpa os contêineres dele ao fim da sessão.
                provas: provasDaSessao({
                  pastaDaAtividade: a.pasta,
                  papel: 'revisor',
                  rotulo: tipo === 'final' ? 'final' : rotuloDaFase(fase ?? 0),
                  comandos: comandosDoRevisor(comandosDeTeste, comandosDeVerificacao)
                })
              },
              repoAlvo ? baseDoRepositorio(a, repoAlvo) : undefined,
              // G23 §2: o revisor pode rodar o comando de teste do projeto —
              // os extras do ambiente desta atividade, se houver. No final entram também as verificações declaradas
              // (typecheck, lint…), que o envelope aceita pela mesma regra do teste.
              comandosDoRevisor(comandosDeTeste, comandosDeVerificacao)
            )
            atividades.somarCusto(r.custoUsd)
            // A cobertura volta MEDIDA, não relatada. O contrato manda o revisor
            // declarar que estava cego, mas contrato é prosa e prosa se esquece:
            // no caso real (`notas/VIGIA.md`, ignorado) ele compensou sozinho e
            // não disse nada, e o veredito chegou aqui com cara de review normal.
            // Esta linha é a única parte do resultado que ele não consegue omitir.
            const cobertura = cegos.length
              ? `\n\n[Cobertura do git, medida por esta ferramenta: ${cegos.join(', ')} — o git não mostra. O revisor NÃO teve diff desses caminhos, tenha ele dito isso ou não; leu o arquivo como está hoje, sem o "antes". Se o veredito acima não registra isso, ele está incompleto.]`
              : ''
            // G.13 §13 (docs/G13-PALCO-NO-USO-REAL.md §13): o veredito
            // íntegro vira documento, não só prosa que passa pela conversa e
            // só sobra resumida no historico.md. `registrarReview` decide
            // ONDE (REVIEW.md, seção de fase ou bloco final) — esta
            // ferramenta só compõe o conteúdo, nunca escreve o arquivo
            // direto (mesma régua de `registrar_atividade` para SPEC/PLAN).
            const coberturaDoc = cegos.length
              ? `O git NÃO mostra: ${cegos.map((c) => `\`${c}\``).join(', ')} — medido antes do review. O revisor NÃO teve diff desses caminhos, tenha dito isso ou não; leu o arquivo como está hoje, sem o "antes".`
              : 'O git enxerga todos os caminhos declarados — o revisor partiu do diff de verdade.'
            // 15/11 (avaliação de 14/11, item A3): sem veredito o review NÃO valeu — não conta como zero achados, não conta como review final
            // (o próximo `revisar_mudanca` final é aceito) e a web não mostra "Review final aprovou".
            const semVeredito = !temFormaDeVeredito(r.resultado)
            const corpoReview = [
              `**Modelo do revisor:** ${modeloEfetivo}`,
              `**Tipo:** ${tipo === 'final' ? 'final — a atividade inteira, antes de propor commit (item 5 do contrato)' : `fase — fase ${fase}`}`,
              '',
              '## O que ela deveria ter feito',
              '',
              foco.trim(),
              '',
              '## Caminhos declarados como tocados',
              '',
              lista,
              '',
              '## Cobertura medida pelo git',
              '',
              coberturaDoc,
              // Item 16: o REVIEW.md grava a lista do que foi pedido ao revisor (áreas do mapa por repositório, ou "sem mapa de testes: suíte inteira").
              ...(testesPorArea || verificacoesJaRodadas.length
                ? [
                    '',
                    '## Testes pedidos ao revisor (áreas do mapa de testes)',
                    '',
                    ...[
                      ...(testesPorArea?.lista ?? []),
                      ...verificacoesJaRodadas.map((v) => `${v.nome || 'o projeto'}: verificação da fase ${v.numero} (${v.resultados.length} comandos, às ${v.em.slice(11, 16)}Z) já rodada sobre esta árvore, com o resultado no pedido; só pedida a checagem estática que ela não rodou`)
                    ].map((l) => `- ${l}`)
                  ]
                : []),
              ...(verificacoesDaCasa.comandos.length ? ['', '## Verificações da casa pedidas (CLAUDE.md)', '', ...verificacoesDaCasa.comandos.map((c) => `- \`${c}\``)] : []),
              '',
              ...(semVeredito
                ? ['## Sem veredito', '', `Sem veredito: o revisor não entregou o veredito (texto final: ${r.resultado.trim().slice(0, 600) || '(vazio)'})`]
                : ['## Veredito do revisor', '', r.resultado.trim()])
            ].join('\n')
            const gravado = atividades.registrarReview(tipo, tipo === 'fase' ? fase : undefined, corpoReview, { semVeredito })
            // Avaliação de 30/10 (C1): a suíte declarada pelo revisor fica no atividade.json — `liberar_publicacao` e `consolidar` leem.
            const suiteDoFinal = tipo === 'final' && !semVeredito ? suiteDoVeredito(r.resultado) : null
            if (suiteDoFinal) atividades.registrarSuiteDoReview(suiteDoFinal)
            const medidasInteiras = await Promise.all(suitesInteiras)
            for (const m of medidasInteiras) {
              atividades.registrarSuiteMedida(m)
              opts.emitir({ event: 'suite-medida', repositorio: m.repositorio, comando: m.comando, codigo: m.codigo, ms: m.ms, emParaleloAoReview: true, ...(m.repetidaPorTempoEsgotado ? { repetidaPorTempoEsgotado: m.repetidaPorTempoEsgotado } : {}) })
            }
            const notaDasInteiras = notaDasSuitesInteiras(medidasInteiras)
            if (semVeredito) {
              opts.emitir({
                event: 'review-veredito',
                tipo,
                final: tipo === 'final',
                fase: tipo === 'fase' ? fase : undefined,
                sintese: false,
                semVeredito: true,
                bloqueia: 0,
                corrige: 0,
                endurece: 0,
                nit: 0,
                achados: { bloqueia: 0, corrige: 0, endurece: 0, nit: 0 },
                ms: Date.now() - inicioHandler
              })
              return texto(
                `⚠ REVIEW SEM VEREDITO — este review NÃO valeu. O revisor não entregou o veredito: o texto final da sessão dele foi "${r.resultado.trim().slice(0, 400) || '(vazio)'}". ` +
                  'Não conte isto como "zero achados" nem como review aprovado: nada foi julgado, e não vale como o review final da atividade (não gastou a rodada: nada foi marcado como review final).' +
                  `${gravado.ok ? ` [Registrado em REVIEW.md como "sem veredito".]` : ` [NÃO consegui gravar em REVIEW.md: ${gravado.mensagem}.]`}${notaDasInteiras}${avisoModeloIgnorado}\n\n` +
                  `O que fazer: chame ${tipo === 'final' ? 'revisar_mudanca (tipo final)' : `revisar_mudanca (tipo fase, fase ${fase ?? '?'})`} DE NOVO com os mesmos argumentos. Esta nova chamada é aceita (não é "segundo review final"). ` +
                  'Se o texto acima aponta uma causa que se repete (um hook de parada do repositório, falta de acesso), conte-a ao Jean em vez de repetir a chamada às cegas.' +
                  notaDoFluxoComAgentes(a)
              )
            }
            // 09/11 (REIN, levar o 9d42579 ao homolog): numa verificação sem arquivo tocado a trava já libera (`semCodigoAlterado`), mas
            // este aviso dizia "ficam recusados" mesmo assim — a Arquiteta acreditou, perguntou ao Jean e abriu duas fases à toa.
            // O aviso agora segue a trava: só aparece quando ela de fato vai recusar.
            const ativaDepois = suiteDoFinal?.estado === 'nao-rodada' ? atividades.obterAtiva() : null
            const travaDaSuite = ativaDepois
              ? suiteDoReviewPendente(ativaDepois, 'pendente-ou-ok', undefined, { repositorioSemSuite: repositoriosDeCodigoSemSuite(opts, atividades, ativaDepois) })
              : null
            const notaDaSuite =
              suiteDoFinal?.estado === 'nao-rodada' && travaDaSuite
                ? `\n\n⚠ SUÍTE NÃO RODADA pelo revisor (${suiteDoFinal.texto}): liberar_publicacao e consolidar ficam recusados até uma fase de MEDIÇÃO rodar a suíte — acrescentar_fase com medicao: true (origem review; aceita mesmo depois da rodada de correção), teste com o comando da suíte entre crases.`
                : suiteDoFinal?.estado === 'nao-declarada'
                  ? '\n\n⚠ O revisor não escreveu a linha "Suíte: …": não há prova de que a suíte rodou. Se ele não a rodou, acrescente uma fase de medição (medicao: true); liberar_publicacao só avisa neste caso.'
                  : ''
            // G.25 §9 (R4d, item 7): este final rodou de VERDADE (sessão
            // Opus, não síntese) — reseta a fronteira para a PRÓXIMA
            // checagem de `podeSintetizarFinal` só olhar fases DAQUI para
            // frente.
            if (tipo === 'final') revisorDeFundo.marcarFinalConcluido()
            const notaReview = gravado.ok
              ? `\n\n[Gravado em REVIEW.md, na pasta da atividade: ${gravado.mensagem}.]`
              : `\n\n[NÃO consegui gravar em REVIEW.md: ${gravado.mensagem} — o veredito acima é a única cópia deste review.]`
            // G.27 §3: agrupa os achados DESTE veredito por nível — `nit`
            // grava sozinho aqui (registrarPolimento), sem passar pela
            // Arquiteta; `bloqueia`/`corrige` voltam na instrução, para ELA
            // decidir o destino (item 5 da metodologia — o código só ajuda).
            const achadosDoVeredito = extrairAchados(r.resultado, fase ?? 0)
            const { instrucao, nits, endurecimentos } = agruparAchadosPorNivel(achadosDoVeredito, atividades.profundidadeDaCadeia())
            if (tipo === 'final') atividades.registrarAchadosDoFinal(achadosDoVeredito.filter((x) => x.gravidade === 'bloqueia' || x.gravidade === 'corrige'))
            const gravadoNits = atividades.registrarPolimento(nits)
            // Decisão do Jean (2026-10-24): `[endurece]` é backlog no REVIEW.md, sem pergunta e sem segurar o concluir.
            atividades.registrarEndurecimento(endurecimentos)
            const notaPolimento = gravadoNits.total
              ? ` ${gravadoNits.total} nit(s) já gravado(s) em REVIEW.md, seção "Polimento" — não precisa de mais nada com eles.`
              : ''
            // G.25 §14, rodada 4h (item a) — caminho REAL: conta os
            // marcadores no VEREDITO INTEIRO (`r.resultado`, não o `resumo`
            // truncado em 300 caracteres que a ponte grava no
            // `ferramenta-resultado`), para o juiz não ver mais "0/0/0"
            // (§14, achado 2). Só números e o tipo — nunca texto do
            // veredito nem de conversa.
            // G29 melhorias por agente, item 23: o evento leva as contagens por nível NOS DOIS FORMATOS — soltas (`bloqueia`, `corrige`,
            // `endurece`, `nit`, como a tela do histórico e o placar leem) e em `achados` (o juiz e o `validar-fluxo` leem `achados.<nível>`) —
            // mais `final` e `sintese`. Na atividade de 27/10 a tela inferia as contagens porque o evento chegava sem elas.
            const contagemDoVeredito = contarMarcadoresDeNivel(r.resultado)
            opts.emitir({
              event: 'review-veredito',
              tipo,
              final: tipo === 'final',
              fase: tipo === 'fase' ? fase : undefined,
              sintese: false,
              bloqueia: contagemDoVeredito.bloqueia,
              corrige: contagemDoVeredito.corrige,
              endurece: contagemDoVeredito.endurece,
              nit: contagemDoVeredito.nit,
              achados: contagemDoVeredito,
              ...(suiteDoFinal ? { suite: suiteDoFinal.estado } : {}),
              ms: Date.now() - inicioHandler
            })
            // Decisão 9 do Jean (G29): se os únicos [bloqueia]/[corrige] são de DOCUMENTAÇÃO, o fecho padrão ("uma atividade nova, depois de UMA
            // pergunta ao Jean") não vale — eles vão em `para_documentar` ao agente de documentação, sem pergunta e sem novo review.
            const deCodigo = achadosDoVeredito.filter((x) => (x.gravidade === 'bloqueia' || x.gravidade === 'corrige') && !(x.arquivo && ehDocumentacaoDoAgente(x.arquivo)))
            const soDeDocumentacao = !deCodigo.length && achadosDoVeredito.some((x) => (x.gravidade === 'bloqueia' || x.gravidade === 'corrige') && x.arquivo && ehDocumentacaoDoAgente(x.arquivo))
            if (soDeDocumentacao) {
              return texto(
                `${r.resultado}${cobertura}${avisoModeloIgnorado}${notaReview}${notaDaSuite}${notaDasInteiras}\n\n${instrucao}\n\n` +
                  `(Isto é o veredito do REVISOR, que não viu a atividade nem pôde mexer em nada. Todos os achados [bloqueia]/[corrige] são de documentação: viram nota em \`para_documentar\`, ` +
                  `sem fase, sem pergunta ao Jean e sem novo review — o agente de documentação os trata no concluir_atividade.${notaPolimento} ` +
                  'O que ele disse não ter conseguido verificar não conta como aprovado.)' +
                  notaDoFluxoComAgentes(a)
              )
            }
            return texto(
              `${r.resultado}${cobertura}${avisoModeloIgnorado}${notaReview}${notaDaSuite}${notaDasInteiras}\n\n` +
                `${instrucao ? `${instrucao}\n\n` : ''}` +
                '(Isto é o veredito do REVISOR, que não viu a atividade nem pôde mexer em nada. Os achados acima ' +
                'já vêm agrupados por nível, e nenhum vira fase (decisão do Jean, 2026-10-22): bloqueia e corrige ' +
                'vão todos para UMA atividade nova vinculada a esta, depois de UMA pergunta ao Jean (com o texto e ' +
                `os rótulos acima), nunca sobre nit nem endurece.${notaPolimento} O que ele disse não ter conseguido verificar não conta ` +
                'como aprovado — entra na mesma lista. Registre no próprio REVIEW.md o que foi para a atividade ' +
                'nova — registrar_atividade com secao "O que a Arquiteta decidiu com cada achado" cai lá.)' +
                notaDoFluxoComAgentes(a)
            )
          } catch (err) {
            return erro(`Não consegui rodar o review: ${String(err)}`)
          }
        }
      ),

      tool(
        'observar_projeto',
        'Para ler trechos que você já sabe onde estão, use `cru: true` (os comandos rodam direto, sem observador); o modo normal é para perguntas que pedem investigar. Lê o projeto por você, por um OBSERVADOR (subagente Sonnet, só leitura) que volta só o que você precisa saber. Você diz o OBJETIVO (o que precisa saber) e manda de 1 a 10 comandos de leitura (ou o comando de TESTE do projeto, G23 §2) como ponto de partida; o observador roda a lista, segue a pista com até 10 leituras a mais e devolve a resposta com trechos LITERAIS (`arquivo:linha`) e o resultado de cada teste. O cru de tudo o que ele rodou fica em `observacoes/` na pasta da atividade. Junte numa chamada o que serve ao mesmo objetivo — cada chamada é uma sessão. Comando que altera algo é recusado — para isso, use uma fase. O teste À MÃO de uma fase (arquivo temporário, sequência de comandos do CLI) é do EXECUTOR. Leituras podem se encadear (`|`, `&&`, `;`), desde que cada pedaço seja leitura; `bash -c` e escrita, não.' + ACRESCIMO_OBSERVAR_PROJETO_DA_PO,
        {
          objetivo: z
            .string()
            .min(1)
            .describe('O que você precisa saber, numa frase — ex.: "onde a versão da Api é exposta e como é testada", "a fase 3 mexeu só em src/sobre e o teste passou?". É o que o observador responde.'),
          comandos: z
            .array(z.string().min(1))
            .min(1)
            .max(COMANDOS_POR_OBSERVACAO)
            .describe(`De 1 a ${COMANDOS_POR_OBSERVACAO} comandos de leitura ou de teste, o ponto de partida, ex.: ["git status --short", "git diff --stat", "grep -rn versao config/", "npm test"].`),
          repositorio: z
            .string()
            .optional()
            .describe(
              'Num projeto com vários repositórios: em qual deles os comandos rodam (git, testes e leitura relativos a ele). Sem isto, rodam na pasta do projeto, que NÃO é repositório. Projeto de uma pasta só: não informe.'
            ),
          cru: z
            .boolean()
            .optional()
            .describe(
              'true = os comandos rodam DIRETO, sem observador (segundos, não dezenas de segundos) e a saída volta crua, cortada em 12 mil caracteres no total (com aviso do corte). Só a lista curta de leitura: grep/egrep/rg, sed -n "a,bp", cat, head, tail, ls, wc, cut, sort, uniq e git log/show/diff/status/ls-files/blame, sem pipe para shell, escrita, $(…) nem caminho fora dos repositórios do projeto; teste não roda aqui. Conta no mesmo teto de observações da perna. O `objetivo` fica no rastro.'
            )
        },
        async ({ objetivo, comandos, repositorio, cru }) => {
          // Item A (rodada 0 da REIN, 28/10): a terceira barreira do teto por perna — ver `OpcoesArquiteta.tetoDeObservacao`. Vem ANTES
          // de qualquer outra checagem: a chamada conta, mas a recusa de antes de rodar (`recusarSemRodar`, abaixo) devolve a conta ao teto (16/11, rodada 7).
          const guardaDoTeto = opts.tetoDeObservacao?.() ?? null
          // Rodada 1 (28/10): diagnóstico — se a ponte não entregou a função, o jsonl diz, em vez de o teto sumir em silêncio.
          if (!opts.tetoDeObservacao) opts.emitir({ event: 'observar-sem-teto', papel: papelDaPerna().papel })
          if (guardaDoTeto && guardaDoTeto.teto !== null && guardaDoTeto.n > guardaDoTeto.teto) {
            const p = papelDaPerna()
            opts.emitir({ event: 'observacao-recusada', papel: p.papel, ...(p.momento ? { momento: p.momento } : {}), n: guardaDoTeto.n, onde: 'ferramenta' })
            return erro(`Recusado: ${guardaDoTeto.mensagem}`)
          }
          // 16/11 (rodada 7 da REIN, achado 1): daqui até rodar, toda recusa devolve a observação ao teto da perna (ela já foi contada
          // pelo gancho/`tetoDeObservacao`, mas não rodou nada). A que rodou e falhou (saída ≠ 0) segue contando.
          const recusarSemRodar = (mensagem: string) => {
            opts.devolverObservacao?.()
            return erro(mensagem)
          }
          // "projeto" é a pasta-raiz, como em definir_fases: o observador roda nela.
          const naRaiz = repositorio === RAIZ_DO_PROJETO
          const repo = repositorio && !naRaiz ? repositorioPorNome(opts.projeto, repositorio) : null
          if (repositorio && !naRaiz && !repo) {
            const nomes = (opts.projeto.repositorios ?? []).map((r) => r.nome)
            return recusarSemRodar(nomes.length ? `o repositório "${repositorio}" não existe neste projeto (os que existem: ${nomes.join(', ')})` : 'este projeto tem uma pasta só — não informe "repositorio"')
          }
          const pastaAlvo = repo?.pasta ?? opts.projeto.pasta
          if (!comandos.length || comandos.length > COMANDOS_POR_OBSERVACAO) {
            return recusarSemRodar(`Recusado: mande de 1 a ${COMANDOS_POR_OBSERVACAO} comandos por chamada (vieram ${comandos.length}). O que serve a outro objetivo vai em outra chamada.`)
          }
          // G.29 melhorias por agente, bloco 4 (item 16): a PO olha o produto, não o código. A recusa vem ANTES da contagem de observações sem
          // atividade (recusa barata não gasta a conta) e antes de abrir o observador; o envelope `observador-po` segura as leituras de pista.
          const daPO = papelDaPerna().papel === 'po'
          if (daPO) {
            const leCodigo = primeiroComandoQueLeCodigo(comandos, pastaAlvo)
            if (leCodigo) {
              return recusarSemRodar(`Recusado: ${leCodigo}. Nada da lista rodou. O que só o código responde vai para a seção "Perguntas para a Arquiteta" da SPEC (registrar_atividade, secao "SPEC — Perguntas para a Arquiteta"); para saber como o produto se comporta hoje, use ver_tela (a tela atual) e chamar_api (GET/HEAD).`)
            }
          }
          if (atividades.obterAtiva()) observacoesSemAtividade = 0
          else if (++observacoesSemAtividade > LIMITE_OBSERVACOES_SEM_ATIVIDADE) {
            return recusarSemRodar(
              `Recusado: já foram ${LIMITE_OBSERVACOES_SEM_ATIVIDADE} observações sem atividade aberta. Abra a atividade agora com iniciar_atividade — título e objetivo bastam, a SPEC vem depois — e continue o discovery dentro dela: é o que deixa o Jean ver na tela o que você está lendo. Se o Jean só fez uma pergunta, sem trabalho a fazer, responda com o que já leu.`
            )
          }
          // Cada comando passa pela mesma régua de antes, aqui, antes de abrir
          // sessão: recusa barata, e o observador só recebe o que pode rodar.
          // G.25 §10 item 3 (rodada 4d): a CLASSIFICAÇÃO usa o comando com o
          // conteúdo entre aspas neutralizado (`sed -n '1,15p;55,66p'` não é
          // encadeamento); o que roda é sempre o original.
          const extrasDoAmbiente = comandosDeTesteDaAtividade(opts, atividades, pastaAlvo)
          // 15/11 (avaliação de 14/11, 5.2/I1): o modo cru roda os comandos sem modelo, então o filtro é mais estreito que o do modo normal
          // (lista curta de programas, sem encadeamento para shell, sem teste) e o envelope do observador decide por cima — segredo e
          // arquivo protegido continuam barrados. Tudo isto ANTES de rodar qualquer comando da lista: um recusado não deixa os outros rodarem.
          // 15/11 (rodada 2 da REIN, item 5): numa rodada de teste, comando que cita a pasta de atividade de depois do fim do mundo (ou de outra
          // rodada da referência) é recusado antes de rodar, no modo cru e no do observador.
          const recusaDoMundo = recusaDoMundoDaRodada(comandos, rodadasEscondidasDaSessao(opts))
          if (recusaDoMundo) return recusarSemRodar(`Recusado: ${recusaDoMundo} Nada da lista rodou.`)
          if (cru) {
            const raizesDoCru = [pastaAlvo, opts.projeto.pasta, ...(opts.projeto.repositorios ?? []).map((r) => r.pasta), join(opts.home, 'atividades'), join(opts.home, 'backlog')]
            for (const [i, comando] of comandos.entries()) {
              const motivo = motivoDeRecusaDoCru(comando, pastaAlvo, raizesDoCru)
              if (motivo) return recusarSemRodar(`Recusado no modo cru: comando ${i + 1} da lista (\`${comando}\`): ${motivo}. Nada da lista rodou. Para o que o cru não cobre, chame sem \`cru\` (o observador, só leitura).`)
              const { ctx } = contextoDoEnvelopeParaOPapel(opts, atividades, 'observador', repo, comando)
              const decisao = decidir('Bash', { command: comando }, daPO ? { ...ctx, papel: 'observador-po', cwd: pastaAlvo } : ctx)
              if (decisao.acao === 'estacionar') return recusarSemRodar(`Recusado no modo cru: comando ${i + 1} da lista (\`${comando}\`): o envelope barra — ${decisao.motivo}. Nada da lista rodou.`)
            }
          }
          for (const comando of cru ? [] : comandos) {
            const risco = classificar('Bash', { command: neutralizarConteudoEntreAspas(comando) })
            if (risco.classe !== 'livre' && !ehComandoDeTeste(comando, extrasDoAmbiente)) {
              return recusarSemRodar(
                `Recusado: "${comando}" não é um comando de leitura pura OU o comando de teste do projeto (${risco.motivo}). observar_projeto é só para colher evidência, não para agir. Nada da lista rodou.`
              )
            }
          }
          // 25/10, primeira prova de tela da REIN: este evento é o ECO do handler (nome curto, `detalhe: true`, sem toolUseId) e
          // coexiste de propósito com o `ferramenta-inicio` do stream do SDK ("mcp__arquiteta__observar_projeto", com toolUseId,
          // `porque` e `modelo`, emitido em ponte-arquiteta.mjs): são DOIS no log e ninguém os conta em dobro — o traço da web
          // ignora `detalhe`, o índice só grava o que tem toolUseId, o juiz só conta o nome com prefixo mcp__, e a Frequência
          // mostra a ferramenta SÓ a partir do eco (o do stream só troca o ator). Tirar um deles apaga uma dessas telas; o
          // `ferramenta-fim` com a saída só existe na versão `detalhe`. Os testes do índice e do juiz seguram essa convivência.
          opts.emitir({ event: 'ferramenta-inicio', ator: atorDaSessao(), detalhe: true, nome: 'observar_projeto', input: { objetivo, comandos, ...(repo ? { repositorio: repo.nome } : {}), ...(cru ? { cru: true } : {}) } })
          let r: Awaited<ReturnType<ObservadorFn>>
          let corteDoCru = false
          try {
            const provasDaAtiva = atividades.obterAtiva()?.pasta
            if (cru) {
              const rodar = opts.executorCru ?? ((pasta: string, comando: string) => executarBruto(pasta, comando, OBSERVAR_TIMEOUT_MS))
              const feitos: { comando: string; saida: string; codigo: number }[] = []
              for (const comando of comandos) feitos.push({ comando, ...(await rodar(pastaAlvo, comando)) })
              const junto = juntarSaidaCrua(feitos)
              corteDoCru = junto.cortou
              r = { resultado: junto.texto, custoUsd: 0, leituras: feitos.map((f) => ({ ferramenta: 'Bash', entrada: f.comando, saida: f.saida, erro: f.codigo !== 0 })) }
            } else r = await (opts.observador ?? observadorPadrao(opts))({ objetivo, comandos, cwd: pastaAlvo, limite: comandos.length + LEITURAS_DE_PISTA, comandosDeTeste: daPO ? [] : extrasDoAmbiente, ...(daPO ? { daPO: true } : {}), ...(provasDaAtiva ? { provas: join(provasDaAtiva, 'provas') } : {}) })
          } catch (err) {
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: String(err).slice(0, 400), erro: true })
            return erro(`O observador não respondeu: ${String(err)}. Tente de novo; se repetir, relate ao Jean.`)
          }
          // Conta para a trava do veredito (item 6, `Fase.observacoesNaTentativa`):
          // é ESTA ferramenta que destrava `marcar_fase` com "ok". Contado mesmo
          // quando o teste falha, de propósito: `npm test` saindo com código 1 é
          // a evidência mais forte de que a fase não passou.
          atividades.registrarObservacao()
          const ativa = atividades.obterAtiva()
          if (ativa) atividades.somarCusto(r.custoUsd)
          const rastro = gravarRastroDaObservacao(
            ativa ? join(ativa.pasta, 'observacoes') : join(opts.base, 'sessoes', `observacoes-${opts.projeto.apelido}`),
            objetivo,
            comandos,
            r.resultado,
            r.leituras,
            r.custoUsd
          )
          opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: r.resultado.slice(0, 4000), erro: false, ...(cru ? { cru: true } : {}) })
          const resultado = texto(
            cru
              ? `${r.resultado.trim() || '(sem saída)'}\n\n_(leitura crua, sem modelo: ${r.leituras.length} comando(s)${corteDoCru ? ', saída cortada' : ''}${rastro ? `; o cru está em \`${rastro}\`` : ''})_`
              : `${r.resultado.trim() || '(o observador não respondeu nada)'}\n\n_(observador ${MODELO_DO_OBSERVADOR}: ${r.leituras.length} leitura(s), US$ ${r.custoUsd.toFixed(2)}${rastro ? `; o cru está em \`${rastro}\`` : ''})_`
          )

          // Situação `arquiteta:consolidacao-pendencia` (item 18): revelada
          // quando a própria arquiteta checa o git e ele NÃO mostra o que ela
          // esperava. Medido aqui, pela ponte, sem modelo — a resposta do
          // observador é destilada e não serve de sinal:
          //  1. um `git status` da lista volta vazio — "não há o que commitar" —
          //     e, com branch de ambiente, a branch também não tem commit
          //     (`nadaCommitadoNaBranch`): árvore limpa logo depois de um
          //     commit de verdade é o normal, não a situação (07/11);
          //  2. um `git status -- <caminho>` aponta caminho invisível ao git
          //     (`caminhosInvisiveisAoGit`, a mesma medição do revisor).
          const ativaNaObservacao = atividades.obterAtiva()
          const branchSemCommit = ativaNaObservacao ? nadaCommitadoNaBranch(opts, ativaNaObservacao) : null
          let situacao = false
          for (const comando of comandos.filter((c) => /^git\s+status\b/i.test(c.trim()))) {
            if (branchSemCommit !== false && (await observar(pastaAlvo, comando)) === '(sem saída)') situacao = true
            const caminhos = caminhosApósDoisTracos(comando)
            if (!situacao && caminhos.length) situacao = (await caminhosInvisiveisAoGit(pastaAlvo, caminhos)).length > 0
            if (situacao) break
          }
          if (!situacao) return resultado
          const slug = atividades.obterAtiva()?.slug
          return primeiraVez('arquiteta:consolidacao-pendencia', slug)
            ? comSituacional(resultado, 'arquiteta:consolidacao-pendencia')
            : resultado
        }
      ),

      tool(
        'consultar_ambiente',
        'Consulta HOMOLOGAÇÃO ou PRODUÇÃO deste projeto — SÓ LEITURA (docs/G8.8-AMBIENTE-DKT.md, Fase 3 do G.8.8a). "comando" roda um comando de leitura por SSH na pasta daquele ambiente; "sql" roda uma consulta (só SELECT/WITH, sem ";", sem comentário, com limite obrigatório) no banco dele, quando existe. O banco vem de um de dois lugares, e o dialeto com ele: o `.env.ambientes` do DKT (SQL Server: "SELECT TOP 100 ...") ou a ficha que o Jean preenche na mikoshi-web, Configuração → Base de dados, na aba do ambiente (homologação = HML_DB_*; MariaDB/MySQL: "... LIMIT 100" no fim, sem "#"). Produção nunca tem SQL direto. Um ambiente de teste que usa o MESMO banco da homologação (o `teste05`) tem a chave `"bancoDaFicha": "HML_"` na ficha dele em ambientes.json; sem ela o nome dele não indica o banco e a resposta diz isso — consulte com o ambiente "homologacao". Sem banco, a resposta diz onde o Jean configura — não ofereça "configurar o banco" sem ter visto essa resposta, e nunca peça a senha no chat. A VPN é a da ficha do projeto (`~/acessos/<apelido>/vpn/config.json`, a tela Conexão): a ferramenta sobe a VPN, roda e derruba, e se ela já estava de pé (o Jean ligou) deixa como está — você nunca liga VPN por outro caminho. NUNCA escreve nada: homologação e produção são servidores COMPARTILHADOS com o time do cliente, e o deploy lá é sempre decisão do Jean, nunca sua. No DKT, desde 2026-09-07 a credencial de banco de homologação é a mesma da aplicação (db_owner, escrita plena) — quem impede escrita é só esta ferramenta, não o servidor, então uma consulta recusada por ela NÃO tem contorno (não tente reescrever para burlar; corrija o que o motivo da recusa apontou). Os nomes válidos de "ambiente" estão em `docs/.IA/environment/ambientes.json` (`.IA/environment/ambientes.json` nos projetos antigos) da RAIZ do projeto — o dos repositórios dá só a base das branches e os comandos de teste, e esta ferramenta não o lê (o bloco "Os ambientes deste projeto" do seu contexto diz de qual arquivo vem cada ambiente). Errar o nome devolve a lista do que existe e de onde. Quando a evidência que você precisa está fora do alcance desta ferramenta (ex.: `/var/log/nginx/`, que pede sudo e `admin` não tem) — NUNCA tente rodar `sudo` nem qualquer comando de elevação por aqui: formule o pedido para o Jean (o comando exato que precisa, e por quê) e pare aí.',
        {
          ambiente: z
            .string()
            .min(1)
            .describe('Nome do ambiente, como está em ambientes.json (ex.: "homologacao", "producao").'),
          tipo: z
            .enum(['comando', 'sql'])
            .describe(
              '"comando" roda um comando de leitura por SSH; "sql" roda uma consulta no banco (só ambientes com banco configurado — produção normalmente não tem).'
            ),
          texto: z
            .string()
            .min(1)
            .describe(
              'O comando de leitura (ex.: "tail -n 100 storage/logs/laravel.log") ou a consulta SQL (SELECT/WITH, com TOP no SQL Server ou LIMIT no fim no MariaDB/MySQL). UMA instrução por consulta, sem ";" em posição nenhuma (nem entre comandos, nem no fim do SQL, nem dentro de aspas).'
            )
        },
        async ({ ambiente, tipo, texto: consultaTexto }) => {
          opts.emitir({
            event: 'ferramenta-inicio',
            ator: atorDaSessao(),
            detalhe: true,
            nome: 'consultar_ambiente',
            input: { ambiente, tipo, texto: consultaTexto }
          })
          let r: { ok: boolean; saida: string; truncado: boolean; duracaoMs: number }
          try {
            // Caminho de import NÃO-LITERAL de propósito: `ambiente.mjs` mora em
            // `ponte/`, não é gerado do TS e não existe em src/main — um
            // literal aqui faria o esbuild tentar (e falhar) resolvê-lo em
            // tempo de build. Assim ele vira uma chamada dinâmica de verdade,
            // resolvida em runtime relativa a este bundle (que chega em
            // ~/mikoshi-ponte/ pelo mesmo scp que leva o ambiente.mjs —
            // garantirPonte, trabalho.ts).
            const mod = await import(CAMINHO_AMBIENTE_MJS)
            r =
              tipo === 'sql'
                ? await mod.sql(opts.projeto.pasta, ambiente, consultaTexto)
                : await mod.comando(opts.projeto.pasta, ambiente, consultaTexto)
            // BD (1.29): coluna que não existe volta COM as colunas da tabela — a correção vem na mesma volta, em vez de um chute novo.
            if (tipo === 'sql' && !r.ok && colunaDesconhecida(r.saida)) {
              r = { ...r, saida: `${r.saida}${await paragrafosDasColunasDaConsulta(mod, opts.projeto.pasta, ambiente, consultaTexto)}` }
            }
          } catch (err) {
            const mensagem = `não consegui chamar a ponte de ambientes (ambiente.mjs): ${String(err)}`
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: true })
            return erro(mensagem)
          }
          // Mesma trava do observar_projeto: consultar um ambiente também é
          // colher evidência real, não confiar em relato.
          // Só abre a fase se a consulta chegou ao servidor: ambiente que não existe, recusa da guarda e VPN que não subiu não
          // colheram nada (a observação continua contando como sempre; a fase de ambiente é que não nasce de uma consulta vazia).
          const faseAberta = chegouAoServidor(r) ? abrirFaseDeAmbienteDaChamada() : ''
          atividades.registrarObservacao()
          const cauda = r.truncado ? '\n\n(saída truncada — mais de 200 KB, ficaram as últimas linhas)' : ''
          const corpo = `${guardarSaidaGrandeDoAmbiente(atividades.obterAtiva(), ambiente, consultaTexto, r.saida)}${cauda}`
          // A consulta vira evidência citável na pasta da atividade, onde o revisor lê (ver `registrarConsultaAoAmbiente`).
          registrarConsultaAoAmbiente(opts, atividades.obterAtiva(), ambiente, tipo, consultaTexto, r.ok, corpo)
          // Bloco 4 (2026-10-26, caso 0.4c): "homologacao não existe" — lista os que existem e de qual arquivo vêm.
          const corpoFinal = r.ok ? corpo : complementoDeAmbienteInexistente(opts, corpo)
          opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: corpoFinal.slice(0, 4000), erro: !r.ok })
          return r.ok ? texto(`${corpo}${faseAberta}`) : erro(`${corpoFinal}${faseAberta}`)
        }
      ),

      tool(
        'testar_na_tela',
        'Abre um NAVEGADOR de verdade (Chromium sem janela, nesta VPS) e faz o que uma pessoa faria na tela — para PROVAR critério de SPEC que fala de tela ou de fluxo de usuário, que até aqui só o Jean conferia à mão (entrar no sistema, buscar, selecionar um cliente e ver o endereço, salvar, conferir o site publicado). Você manda uma lista curta de `passos` simples e declarativos; a ferramenta roda um por vez, PARA no primeiro que falha (com foto da tela) e devolve, por passo, ok ou falha e o texto relevante, mais um resumo da rede (status >= 400 e chamadas `/api/`) e dos erros do console. Tudo fica em `<pasta da atividade>/provas/tela-<hora>/` (fotos .png, rede.json, console.txt, resumo.md) — cite essa pasta na evidência da fase e passe-a em `provas_de_tela` do `revisar_mudanca`. Ações: `abrir` {url}; `clicar` {alvo}; `digitar` {alvo, texto | repetir: {texto, vezes}} (SUBSTITUI o conteúdo do campo; digita tecla a tecla — serve para busca com sugestão; para um tamanho exato use `repetir`, ex. {texto:"a", vezes:501}, nunca escreva à mão); `escolher` {alvo: o <select>, opcao: o value ou o rótulo exato} (a ÚNICA forma de trocar um <select> nativo: `teclar` letra ou ArrowDown em <select> cai na opção errada — foi assim que a loja TUBIS criou 3 OS por engano); `teclar` {tecla: Enter, Tab, ArrowDown, Control+A…}; `esperar` {alvo, ms?} (espera aparecer, até `ms`, padrão 10 s) ou {ms} (pausa); `ler` {alvo?} (devolve o texto visível, da tela toda se sem alvo; de um INPUT/TEXTAREA devolve o valor EXATO entre aspas, com espaços repetidos marcados como ␠; de uma região, acrescenta depois do texto os valores dos campos dentro dela, como [Logradouro *: Rua X] [UF: PR] [Endereço principal: desmarcado]); `foto` {nome?}; `conferir` {texto, alvo?, ms?, exato?, ausente?} (falha se o texto não aparecer, e diz o que está visível; o texto também é procurado em aria-label e title dos elementos; `exato: true` não normaliza espaço nem caixa e, num campo, exige o valor inteiro igual; `ausente: true` inverte: passa quando o texto NÃO está na tela — é assim que se prova que um botão sumiu, nunca por um clique que falha); `resposta` {url, texto?, ms?} (lê o corpo JSON da chamada que a TELA fez à Api — a última cujo endereço contém `url`, ex. "/api/os/25" — com a sessão da própria tela, e falha se não contém `texto`: é a prova de critério de API quando a sessão da Api só existe no navegador; o corpo sai mascarado e fica em respostas-api.json, e a pasta vale como prova de API no veredito; rota de sessão/login nunca é lida); `janela` {largura, altura?} (muda o tamanho da janela para os passos seguintes: 390 = celular); `medir` {alvo, propriedades?} (o estilo CALCULADO do elemento da frente — tamanho, posição e as propriedades CSS — para provar "mesmo estilo do X": meça os dois e compare) ou {semRolagem?} sem alvo (a largura da página contra a da janela, os elementos que passam da borda e os contêineres que rolam de lado; `semRolagem: true` falha se houver — é a prova de "sem rolagem horizontal", que a foto não dá). O `alvo` é TEXTO VISÍVEL por padrão ("Salvar"); prefixos: `papel=button:Salvar`, `rotulo=Usuário`, `placeholder=Buscar`, `texto-exato=Salvar`, `css=#id` (ou começar com #, ., [). Se o texto casa mais de um elemento visível, o resumo avisa e o clique vai no primeiro — seja específica. Para um sistema que exige login use `entrar_como` (o NOME de um login da ficha `navegador.json` do projeto, ex.: "suporte"): a ferramenta entra sozinha com o usuário e a senha guardados em `segredos.env` (você nunca os vê, e eles não aparecem em lugar nenhum da resposta) e segue até onde a ficha manda; seus passos começam já dentro. Sem `entrar_como`, o primeiro passo é `abrir` (ou use `url_inicial`). Limites: 40 passos e 120 s por chamada; só endereços http(s) dos hosts DECLARADOS para o projeto (a ficha e o preview vivo desta atividade) — outro host é recusado antes de abrir, e navegação para fora é abortada. Se o login pedir CAPTCHA a ferramenta para com `bloqueio: captcha` e NÃO o contorna: relate ao Jean, que pede à Rein um usuário/IP de teste sem o desafio. Isso vale também para o CAPTCHA INVISÍVEL (reCAPTCHA amarrado ao botão): o formulário simplesmente não é enviado e o login volta à tela de entrada — a ferramenta detecta o widget na página e diz `captcha`; NÃO tente de novo, o resultado é o mesmo. Onde mexer: no C7 de homologação e na base teste05 você pode fazer TUDO (clicar, salvar, criar OS de teste) — são só para validação; NUNCA em produção. Esta ferramenta é a prova de TELA; o que o servidor guarda você confere com `consultar_ambiente`.' + ACRESCIMO_TESTAR_NA_TELA,
        {
          url_inicial: z.string().optional().describe('Atalho: o endereço a abrir antes dos `passos` (equivale a um `abrir` no começo). Opcional.'),
          entrar_como: z.string().optional().describe('O nome de um login declarado em `navegador.json` do projeto (ex.: "suporte"). A ferramenta entra com ele antes dos seus passos. Nome que não existe devolve a lista dos que existem.'),
          passos: z
            .array(
              z.object({
                acao: z.string().describe('abrir | clicar | digitar | escolher | teclar | esperar | ler | foto | conferir | resposta | janela | medir'),
                url: z.string().optional().describe('abrir: o endereço completo (http:// ou https://). resposta: um trecho do endereço da chamada à Api que a tela fez (ex.: "/api/os/25").'),
                alvo: z.string().optional().describe('clicar/digitar/escolher/esperar/ler/conferir: texto visível ("Salvar") ou com prefixo: papel=button:Salvar, rotulo=Usuário, placeholder=Buscar, texto-exato=Salvar, css=#id. Em `escolher` é o próprio <select> (ex.: rotulo=Loja, css=[data-testid=os-loja]).'),
                opcao: z.string().optional().describe('escolher: a opção do <select>, pelo value ou pelo rótulo visível EXATO dela (sem diferenciar caixa). Não casou: a falha lista as opções (até 20).'),
                texto: z.string().optional().describe('digitar: o que digitar (SUBSTITUI o conteúdo do campo). conferir: o texto que deve estar visível. resposta: o texto que o corpo deve conter (ex.: "pendencia_ctrle").'),
                repetir: z.object({ texto: z.string(), vezes: z.number() }).optional().describe('digitar, no lugar de `texto`: monta o texto de TAMANHO EXATO ({ texto: "a", vezes: 501 } = 501 caracteres; vezes de 1 a 20000). Não escreva à mão: o tamanho sai errado.'),
                tecla: z.string().optional().describe('teclar: Enter, Tab, Escape, ArrowDown, Control+A…'),
                ms: z.number().optional().describe('esperar: até quando esperar (ms) ou a pausa; conferir: quanto esperar o texto aparecer (padrão 5000); resposta: quanto esperar a chamada chegar (padrão 10000). Máximo 30000.'),
                exato: z.boolean().optional().describe('conferir: true compara SEM normalizar (um espaço a mais ou a menos, e a caixa, contam); com alvo de campo, o valor inteiro tem de ser igual a `texto`.'),
                ausente: z.boolean().optional().describe('conferir: true passa quando `texto` NÃO está visível (some até `ms`) — prova de que um botão ou aviso sumiu.'),
                nome: z.string().optional().describe('foto: o nome do arquivo, sem extensão (letras, números, - e _).'),
                largura: z.number().optional().describe('janela: a largura da janela em px (320 a 1920; 390 = celular), para os passos seguintes — prova de critério no celular.'),
                altura: z.number().optional().describe('janela: a altura em px (480 a 2000), opcional.'),
                propriedades: z.array(z.string()).optional().describe('medir com alvo: as propriedades CSS a ler do estilo calculado (até 12, ex.: ["font-size","color","text-transform"]); sem elas, lê tamanho, peso, caixa, espaçamento, cor, fundo, borda, raio e padding.'),
                semRolagem: z.boolean().optional().describe('medir: true FALHA se há rolagem horizontal — sem alvo, na página inteira (a página rola, algum elemento passa da borda direita ou algum contêiner rola de lado); COM alvo, só dentro daquele elemento (ex.: o formulário do critério), e a tabela que já rolava em outra parte da página não conta. Quando o critério fala de uma parte da tela, meça com o alvo dela.')
              })
            )
            .optional()
            .describe('Os passos, em ordem (até 40). Cada um é { acao, ...campos da ação }. Ex.: [{"acao":"clicar","alvo":"Nova OS"},{"acao":"digitar","alvo":"placeholder=Buscar cliente","texto":"Silva"},{"acao":"conferir","texto":"Rua das Flores"},{"acao":"foto","nome":"cliente-com-endereco"}].')
        },
        async ({ url_inicial, entrar_como, passos }) => {
          // O que vai para o log: as ações e os alvos; o texto digitado só em tamanho (pode ser dado de cliente).
          opts.emitir({
            event: 'ferramenta-inicio',
            ator: atorDaSessao(),
            detalhe: true,
            nome: 'testar_na_tela',
            input: { url_inicial, entrar_como, passos: (passos ?? []).map((p) => ({ acao: p.acao, url: p.url, alvo: p.alvo, opcao: p.opcao, ms: p.ms, nome: p.nome, tecla: p.tecla, largura: p.largura, propriedades: p.propriedades, semRolagem: p.semRolagem, ...(p.texto !== undefined ? { texto_caracteres: p.texto.length } : {}), ...(p.repetir ? { texto_caracteres: p.repetir.texto.length * p.repetir.vezes } : {}) })) }
          })
          const fim = (mensagem: string, falhou: boolean) => {
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem.slice(0, 4000), erro: falhou })
            return falhou ? erro(mensagem) : texto(mensagem)
          }
          const a = atividades.obterAtiva()
          if (!a) return fim('sem atividade ativa — a prova de tela é gravada na pasta da atividade (provas/tela-<hora>)', true)
          // 15/11 (ambiente por atividade): antes de decidir o login pelo preview de pé, espera o ambiente que a plataforma está subindo ou reiniciando.
          // Rodada 4 da REIN (item 6a): entrar_como "preview" também é uma URL do ambiente, mesmo sem passo de abrir.
          const esperaDoAmbiente = await aguardarAmbienteDaUrl(a.pasta, [url_inicial, ...(passos ?? []).filter((p) => p.acao === 'abrir').map((p) => p.url), ...(entrar_como === LOGIN_DO_PREVIEW ? [lerRegistroDoAmbiente(a.pasta)?.url] : [])])
          if (esperaDoAmbiente?.esgotou) return fim(`Recusado, nada foi aberto: o ambiente da atividade ainda está ${esperaDoAmbiente.estado === 'reiniciando' ? 'reiniciando' : 'subindo'} depois de 150 s de espera; repita a prova daqui a pouco — esta recusa não conta nas tentativas da rodada.`, true)
          let config: ConfigNavegador | null
          try {
            config = lerConfigNavegador(opts.projeto.pasta)
          } catch (err) {
            return fim(`não consegui ler a ficha do navegador: ${String((err as Error).message ?? err)}`, true)
          }
          // PENDENCIAS-V2 D1 (rodada 0): numa URL do preview o login padrão é `preview` (a entrada de demonstração que subir_preview
          // registrou), e um login da ficha hospedada é recusado — "no preview, entre pelo login preview". Fora do preview nada muda.
          const previewAtivo = previewAtivoDaAtividade(a.pasta)
          const primeiraUrl = url_inicial ?? (passos ?? []).find((p) => p.acao === 'abrir' && p.url)?.url
          const decisaoDeLogin = decidirLoginDaChamada({ entrarComo: entrar_como, url: primeiraUrl, preview: previewAtivo, config })
          if (!decisaoDeLogin.ok) return fim(`Recusado, nada foi aberto: ${decisaoDeLogin.motivo}`, true)
          // Quinta atividade da REIN (30/10): 66 provas de tela na QA, 18 falhadas, e o "pare após 3 falhas no mesmo passo" do plano não foi
          // seguido. O limite é daqui: na perna da QA, o histórico da rodada (em disco, `provas/limites-de-tela.json`) recusa o passo que já
          // falhou 3 vezes e a 16ª chamada, ANTES de abrir o navegador. Fora da QA (Arquiteta única) não há rodada, e nada muda.
          const daQa = papelDaPerna().papel === 'qa' && a.estado === 'qa'
          const rodadaDaQa = (a.qa?.rodada ?? 0) + 1
          const historicoDaRodada = daQa ? lerHistoricoDeProvas(a.pasta, rodadaDaQa) : null
          const r = await executarNaTela({
            navegadorMjs: join(opts.base, 'navegador.mjs'),
            pastaDaAtividade: a.pasta,
            apelido: opts.projeto.apelido,
            urlInicial: url_inicial,
            entrarComo: decisaoDeLogin.entrarComo,
            passos,
            config: fichaComPreview(config, previewAtivo),
            hostsExtras: hostsDoPreviewVivo(a.pasta),
            ...(historicoDaRodada
              ? {
                  antesDeAbrir: (validados) => {
                    // 16/11 (rodada 6): a leitura da tela no código vem antes da primeira prova — salvo na rodada que já herda seletores (a anterior deixou notas e provas) ou roteiros da ficha.
                    const herdaSeletores = rodadaDaQa > 1 || (config?.roteiros?.length ?? 0) > 0
                    const v = avaliarLimiteDeProvas(historicoDaRodada, validados, { provas: TETOS_DOS_AGENTES.provasDeTelaPorRodada, falhasNoMesmoPasso: TETOS_DOS_AGENTES.falhasNoMesmoPassoDeTela, falhasNaRodada: TETOS_DOS_AGENTES.falhasNaRodadaDeTela, falhasDeRoteiro: TETOS_DOS_AGENTES.falhasDeRoteiroPorRodada, exigirLeitura: !herdaSeletores })
                    if (!v.ok && v.semLeitura) gravarHistoricoDeProvas(a.pasta, rodadaDaQa, { ...historicoDaRodada, semLeituraAvisada: true })
                    // 14/11 (ponto 4): a pausa do teto de falhas da QA vira evento (era só o texto da recusa) — a web a mostra na Linha de passos
                    // e a medição a conta (13 vezes em 12 atividades no muro antigo).
                    if (!v.ok) opts.emitir({ event: 'qa-pausa-de-tela', ator: atorDaSessao(), motivo: v.motivo.slice(0, 300) })
                    return v.ok ? null : v.motivo
                  }
                }
              : {})
          })
          if (historicoDaRodada && !r.recusada) {
            gravarHistoricoDeProvas(a.pasta, rodadaDaQa, somarProvaAoHistorico(historicoDaRodada, r.passos ?? [], r.resultado, r.pasta))
          }
          // Chamada recusada não abriu navegador nem colheu nada; a que abriu é evidência colhida, passe ou falhe.
          const faseAberta = r.recusada ? '' : abrirFaseDeAmbienteDaChamada()
          if (!r.recusada) atividades.registrarObservacao()
          opts.emitir({ event: 'tela', ator: atorDaSessao(), ...resumoDoEventoDeTela(r) })
          return fim(`${r.texto}${faseAberta}`, !r.ok)
        }
      ),

      tool(
        'procurar_consumidores',
        `Procura, LITERALMENTE (\`git grep -F\`), de 1 a ${MAXIMO_TERMOS_DA_PROCURA} termos em CADA repositório do projeto — inclusive os só leitura — e devolve, por repositório, a branch e o commit do clone e as ocorrências (arquivo:linha e o trecho; até ${MAXIMO_OCORRENCIAS_POR_TERMO} por termo, dizendo quantas ficaram de fora). Só leitura, sem modelo, grátis. USE no discovery de uma mudança de CONTRATO — rota, campo, retorno, componente ou tipo exportado que outro repositório pode usar — com o nome inteiro do que muda ("codcadgeral", "/api/v1/clientes", "ClienteSelect"): é como se descobre o consumidor no Web ou no Mobile ANTES da SPEC, e não no review. Num projeto com vários repositórios, o gate da SPEC (aprovar_spec) exige o campo \`contrato\` e recusa \`muda: true\` se esta ferramenta não rodou na atividade. Guarde o resultado: ele é a base do \`contrato.consumidores\`. Ausência de ocorrência vale para o commit que a resposta indica — clone desatualizado não prova nada. Termo com menos de ${MINIMO_CARACTERES_DO_TERMO} caracteres é recusado. Projeto de uma pasta só: diz que não há vizinhos.`,
        {
          termos: z
            .array(z.string())
            .describe(`De 1 a ${MAXIMO_TERMOS_DA_PROCURA} termos literais (mínimo ${MINIMO_CARACTERES_DO_TERMO} caracteres cada): o nome do campo, da rota, do componente ou do tipo que a atividade muda. Nome inteiro, não pedaço — "id" acha o repositório todo.`),
          repositorio: z
            .string()
            .optional()
            .describe('O repositório onde a mudança NASCE (nome da ficha), se já se sabe. A procura roda em todos do mesmo jeito; ele só vem marcado na resposta e fica registrado como a origem do contrato (dispensado de aparecer em `contrato.consumidores`).')
        },
        async ({ termos, repositorio }) => {
          opts.emitir({ event: 'ferramenta-inicio', ator: atorDaSessao(), detalhe: true, nome: 'procurar_consumidores', input: { termos, ...(repositorio ? { repositorio } : {}) } })
          const fim = (mensagem: string, falhou: boolean) => {
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem.slice(0, 4000), erro: falhou })
            return falhou ? erro(mensagem) : texto(mensagem)
          }
          if (!ehMultiRepo(opts.projeto)) {
            return fim('Este projeto tem uma pasta só: não há repositórios vizinhos onde procurar consumidores. O que usa o que muda está nela — procure com observar_projeto.', false)
          }
          const nomes = (opts.projeto.repositorios ?? []).map((r) => r.nome)
          if (repositorio && !nomes.includes(repositorio)) {
            return fim(`o repositório "${repositorio}" não existe neste projeto (os que existem: ${nomes.join(', ')})`, true)
          }
          const validos = validarTermos(termos)
          if (!validos.ok) return fim(`Recusado, nada foi procurado: ${validos.mensagem}`, true)
          const resultados = await procurarConsumidores(
            (opts.projeto.repositorios ?? []).map((r) => ({ nome: r.nome, pasta: r.pasta, somenteLeitura: r.somenteLeitura, protegidos: r.protegidos })),
            validos.termos,
            repositorio
          )
          // Anotado no estado da atividade ativa: é o que o gate da SPEC confere (`validarContrato`). Deliberadamente NÃO chama
          // `registrarObservacao`: aquela contagem destrava o "ok" de `marcar_fase`, e um grep nos vizinhos não é evidência de que
          // a fase passou — creditá-lo abriria uma porta para marcar fase sem olhar o resultado dela.
          const anotada = atividades.registrarProcuraDeConsumidores(validos.termos, repositorio)
          const aviso = anotada ? '' : '\n\n(Sem atividade ativa: esta procura NÃO ficou registrada para o gate da SPEC. Abra a atividade com iniciar_atividade e repita a procura dentro dela antes de declarar o contrato.)'
          return fim(`${textoDaProcura(resultados, validos.termos)}${aviso}`, false)
        }
      ),

      tool(
        'simular_guarda',
        `SÓ LEITURA, NÃO EXECUTA NADA: diz o que o envelope decidiria sobre UM comando de shell (ou um Write/Edit num caminho) numa sessão de um papel — \`liberar\`, \`liberar-com-copia\` ou \`estacionar\`, com o motivo — chamando a MESMA função de decisão que a sessão chama, com o contexto que a ponte monta para aquele papel (as regras dos repositórios, a .IA protegida, as ADRs existentes, os comandos de teste do ambiente, a branch atual). Use ao escrever o PLANO, antes de aprovar: a instrução de uma fase que manda o executor escrever na .IA, rodar \`git push\`, mexer num repositório só leitura ou usar um comando que o envelope não conhece é recusada só no meio da fase — aqui você descobre antes e escreve o plano sem depender disso (ou põe o passo na fase de documentação, ou no Jean). Papéis: \`executor\` (fase comum), \`documentacao\` (fase de documentação: a .IA liberada, ADR existente intocável), \`revisor\` (só lê; roda só os comandos de teste do ambiente), \`observador\` (o observar_projeto; só lê). \`repositorio\`: a pasta onde a sessão roda, num projeto com vários. Não substitui a conferência de produto: diz o que o ENVELOPE acha, não se o comando faz sentido.`,
        {
          papel: z.enum(PAPEIS_DA_GUARDA).describe('Quem executaria: "executor" (fase comum), "documentacao" (fase de documentação), "revisor" ou "observador".'),
          comando: z.string().optional().describe('Um comando de shell, exatamente como o agente o escreveria (ex.: "git push origin HEAD", "cat docs/.IA/state/x.md"). Exatamente um entre "comando" e "caminho".'),
          caminho: z.string().optional().describe('Um caminho que um Write/Edit tocaria (absoluto ou relativo à pasta de trabalho da sessão). Exatamente um entre "comando" e "caminho".'),
          ferramenta: z.enum(['Write', 'Edit']).optional().describe('Com "caminho": qual ferramenta de escrita (padrão Write).'),
          texto_antigo: z.string().optional().describe('Só com ferramenta Edit: o `old_string` — o envelope deixa passar a edição que só mexe no cabeçalho `Status:` de uma ADR.'),
          texto_novo: z.string().optional().describe('Só com ferramenta Edit: o `new_string`.'),
          repositorio: z.string().optional().describe('Num projeto com vários repositórios: onde a sessão roda (nome da ficha). Sem isto, a pasta do projeto.')
        },
        async ({ papel, comando, caminho, ferramenta, texto_antigo, texto_novo, repositorio }) => {
          opts.emitir({ event: 'ferramenta-inicio', ator: atorDaSessao(), detalhe: true, nome: 'simular_guarda', input: { papel, comando, caminho, ferramenta, repositorio } })
          const fim = (mensagem: string, falhou: boolean) => {
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem.slice(0, 4000), erro: falhou })
            return falhou ? erro(mensagem) : texto(mensagem)
          }
          if (!!comando?.trim() === !!caminho?.trim()) return fim('informe exatamente um entre "comando" (shell) e "caminho" (Write/Edit).', true)
          if (comando?.trim() && (ferramenta || texto_antigo !== undefined || texto_novo !== undefined)) return fim('"ferramenta", "texto_antigo" e "texto_novo" são do Write/Edit com "caminho", não do comando de shell.', true)
          let repo: RepositorioDoProjeto | null = null
          if (repositorio) {
            if (!ehMultiRepo(opts.projeto)) return fim('este projeto tem uma pasta só — não informe "repositorio"', true)
            repo = repositorioPorNome(opts.projeto, repositorio)
            if (!repo) return fim(`o repositório "${repositorio}" não existe neste projeto (os que existem: ${(opts.projeto.repositorios ?? []).map((r) => r.nome).join(', ')})`, true)
          }
          const nomeDaFerramenta = comando?.trim() ? 'Bash' : (ferramenta ?? 'Write')
          const entrada: Record<string, unknown> = comando?.trim()
            ? { command: comando }
            : { file_path: caminho, ...(nomeDaFerramenta === 'Edit' ? { old_string: texto_antigo ?? '', new_string: texto_novo ?? '' } : {}) }
          const { ctx, resumo } = contextoDoEnvelopeParaOPapel(opts, atividades, papel, repo, comando)
          const decisao = decidir(nomeDaFerramenta, entrada, ctx)
          const o_que = comando?.trim() ? `o comando \`${comando}\`` : `${nomeDaFerramenta} em \`${caminho}\``
          const veredito =
            decisao.acao === 'estacionar'
              ? `**estacionar** — a ferramenta seria NEGADA nesta sessão. Motivo: ${decisao.motivo}.\nEscreva o plano sem depender disso: outro caminho, outra fase (a de documentação escreve na .IA), ou o passo é do Jean.`
              : decisao.acao === 'liberar-com-copia'
                ? `**liberar-com-copia** — passa, e a lixeira guarda antes: ${decisao.caminhos.join(', ')}.`
                : '**liberar** — passa.'
          return fim(`Simulação do envelope (NADA foi executado) — papel \`${papel}\`, ${o_que}:\n\n${veredito}\n\nContexto montado como a ponte monta para este papel:\n${resumo.map((l) => `- ${l}`).join('\n')}`, false)
        }
      ),

      tool(
        'executar_no_ambiente',
        'Roda UM comando de ESCRITA em homologação (publicar, corrigir permissão, limpar sobra) — e só depois do ok do Jean NAQUELE comando. A ferramenta mostra a ele um cartão com o ambiente, a pasta, o comando exato e o seu "porque", com os botões "Executar" e "Não executar"; só o botão "Executar" roda o comando, uma vez. Regras: o ambiente precisa ter "escrita": true no ambientes.json (decisão do Jean; produção nunca tem); um passo por chamada (sem ";", "&&", "||" ou quebra de linha); a guarda de sempre vale (nada de segredo, sudo, systemctl, chown, nem caminho fora da pasta do ambiente e de "escritaExtra"). Comando recusado pela guarda volta ANTES de perguntar — não tente reescrever para passar. O que é do Jean (sudo, systemctl, service: o reload do php-fpm, p. ex.; e a ESCRITA NO BANCO por mysql/mariadb, porque a plataforma não tem credencial de banco — mande o comando com o SQL exato, o Jean põe a credencial dele) NÃO é recusado: vira o cartão "faça você", com o comando exato e os botões "Rodei" e "Ainda não" — a plataforma não roda nada; ele roda no servidor e confirma, a resposta fica como evidência, e você MEDE em seguida com consultar_ambiente (`ps -o pid,lstart,comm -C php-fpm8.5`, o /versao) antes de dar a fase por feita. Exceção (item 5, 26/10): num ambiente de TESTE cuja ficha tem "provaSemCartao" (uma pasta de prova), os comandos de prova da lista fechada rodam SEM cartão — "git fetch origin [<branch>]", "git checkout -B <branch> origin/<branch>" ou "git checkout <branch>", "git pull --ff-only origin <branch>" (branch da atividade ativa ou a base do ambiente), "php <pasta de prova>/<sub>/<arquivo>.php [--chave[=valor]]… [2>&1]" e "rm -rf <pasta de prova>/<sub>"; a resposta começa por "Rodou sem cartão". Qualquer variação (corrente, outra branch, outro caminho) pede o cartão. Para LER, use consultar_ambiente, nunca esta (um comando que a guarda de leitura reconhece roda aqui sem cartão e a resposta começa por "Era LEITURA"). Saída acima de 8 KB vai INTEIRA para provas/ambiente/<hora>-<comando>.txt da atividade (leia com Read; é evidência citável) e a resposta traz a cabeça, a cauda e o caminho. UM comando avulso é com esta; publicação com mais de um passo (enviar, trocar, conferir) vai por publicar_no_ambiente, que leva o plano inteiro num ok só em vez de um cartão por comando. Teto (30/10): numa fase de ambiente valem no máximo 2 cartões de escrita solta (comando ou envio) — do terceiro em diante a ferramenta recusa e manda juntar no plano. A receita da ficha (campo publicacao) também é guarda: git no servidor com git "nunca", e o backup que esta atividade criou, não passam.',
        {
          ambiente: z.string().min(1).describe('Nome do ambiente, como está em ambientes.json (ex.: "homologacao").'),
          comando: z
            .string()
            .min(1)
            .describe('Um comando só, exatamente como vai rodar, já relativo à pasta do ambiente (ex.: "chmod g+s storage/logs").'),
          porque: z
            .string()
            .min(10)
            .max(tetoComFolga(400))
            .describe('Em uma ou duas frases, o que o comando muda e por quê — é o que o Jean lê para decidir.')
        },
        async ({ ambiente, comando: cmd, porque }) => {
          opts.emitir({ event: 'ferramenta-inicio', ator: atorDaSessao(), detalhe: true, nome: 'executar_no_ambiente', input: { ambiente, comando: cmd } })
          const problemaPorque = validarTetos({ porque }, { porque: [10, 400, undefined, 'diga em uma ou duas frases o que o comando muda e por quê.'] })
          if (problemaPorque) return erro(problemaPorque)
          // BC (1.28): comando do Jean — a plataforma não roda; ele roda e confirma no passado. Antes de qualquer guarda e sem a ponte.
          const ehSqlDoJean = SQL_DO_JEAN.test(cmd.trim())
          if (COMANDO_DO_JEAN.test(cmd.trim()) || ehSqlDoJean) {
            const resposta = await opts.perguntar({
              tipo: 'pergunta',
              natureza: 'confirmacao',
              rotulo: 'Confirmação · comando seu no servidor',
              texto: `${ehSqlDoJean ? `Esta escrita no banco de "${ambiente}" é SUA — a plataforma não tem credencial de escrita no banco (e não deve ter). Rode no servidor com a sua credencial (usuário e senha do arquivo de configuração do sistema; nunca no chat), conferindo antes e depois com um SELECT:` : `Este comando em "${ambiente}" é SEU — a plataforma não roda sudo nem mexe em serviço:`}\n\n\`\`\`\n${cmd}\n\`\`\`\n\nPor quê: ${porque}\n\nRode você no servidor e clique "${ROTULO_RODEI}" quando tiver rodado. "Ainda não" devolve a bola sem nada feito; a atividade espera.`,
              frase: `Tenho um comando que só você roda no servidor de ${ambiente}. Está no cartão: me avise quando tiver rodado.`,
              opcoes: [
                { rotulo: ROTULO_RODEI, porque: 'Você rodou exatamente este comando no servidor; a atividade segue e confere o efeito.' },
                { rotulo: 'Ainda não', porque: 'Nada mudou; a atividade fica parada neste passo até você rodar.' }
              ]
            })
            const rodou = resposta.texto.startsWith(`${ROTULO_RODEI} — `)
            const a = atividades.obterAtiva()
            if (rodou && /\b(?:reload|restart)\b/.test(cmd)) atividades.confirmarReload(ambiente)
            registrarConsultaAoAmbiente(opts, a, ambiente, 'comando do Jean', cmd, rodou, `O Jean respondeu: ${resposta.texto}`)
            atividades.registrarObservacao()
            const corpo = rodou
              ? `O Jean disse que RODOU no servidor de "${ambiente}": \`${cmd}\` (resposta: ${resposta.texto}). Isso é relato dele, não medição: confira AGORA com consultar_ambiente (um \`ps -o pid,lstart,comm -C <serviço>\`, o GET /versao, o arquivo que mudou, o SELECT da linha que a escrita no banco mudou) e cite a conferência na evidência da fase. A resposta ficou em observacoes/consultas-ao-ambiente.md.`
              : `O Jean ainda NÃO rodou \`${cmd}\` em "${ambiente}" (resposta: ${resposta.texto}). Nada mudou no servidor: não dê o passo por feito. Se ele pediu para esperar, encerre o turno dizendo o que falta; se ele disse outra coisa, siga o que ele disse.`
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: corpo.slice(0, 4000), erro: false })
            return texto(corpo)
          }
          let mod: {
            avaliarEscrita: (p: string, a: string, c: string) => { ok: boolean; motivo?: string; host?: string; pasta?: string }
            comandoEscrita: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string; truncado: boolean; duracaoMs: number }>
            /** Opcional: a ponte antiga não tem — sem ela, o cartão de sempre. */
            comandoDeProvaSemCartao?: (p: string, a: string, c: string, branches: string[]) => { semCartao: boolean; motivo?: string }
            /** A guarda e o caminho de LEITURA de consultar_ambiente (AO): opcionais pelo mesmo motivo. */
            avaliarLeitura?: (p: string, a: string, c: string) => { ok: boolean; motivo?: string }
            comando?: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string; truncado: boolean; duracaoMs: number }>
          }
          try {
            mod = await import(CAMINHO_AMBIENTE_MJS)
          } catch (err) {
            const mensagem = `não consegui chamar a ponte de ambientes (ambiente.mjs): ${String(err)}`
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: true })
            return erro(mensagem)
          }
          // AO (REIN, 29/10): o techlead pediu cartão ao Jean para `git log -1`, `cat` e `grep` no teste05 — quatro cartões de
          // LEITURA rotulados "comando de ESCRITA". O que a guarda de leitura aceita (a mesma de consultar_ambiente) roda aqui
          // mesmo, sem cartão e pelo caminho de leitura; a resposta ensina a ferramenta certa. O que ela não reconhece segue
          // como escrita, com a guarda e o cartão de sempre.
          const leitura = mod.avaliarLeitura?.(opts.projeto.pasta, ambiente, cmd)
          if (leitura?.ok && mod.comando) {
            const r = await mod.comando(opts.projeto.pasta, ambiente, cmd)
            const faseAberta = chegouAoServidor(r) ? abrirFaseDeAmbienteDaChamada() : ''
            atividades.registrarObservacao()
            const cauda = r.truncado ? '\n\n(saída truncada — mais de 200 KB, ficaram as últimas linhas)' : ''
            const saida = guardarSaidaGrandeDoAmbiente(atividades.obterAtiva(), ambiente, cmd, r.saida)
            registrarConsultaAoAmbiente(opts, atividades.obterAtiva(), ambiente, 'comando', cmd, r.ok, `${saida}${cauda}`)
            const corpo = `Era LEITURA: rodou sem cartão, como consultar_ambiente (use-a para ler; executar_no_ambiente é só para escrever).${r.ok ? '' : ' E FALHOU.'}\n\n${saida}${cauda}${faseAberta}`
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: corpo.slice(0, 4000), erro: !r.ok })
            return r.ok ? texto(corpo) : erro(corpo)
          }
          // A guarda ANTES do Jean: ele nunca recebe para aprovar o que seria recusado depois.
          const previa = mod.avaliarEscrita(opts.projeto.pasta, ambiente, cmd)
          if (!previa.ok) {
            const mensagem = complementoDeAmbienteInexistente(opts, `recusado antes de perguntar ao Jean: ${previa.motivo}`)
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: true })
            return erro(mensagem)
          }
          // BF (1.31): a receita da ficha também é guarda — git no servidor e backup desta atividade não passam nem com o ok do Jean.
          const daReceita = recusaDaReceita(ambiente, cmd)
          if (daReceita) {
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: daReceita, erro: true })
            return erro(daReceita)
          }
          const foraDaPublicacao = recusaDeCheckoutForaDaPublicacao(cmd, atividades.obterAtiva()?.fases ?? [], branchesDaAtividadeParaProva(atividades))
          if (foraDaPublicacao) {
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: foraDaPublicacao, erro: true })
            return erro(foraDaPublicacao)
          }
          // 14/11 (ponto 1): cache do artisan solto, sem o reload depois, deixa o servidor com o cache velho (13/11, CPF/CNPJ: a rodada 3 da
          // QA provou a rota antiga). No plano de publicação a plataforma faz o reload depois dos passos.
          const reloadDaReceita = publicacaoDaFicha(ambiente)?.reload
          if (reloadDaReceita && RE_ARTISAN_QUE_CACHEIA.test(cmd)) {
            const mensagem = `recusado antes de perguntar ao Jean: \`${cmd}\` gera cache que o opcache de "${ambiente}" só enxerga depois do reload (\`${reloadDaReceita}\`). Solto, o servidor segue com o cache velho — foi assim que a rodada 3 da QA do CPF/CNPJ (13/11) provou a rota antiga. Ponha o comando num plano de publicação (publicar_no_ambiente): lá o reload roda depois dos passos.`
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: true })
            return erro(mensagem)
          }
          // Item 5 (26/10): comando de PROVA pré-aprovado pela ficha de um ambiente de teste roda sem cartão. A guarda de sempre
          // já passou acima; a ponte refaz as duas (a ficha pode mudar) e só aceita as formas exatas da lista fechada.
          const proSemCartao = mod.comandoDeProvaSemCartao?.(opts.projeto.pasta, ambiente, cmd, branchesDaAtividadeParaProva(atividades))?.semCartao === true
          let notaDoExecutar = ''
          if (!proSemCartao) {
            // BE (1.30): a partir da terceira escrita solta na mesma fase de ambiente, é plano — não cartão.
            const solta = recusaPorEscritaSolta(ambiente, 'comando')
            if (solta) {
              opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: solta, erro: true })
              return erro(solta)
            }
            contarEscritaSolta()
            // O ok é por comando e só pelo botão: o texto da resposta de um botão é
            // "<rótulo> — <porquê>" (mikoshi-web, `textoDaPergunta`), então só um
            // clique em "Executar" começa assim. Texto livre nunca vale como ok.
            const opcoesDoComando = [
              { rotulo: ROTULO_EXECUTAR_NO_AMBIENTE, porque: 'Roda exatamente este comando, uma vez, no servidor.' },
              { rotulo: 'Não executar', porque: 'Nada roda; a Arquiteta segue sem este passo ou propõe outro.' }
            ]
            const resposta = await opts.perguntar({
              tipo: 'pergunta',
              natureza: 'permissao',
              rotulo: 'Permissão · comando no servidor',
              texto: `Posso rodar este comando de ESCRITA em "${ambiente}" (pasta ${previa.pasta})?\n\n\`\`\`\n${cmd}\n\`\`\`\n\nPor quê: ${porque}\n\nSó o botão "Executar" roda o comando, uma vez, EXATAMENTE como está acima. Qualquer outra resposta não roda nada. Para pedir uma mudança no comando antes de rodar, use "Não executar" com o comentário.`,
              frase: `Tenho um comando de escrita para rodar em ${ambiente}. O comando exato está no cartão.`,
              opcoes: opcoesDoComando
            })
            if (!resposta.texto.startsWith(`${ROTULO_EXECUTAR_NO_AMBIENTE} — `)) {
              const mensagem = `O Jean NÃO aprovou; nada rodou. O que ele disse: ${resposta.texto}`
              opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: false })
              return texto(mensagem)
            }
            // 14/11 (ponto 3, mudança 3): o texto junto do Executar voltava só ao caderno. Na 7.6a (11/11) veio "antes de rodar, troque o
            // padrão vecAviso" com o Executar: o script rodou como estava e o C3 saiu FAIL. Agora ele vai na resposta, com o aviso.
            const comentarioDoExecutar = complementoDaResposta(opcoesDoComando, resposta.texto).replace(new RegExp(`^${ROTULO_EXECUTAR_NO_AMBIENTE} — `), '')
            if (comentarioDoExecutar && !soConfirmacao(comentarioDoExecutar)) notaDoExecutar = `\n\n**O Jean escreveu junto do Executar${resposta.comentarioId ? ` (${resposta.comentarioId})` : ''}:** "${comentarioDoExecutar.slice(0, 1200)}"\nO comando rodou EXATAMENTE como estava no cartão. Se o texto pedia mudança antes de rodar, ela NÃO foi feita: confira a saída contra o pedido dele e corrija agora (outro comando ou fase). Se era só observação, siga.`
          }
          const r = await mod.comandoEscrita(opts.projeto.pasta, ambiente, cmd)
          registrarEscritaNoIndice(opts, atividades, ambiente, 'escrita', cmd, r.ok)
          const faseAberta = chegouAoServidor(r) ? abrirFaseDeAmbienteDaChamada() : ''
          atividades.registrarObservacao()
          const cauda = r.truncado ? '\n\n(saída truncada — mais de 200 KB, ficaram as últimas linhas)' : ''
          const abertura = proSemCartao
            ? `Rodou sem cartão (comando de prova pré-aprovado pela ficha de "${ambiente}").${r.ok ? '' : ' E FALHOU.'}`
            : r.ok ? 'Rodou, com o ok do Jean.' : 'Rodou, com o ok do Jean, e FALHOU.'
          // G5 (15/11): a prova sem cartão fica também em provas/ da atividade, com o comando e a saída (mascarada).
          const gravadaEm = proSemCartao && atividades.obterAtiva() ? gravarSaidaDaProvaSemCartao(atividades.obterAtiva()!.pasta, ambiente, cmd, r.saida ?? '') : null
          const corpo = `${abertura}${notaDoExecutar}\n\n${guardarSaidaGrandeDoAmbiente(atividades.obterAtiva(), ambiente, cmd, r.saida)}${cauda}${gravadaEm ? `\n\n(saída gravada em ${gravadaEm}, evidência citável)` : ''}${faseAberta}`
          opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: corpo.slice(0, 4000), erro: !r.ok })
          return r.ok ? texto(corpo) : erro(corpo)
        }
      ),

      tool(
        'enviar_ao_ambiente',
        'Copia UMA PASTA desta VPS (dentro do projeto, ex.: o dist/ de um build) para o servidor de homologação — e só depois do ok do Jean naquele envio. O destino é um caminho absoluto que AINDA NÃO EXISTE (ex.: ".../web/6.6.0.novo"), dentro da pasta do ambiente ou de "escritaExtra": nunca sobrescreve. Este é para um envio AVULSO: publicação com mais de um passo (enviar para `<destino>.novo`, trocar no ar com `mv`, conferir) vai inteira por publicar_no_ambiente, num ok só — não faça o envio aqui e a troca em executar_no_ambiente, que são dois cartões. O destino que JÁ EXISTE é conferido antes do cartão (um `ls -d` de leitura) e recusado — apague a sobra no plano, ou envie para `.novo`. Teto (30/10): no máximo 2 cartões de escrita solta por fase de ambiente; do terceiro em diante, plano. A origem é uma pasta do projeto OU a `provas/` da atividade ativa (onde nasce o script de prova — não o copie para dentro do repositório). A pasta não pode ter nada com cara de segredo (.env, chave, .pem). O ambiente precisa de "escrita": true. Recusa da guarda volta ANTES de perguntar ao Jean. Exceção (item 5, 26/10): num ambiente de TESTE cuja ficha tem "provaSemCartao", o envio para um subdiretório novo DIRETO da pasta de prova (ex.: "<pasta de prova>/rota-x") vai SEM cartão; a resposta começa por "Enviado sem cartão".',
        {
          ambiente: z.string().min(1).describe('Nome do ambiente, como está em ambientes.json (ex.: "homologacao").'),
          origem: z.string().min(1).describe('A pasta nesta VPS, absoluta ou relativa à pasta do projeto (ex.: "Ctrle7Web/dist"), ou uma pasta dentro da `provas/` da atividade ativa (caminho absoluto).'),
          destino: z.string().min(1).describe('O caminho absoluto no servidor, que ainda não existe (ex.: "/var/www/html/ctrle7/web/6.6.0.novo").'),
          porque: z.string().min(10).max(tetoComFolga(400)).describe('Em uma ou duas frases, o que é esta pasta e para que vai lá — é o que o Jean lê para decidir.')
        },
        async ({ ambiente, origem, destino, porque }) => {
          opts.emitir({ event: 'ferramenta-inicio', ator: atorDaSessao(), detalhe: true, nome: 'enviar_ao_ambiente', input: { ambiente, origem, destino } })
          const problemaPorque = validarTetos({ porque }, { porque: [10, 400, undefined, 'diga em uma ou duas frases o que é esta pasta e para que vai lá.'] })
          if (problemaPorque) return erro(problemaPorque)
          let mod: {
            avaliarEnvio: (p: string, a: string, o: string, d: string, extras?: string[]) => { ok: boolean; motivo?: string; arquivos?: number; bytes?: number }
            enviarParaAmbiente: (p: string, a: string, o: string, d: string, extras?: string[]) => Promise<{ ok: boolean; saida: string; truncado: boolean; duracaoMs: number }>
            /** Opcional: a ponte antiga não tem — sem ela, o cartão de sempre. */
            envioDeProvaSemCartao?: (p: string, a: string, d: string) => { semCartao: boolean; motivo?: string }
            /** A leitura de consultar_ambiente (opcional): aqui, o `ls -d` que confere se o destino já existe ANTES do cartão. */
            comando?: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string; truncado: boolean; duracaoMs: number }>
          }
          try {
            mod = await import(CAMINHO_AMBIENTE_MJS)
          } catch (err) {
            const mensagem = `não consegui chamar a ponte de ambientes (ambiente.mjs): ${String(err)}`
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: true })
            return erro(mensagem)
          }
          const origensExtras = origensExtrasDoEnvio(atividades)
          const previa = mod.avaliarEnvio(opts.projeto.pasta, ambiente, origem, destino, origensExtras)
          if (!previa.ok) {
            const mensagem = complementoDeAmbienteInexistente(opts, `recusado antes de perguntar ao Jean: ${previa.motivo}`)
            opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: true })
            return erro(mensagem)
          }
          // BE (1.30): o destino que já existe é conferido ANTES do cartão. Em 30/10 `database.novo` era sobra da publicação anterior,
          // o techlead escreveu no cartão "se recusar por já existir, apago antes", o Jean clicou, a ponte esperou 12 min e falhou em
          // `mkdir: File exists` — e foram mais dois cartões. Um `ls -d` de leitura resolve; se a leitura não responder, o cartão segue.
          if (mod.comando) {
            const semBarra = destino.replace(/'/g, '').replace(/\/+$/, '')
            const existe = await mod.comando(opts.projeto.pasta, ambiente, `ls -d '${semBarra}'`)
            // `ls -d` imprime o próprio caminho quando ele existe (e sai 2 quando não): a igualdade distingue de um eco qualquer.
            if (existe.ok && existe.saida.trim().replace(/\/+$/, '') === semBarra) {
              const mensagem = `recusado antes de perguntar ao Jean: o destino \`${destino}\` JÁ EXISTE no servidor de "${ambiente}" (o envio nunca sobrescreve). Se é sobra de outra publicação, apague-a no plano de publicar_no_ambiente (passo \`rm -rf\`) antes do passo "enviar"; se é a pasta no ar, envie para \`${destino}.novo\` e troque com \`mv\`.`
              opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: true })
              return erro(mensagem)
            }
          }
          // Item 5 (26/10): envio para um subdiretório novo da pasta de prova de um ambiente de teste vai sem cartão.
          const proSemCartao = mod.envioDeProvaSemCartao?.(opts.projeto.pasta, ambiente, destino)?.semCartao === true
          if (!proSemCartao) {
            // BE (1.30): a partir da terceira escrita solta na mesma fase de ambiente, é plano — não cartão.
            const solta = recusaPorEscritaSolta(ambiente, 'envio')
            if (solta) {
              opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: solta, erro: true })
              return erro(solta)
            }
            contarEscritaSolta()
            const kb = Math.max(1, Math.round((previa.bytes ?? 0) / 1024))
            // Mesmo ok de `executar_no_ambiente`: só o botão, e o texto do botão começa pelo rótulo.
            const resposta = await opts.perguntar({
              tipo: 'pergunta',
              natureza: 'permissao',
              rotulo: 'Permissão · envio ao servidor',
              texto: `Posso ENVIAR esta pasta para "${ambiente}"?\n\n- de (esta VPS): \`${origem}\` — ${previa.arquivos} arquivo(s), ~${kb} KB\n- para (servidor, pasta nova): \`${destino}\`\n\nPor quê: ${porque}\n\nNada no servidor é sobrescrito: se o destino já existir, o envio falha. Só o botão "Executar" envia, uma vez.`,
              frase: `Tenho uma pasta para enviar ao servidor de ${ambiente}. Origem e destino estão no cartão.`,
              opcoes: [
                { rotulo: ROTULO_EXECUTAR_NO_AMBIENTE, porque: 'Envia exatamente esta pasta para este destino, uma vez.' },
                { rotulo: 'Não executar', porque: 'Nada é enviado; a Arquiteta segue sem este passo ou propõe outro.' }
              ]
            })
            if (!resposta.texto.startsWith(`${ROTULO_EXECUTAR_NO_AMBIENTE} — `)) {
              const mensagem = `O Jean NÃO aprovou; nada foi enviado. O que ele disse: ${resposta.texto}`
              opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: mensagem, erro: false })
              return texto(mensagem)
            }
          }
          const r = await mod.enviarParaAmbiente(opts.projeto.pasta, ambiente, origem, destino, origensExtras)
          {
            // B2 (Frente B): a impressão digital do envio e o repositório de origem vão ao índice.
            const impressao = impressaoDaSaida(r.saida)
            const repositorios = repositoriosDaOrigem(opts.projeto, [origem])
            registrarEscritaNoIndice(opts, atividades, ambiente, 'envio', `${origem} → ${destino}`, r.ok, { ...(impressao ? { impressao } : {}), ...(repositorios.length ? { repositorios } : {}) })
          }
          const faseAberta = chegouAoServidor(r) ? abrirFaseDeAmbienteDaChamada() : ''
          atividades.registrarObservacao()
          const abertura = proSemCartao
            ? `Enviado sem cartão (destino de prova pré-aprovado pela ficha de "${ambiente}").${r.ok ? '' : ' E FALHOU.'}`
            : r.ok ? 'Enviado, com o ok do Jean.' : 'Enviado com o ok do Jean, e FALHOU.'
          const corpo = `${abertura}\n\n${r.saida}${faseAberta}`
          opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: corpo.slice(0, 4000), erro: !r.ok })
          return r.ok ? texto(corpo) : erro(corpo)
        }
      ),

      tool(
        'publicar_no_ambiente',
        `PUBLICA em homologação com UM ok do Jean para o plano inteiro: de ${MINIMO_DE_PASSOS_DA_PUBLICACAO} a ${MAXIMO_DE_PASSOS_DA_PUBLICACAO} passos em ordem — cada um um comando de escrita (como em executar_no_ambiente) ou um envio de pasta desta VPS para um destino novo (como em enviar_ao_ambiente) — mais as \`conferir\` (1 a ${MAXIMO_DE_CONFERENCIAS_DA_PUBLICACAO}) que provam a publicação depois. É a ferramenta de toda publicação com mais de um passo (a de 24/10 teve oito cartões). Cada passo passa ANTES, sem perguntar nada ao Jean, pela guarda que passaria sozinho (ambiente com "escrita": true, nada de segredo, sudo, systemctl, chown, caminho fora da pasta do ambiente e de "escritaExtra", um comando por passo sem ";", "&&", "||"; envio só de pasta sem segredo para destino que ainda não existe): se QUALQUER passo seria recusado, a ferramenta recusa o plano inteiro dizendo quais e por quê, e o Jean nunca vê um plano que seria barrado no meio. Aprovado, o Jean vê UM cartão com a lista numerada exata, a pasta, o seu "porque" e as conferências, e os botões "${ROTULO_EXECUTAR_O_PLANO}" e "Não executar": só o clique em "${ROTULO_EXECUTAR_O_PLANO}" roda; texto livre nunca vale como ok. Roda em ordem e PARA no primeiro passo que falhar (os seguintes ficam "não rodou"), sem desfazer nada sozinha — a resposta diz o que ficou feito no servidor e o que não. Com todos os passos ok, roda as conferências e devolve o resultado de cada uma. O plano aprovado vale UMA vez: repetir (ou mandar um plano corrigido) pede um ok novo. Plano, ok e resultado ficam em \`provas/publicacao-<hora>/publicacao.md\` da atividade — cite a pasta na evidência da fase. **Método da publicação** (decisão do Jean, 2026-10-26): ENVIE para uma pasta nova (\`<destino>.novo\`), troque no ar com um passo só (\`mv\` da antiga para \`.anterior\` e da nova para o lugar, ou a troca de um link simbólico) e declare SEMPRE \`conferir\` (o site publicado responde e mostra a versão): sem isso nada prova que publicou. Os comandos rodam com \`cd\` na pasta do ambiente: num ambiente com "escritaExtra" (a pasta do site, p. ex.), \`mv\`/\`cp\`/\`rm\`/\`ln\` com caminho RELATIVO são recusados antes do cartão — use caminho absoluto. Uma conferência por \`url\` leva um GET rápido antes do cartão: endereço que não responde (sem status) recusa o plano. **O build é passo do plano** (FLUXO-V3, 30/10): quando a receita da ficha (publicacao.build) exige build de um repositório que a atividade mudou, o plano leva um passo {tipo:'build', repositorio, comando} ANTES do primeiro "enviar" — ele roda NESTA VPS, na pasta do repositório (nunca no servidor), com o comando EXATAMENTE igual ao da ficha (outro comando, outro repositório ou build depois de um envio recusam o plano), e se falhar o plano para ali, sem enviar nada; a saída vai para a resposta e para a prova. Não crie fase de build para o dev. Plano que envia sem o passo build do repositório tocado é recusado dizendo o passo a acrescentar (exceção: uma fase de código já ok que é o build). Para LER, use consultar_ambiente; um passo avulso continua em executar_no_ambiente ou enviar_ao_ambiente.`,
        {
          ambiente: z.string().min(1).describe('Nome do ambiente, como está em ambientes.json (ex.: "homologacao").'),
          porque: z.string().min(10).max(tetoComFolga(600)).describe('Em duas ou três frases, o que este plano publica e por quê — é o que o Jean lê para decidir.'),
          passos: z
            .array(
              z.object({
                tipo: z.enum(['comando', 'enviar', 'build']).describe('"comando": um comando de ESCRITA no servidor, na pasta do ambiente. "enviar": copia uma pasta desta VPS para um destino novo no servidor. "build": roda o build de um repositório NESTA VPS (na pasta dele), antes do primeiro "enviar" — só com o comando exato que a receita da ficha declara em publicacao.build.'),
                comando: z.string().optional().describe('tipo "comando": UM comando, exatamente como vai rodar, relativo à pasta do ambiente (ex.: "mv 6.6.0 6.6.0.anterior"); sem ";", "&&", "||" nem quebra de linha — cada comando é um passo. Tipo "build": o comando de build EXATAMENTE como está na receita da ficha (publicacao.build[repositorio]).'),
                repositorio: z.string().optional().describe('tipo "build": o nome do repositório do projeto cujo build roda (ex.: "Ctrle7Web"); num projeto de uma pasta só, o apelido do projeto.'),
                origem: z.string().optional().describe('tipo "enviar": a pasta nesta VPS, absoluta ou relativa à pasta do projeto (ex.: "Ctrle7Web/dist"), ou uma pasta dentro da `provas/` da atividade ativa (caminho absoluto).'),
                destino: z.string().optional().describe('tipo "enviar": o caminho absoluto no servidor, que ainda NÃO existe (ex.: "/var/www/html/c7/web/6.6.0.novo").')
              })
            )
            .describe(`Os passos em ordem, de ${MINIMO_DE_PASSOS_DA_PUBLICACAO} a ${MAXIMO_DE_PASSOS_DA_PUBLICACAO}. Ex.: build "Ctrle7Web" (o comando da receita, nesta VPS); enviar dist para ".../web/6.6.0.novo"; comando "mv 6.6.0 6.6.0.anterior"; comando "mv 6.6.0.novo 6.6.0".`),
          conferir: z
            .array(
              z.object({
                comando: z.string().optional().describe('Uma conferência POR LEITURA no servidor (a mesma guarda do consultar_ambiente), ex.: "cat 6.6.0/versao.txt". Exatamente um entre "comando" e "url".'),
                url: z.string().optional().describe('Uma conferência POR ENDEREÇO: um GET http(s) no site publicado, ex.: "https://cdn.rein.net.br/ctrle7/". Exige ao menos "esperado_texto" ou "esperado_status".'),
                esperado_texto: z.string().optional().describe('O texto que a resposta (ou a saída do comando) deve conter — a versão publicada, um título, o md5 medido nesta VPS. Conferência por comando exige este campo ou "esperado_vazio".'),
                esperado_vazio: z.boolean().optional().describe('Só em "comando": true = a saída tem de vir sem nenhuma linha, como um grep do que saiu (grep sem ocorrência sai com código 1, e é o caso bom).'),
                esperado_status: z.number().int().optional().describe('O status HTTP esperado (só em "url"). Sem ele, vale qualquer 2xx.')
              })
            )
            .optional()
            .describe(`De 1 a ${MAXIMO_DE_CONFERENCIAS_DA_PUBLICACAO} conferências, rodadas só depois de TODOS os passos. Declare sempre: é o que prova que o site publicado responde e mostra a versão.`)
        },
        async ({ ambiente, porque, passos, conferir }) => publicarNoAmbienteComOk({ ambiente, porque, passos, conferir })
      ),

      // 14/11 (ponto 2 da avaliação da semana): 13 fases da semana de 09/11 só republicaram ou destravaram a entrega — cada uma com triagem,
      // fase de ambiente e um plano reescrito à mão. A republicação refaz o último plano que rodou inteiro neste ambiente, pelo mesmo caminho
      // (as mesmas guardas, o build de novo, o cartão quando a ficha pede).
      tool(
        'republicar_no_ambiente',
        'REPUBLICA num ambiente o ÚLTIMO plano de publicação que rodou inteiro nesta atividade (os mesmos passos e conferências, pelo mesmo caminho de publicar_no_ambiente: as guardas, o build de novo, o reload, o cartão quando a ficha pede). Use depois de uma correção, quando a entrega diz que o que está no ar é anterior a uma fase de código — sem triagem e sem fase nova. Sem plano anterior neste ambiente, a resposta manda usar publicar_no_ambiente.',
        {
          ambiente: z.string().min(1).describe('O ambiente do plano a refazer (ex.: "homologacao").'),
          porque: z.string().min(10).max(tetoComFolga(600)).describe('O que mudou desde a última publicação (as fases) — vai no cartão e na prova.')
        },
        async ({ ambiente, porque }) => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          const plano = lerPlanoAprovado(a.pasta, ambiente)
          if (!plano) return erro(`nenhum plano de publicação rodou inteiro em "${ambiente}" nesta atividade — use publicar_no_ambiente com o plano da receita.`)
          return publicarNoAmbienteComOk({ ambiente, porque: `Republicação (o plano das ${horaLocal(plano.em)}): ${porque}`, passos: planoParaRepublicar(plano.passos as PassoDoPlano[]), conferir: plano.conferir as ConferenciaDoPlano[] })
        }
      ),

      tool(
        'subir_preview',
        'Caso raro: nos repositórios que o projeto declara como ambiente da atividade, a plataforma sobe e reinicia o ambiente sozinha (fase ok, entrega à QA) e ninguém precisa chamar esta ferramenta; use-a só onde isso não vale ou se o ambiente caiu. Sobe o sistema desta atividade (Web + Api com dados de demonstração) SOBRE A ÁRVORE DE TRABALHO de agora — inclusive o que a fase ainda não commitou — e devolve a URL e o estado ("de pé" ou "falhou: motivo curto"). Use depois do ok do plano, a qualquer momento: ao fim de uma fase que mexe em interface, para provar a tela com `testar_na_tela` antes de marcar a fase, e de novo sempre que o código mudar (se já houver preview da atividade de pé, ele reinicia sobre o código atual). Só dados de demonstração e portas locais da VPS; nada do banco do cliente. Cai sozinho no prazo, no merge, na conclusão e no cancelamento. Pode levar alguns minutos. O projeto precisa declarar o preview (`preview.json`); sem isso a ferramenta diz que não há.' + ACRESCIMO_SUBIR_PREVIEW,
        {},
        async () => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          // G.29: a QA também sobe o preview (a atividade está em "qa"); a prova de tela dela é sobre a árvore de agora.
          if (a.estado !== 'executando' && a.estado !== 'qa') return erro(`estado atual é "${a.estado}" — o preview sobe da árvore de trabalho, e isso só existe com o plano aprovado (atividade "executando", ou "qa" na prova da QA)`)
          // Duas chamadas ao mesmo tempo derrubariam uma o preview que a outra está subindo.
          if (subindoPreview) return erro('já há um preview subindo nesta atividade — espere ele terminar')
          subindoPreview = true
          try {
            const r = await subirPreviewParaAArquiteta(opts, a)
            return r.ok ? texto(r.texto) : erro(r.texto)
          } finally {
            subindoPreview = false
          }
        }
      ),

      tool(
        'marcar_fase',
        `Registra o veredito de uma fase — SEMPRE baseado em evidência que você colheu (observar_projeto ou o saidaDoTeste que executar_fase já devolveu), nunca só no relato do executor. "falhou" NÃO avança: abre uma nova tentativa da MESMA fase (visível no checklist, não escondida). "evidencia" é uma linha curta (até ${LIMITE_VEREDITO_FASE} caracteres) — comando e o que ele deu, não prosa; se a saída crua for maior que isso, grave-a primeiro com registrar_evidencia e cite o arquivo aqui (ex.: "node testar.mjs saiu 0 — ver evidencia-fase3.txt").` + ACRESCIMO_MARCAR_FASE,
        {
          numero: z.number().int().min(1).describe('Número da fase.'),
          resultado: z.enum(['ok', 'falhou']).describe('Seu veredito sobre a evidência.'),
          // G.25 §12 item 3 — sem `.min()`/`.max()` no schema (ver `validarTetos`).
          evidencia: z
            .string()
            .describe(
              `Uma linha (até ${LIMITE_VEREDITO_FASE} caracteres) com o comando e o que ele deu — ex.: "git diff --stat: 2 arquivos, +14/-3, bate com o previsto" ou "node testar.mjs saiu 0, 12/12 — ver evidencia-fase<N>.txt". Para a saída CRUA e longa, grave-a antes com registrar_evidencia e cite o nome do arquivo aqui.`
            ),
          achados: z
            .string()
            .min(1)
            .describe(
              'O que a evidência revelou ALÉM do passou/falhou — trabalho que o plano não previa. Responda "nada" se não houve, e siga. Se houve, o critério é o objetivo (§6.4): serve ao MESMO objetivo desta atividade → acrescentar_fase; serve a OUTRO objetivo → registrar_sub_atividade. Este campo não te obriga a nenhum dos dois; obriga só a olhar antes de seguir.'
            ),
          // G.25 §10 item 9 (rodada 4d, metodologia item 4): o executor
          // relatou que a fase JÁ ESTAVA PRONTA antes de começar — não
          // dispensa a evidência (confirme com observar_projeto do mesmo
          // jeito), só muda como a fase conta no boletim final.
          //
          // G.25 §15 item 5 (rodada 4i, item b): pode ser usado SEM
          // executar_fase — numa fase que nunca começou, com evidência
          // colhida por observar_projeto (git log/git diff/o teste da fase,
          // verde) ANTES desta chamada. Antes desta rodada a fase precisava
          // estar em curso, e a arquiteta era obrigada a gastar um executor
          // por fase só para ganhar o direito de dizer que não precisava.
          ja_existia: z
            .boolean()
            .optional()
            .describe(
              'true quando você CONFIRMOU com evidência (não só relato) que esta fase já estava pronta antes de começar — código de outra atividade, ou fora do ciclo. Funciona nos dois casos: (1) o executor relatou isso NA fase em curso — confirme e marque "ok" do jeito de sempre; (2) a fase NUNCA foi executada — marque direto, SEM executar_fase, desde que a evidência venha de observar_projeto (git log/git diff/o teste da fase) rodado antes desta chamada. Nos dois casos a fase vai para "ok"; o boletim final conta ela como "já existia", não como entregue nesta atividade. Ausente/false é o caso comum: trabalho de verdade feito agora, com a fase em curso.'
            )
        },
        async ({ numero, resultado, evidencia, achados, ja_existia }) => {
          // 2026-10-19: evidência acima do teto não é mais recusada — três
          // recusas seguidas numa fase custaram turnos inteiros na atividade da
          // versão. O texto inteiro vai para `evidencia-fase<N>.txt` e o veredito
          // fica com o começo e o nome do arquivo.
          if (typeof evidencia === 'string' && evidencia.trim().length > LIMITE_VEREDITO_FASE) {
            const guardada = atividades.anexarEvidenciaEmArquivo(numero, evidencia)
            if (guardada.ok) {
              const sufixo = ` — ver ${guardada.caminho}`
              evidencia = `${truncarNaFrase(evidencia.trim().replace(/\s+/g, ' '), LIMITE_VEREDITO_FASE - sufixo.length - 1)}${sufixo}`
            }
          }
          // G.25 §12 item 3 — teto/piso de verdade, no handler (ver `validarTetos`).
          const problema = validarTetos(
            { evidencia },
            {
              evidencia: [
                1,
                LIMITE_VEREDITO_FASE,
                undefined,
                'resuma em uma linha e ponha o resto em `<pasta-da-atividade>/evidencia-fase<N>.txt` com registrar_evidencia.'
              ]
            }
          )
          if (problema) return erro(problema)
          // Fase `so_comentario` (2026-10-24): a garantia é da máquina, não da palavra da Arquiteta. Só no "ok" de uma fase
          // em curso (uma já `ok` volta pelo "confirma de novo" de `marcarFase`; uma que nunca rodou não mudou nada):
          // o que ela mudou desde `inicio-fase-<N>.diff` tem de ser só linha de comentário. `ja_existia` não dispensa —
          // é a fase em curso que o executor pode ter mexido.
          let arquivosDeComentario: string[] | undefined
          if (resultado === 'ok') {
            const ativa = atividades.obterAtiva()
            const faseAlvo = ativa?.fases.find((f) => f.numero === numero)
            if (ativa && faseAlvo?.so_comentario && faseAlvo.estado === 'em-curso') {
              const conf = conferirFaseSoComentarioAoFechar(opts, ativa, numero)
              if (!conf.ok) return erro(conf.mensagem)
              arquivosDeComentario = conf.arquivos
            }
          }
          const r = atividades.marcarFase(numero, resultado, evidencia, achados, ja_existia)
          // 26/10: os arquivos que a fase de comentário mudou ficam na fase — é com eles que o `concluir_atividade` dá baixa,
          // sozinho, nos achados de comentário do review final (sem sub-atividade vazia). Avisa já aqui, para a Arquiteta saber.
          let avisoAchadosDeComentario = ''
          if (r.ok && arquivosDeComentario) {
            atividades.registrarArquivosDeComentario(numero, arquivosDeComentario)
            const baixados = atividades.resolverAchadosDeComentario()
            if (baixados) {
              avisoAchadosDeComentario = ` ${baixados} achado(s) de comentário do review final ficaram RESOLVIDOS por esta fase (a plataforma confirmou que só comentário mudou nos arquivos deles) — o concluir_atividade não os cobra mais.`
            }
          }
          // G.25 §7 (R4c): SEM await — a fase fechou "ok" de verdade
          // (`r.ok`), e é isso que dispara o review parcial em segundo
          // plano, em paralelo com o que a arquiteta fizer a seguir. Nunca
          // no "falhou": não há mudança nova para revisar, é a MESMA fase
          // reaberta. G.25 §10 item 8 (rodada 4d): também nunca em
          // `r.jaEstavaOk` — a SEGUNDA chamada confirmando uma fase que já
          // estava `ok` não tem diff novo nenhum; disparar de novo seria
          // pagar por um review idêntico ao que já rodou.
          // Fase de ambiente não tem diff: o review parcial gravaria um snapshot vazio à toa.
          const deAmbiente = atividades.obterAtiva()?.fases.find((f) => f.numero === numero)?.tipo === 'ambiente'
          if (REVIEW_POR_FASE && r.ok && resultado === 'ok' && !r.jaEstavaOk && !deAmbiente) revisorDeFundo.aoFaseOk(numero)
          // Item 2 da reavaliação: fase de tela fechada sem preview de pé lembra de subir e provar a tela (só no "ok" novo).
          let lembretePreview = ''
          if (r.ok && resultado === 'ok' && !r.jaEstavaOk && !ja_existia) {
            const ativaAgora = atividades.obterAtiva()
            const faseFechada = ativaAgora?.fases.find((f) => f.numero === numero)
            if (ativaAgora && faseFechada) {
              lembretePreview = lembreteDoPreviewNaFase(opts, ativaAgora, faseFechada, 'fechando')
              dispararAmbienteNaFase(opts, ativaAgora, faseFechada)
            }
          }
          return r.ok ? texto(`${r.mensagem}${avisoAchadosDeComentario}${lembretePreview}`) : erro(r.mensagem)
        }
      ),

      tool(
        'reabrir_fase',
        'Volta uma fase JÁ CONCLUÍDA (marcar_fase "ok") para pendente, com o MOTIVO registrado — a mesma fase, com a tentativa somada e visível no checklist, como a que falhou. Use quando um achado novo (o review, o teste de outra fase, o Jean) mostra que o que a fase entregou estava errado ou incompleto: a saída é reabri-la e executar_fase de novo, NÃO abrir uma fase nova para corrigir a concluída (isso deixava a original dizendo "passou" e o plano crescendo). Só com a atividade em execução e nenhuma fase em curso. Se o review final JÁ rodou, ele deixa de valer: concluir_atividade recusa até um revisar_mudanca "final" novo cobrir o código corrigido. As fases que dependem da reaberta e estão ok continuam ok — a resposta lista quais, para você conferir se a correção as atinge. Fase que não está ok não se reabre (pendente já pode ser executada; em curso fecha-se com marcar_fase).' + ACRESCIMO_REABRIR_FASE,
        {
          numero: z.number().int().min(1).describe('Número da fase concluída a reabrir.'),
          motivo: z.string().describe('O que a fase deixou errado ou incompleto e o que revelou isso — pelo menos uma frase, até 400 caracteres. Fica no historico.md, no PLAN.md e no estado da fase.')
        },
        async ({ numero, motivo }) => {
          const r = atividades.reabrirFase(numero, motivo)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'registrar_evidencia',
        'G.25 §8: grava a saída CRUA de um comando/teste de uma fase num arquivo à parte, `evidencia-fase<N>.txt`, na pasta da atividade — SEM limite de tamanho. Use quando a saída que embasa o veredito não cabe no campo "evidencia" de marcar_fase (até 200 caracteres): grave aqui primeiro, depois cite o nome do arquivo no veredito curto.',
        {
          numero: z.number().int().min(1).describe('Número da fase — o arquivo nasce "evidencia-fase<numero>.txt".'),
          texto: z.string().min(1).describe('A saída crua, sem limite — o comando, a saída completa, o que for preciso.')
        },
        async ({ numero, texto: corpo }) => {
          const r = atividades.registrarEvidenciaEmArquivo(numero, corpo)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      // ---------------------------------------------------------------------------------------------------------------
      // G.29 — as ferramentas dos agentes (PLANO-G29 §4). Os handlers moram em `src/main/agentes/ferramentas-*.ts` (puros em
      // relação ao servidor); aqui só o registro, com o esquema e a descrição de cada uma. A lista que cada PAPEL enxerga
      // (`FERRAMENTAS_POR_PAPEL`) é da ponte: registrar não é liberar.
      // ---------------------------------------------------------------------------------------------------------------

      tool('julgar_fase', DESCRICAO_JULGAR_FASE, ESQUEMA_JULGAR_FASE, async (args) => resposta(julgarFase(agentes, args, ganchosDeJulgamento(args.ja_existia)))),

      tool('registrar_achado', DESCRICAO_REGISTRAR_ACHADO, ESQUEMA_REGISTRAR_ACHADO, async (args) => resposta(registrarAchado(agentes, args))),

      tool('pedir_triagem', DESCRICAO_PEDIR_TRIAGEM, ESQUEMA_PEDIR_TRIAGEM, async (args) => resposta(pedirTriagem(agentes, args))),

      tool(
        'responder_triagem',
        DESCRICAO_RESPONDER_TRIAGEM,
        ESQUEMA_RESPONDER_TRIAGEM,
        async (args) => {
          const r = responderTriagem(agentes, args, { perguntouDepoisDe: (iso) => ultimaRespostaDoJeanEm >= Date.parse(iso) })
          if (r.ok && typeof args.texto === 'string') atividades.anotarNoCaderno('Arquiteta', `Triagem, decisão "${args.decisao}": ${args.texto.trim().slice(0, 1500)}`, { daPlataforma: true })
          return resposta(r)
        }
      ),

      tool('entregar_para_qa', DESCRICAO_ENTREGAR_PARA_QA, ESQUEMA_ENTREGAR_PARA_QA, async (args) => {
        // 14/11: a fumaça roda pelo mesmo chamar_api da QA (hosts da ficha, máscara de segredo, login por credencial), como a QA.
        const ativa = atividades.obterAtiva()
        const comoQa: ContextoDeAgentes = { ...agentes, papelAtual: () => ({ papel: 'qa' }) }
        const r = await entregarParaQaDoTechlead(agentes, args, {
          chamar: (item) => chamarApi(comoQa, { ...item }, { hostsExtras: ativa ? hostsDoPreviewVivo(ativa.pasta) : [], ...(ativa ? { sessaoDoPreview: sessaoDaApiDoPreviewDe(opts, ativa) } : {}) })
        })
        const depois = atividades.obterAtiva()
        if (depois?.estado === 'qa') {
          adiantarSuitesVelhas(opts, atividades, depois)
          // 15/11 (ambiente por atividade): a QA prova no código final — o ambiente reinicia nele e grava a foto (a prova de tela espera ele ficar de pé).
          reiniciarAmbienteNaEntregaAQa(opts, depois)
        }
        return resposta(r)
      }),

      // 14/11 (ponto 1 da avaliação da semana): a reprovação da QA não abre fase sozinha — o techlead diz a causa de cada falha.
      tool('classificar_reprovacao', DESCRICAO_CLASSIFICAR_REPROVACAO, ESQUEMA_CLASSIFICAR_REPROVACAO, async (args) => resposta(classificarReprovacao(agentes, args))),

      // 04/11 (item 5): "a terceira só com o Jean" não tinha caminho no código. O cartão é o ok dele; a rodada só abre com o clique.
      tool(
        'pedir_rodada_extra_da_qa',
        'Pede ao Jean, num cartão, mais UMA rodada de QA depois de gastas as duas (ex.: as rodadas provaram código velho, ou faltou prova de tela). Só com o clique "Liberar rodada" a atividade volta à QA, e a sessão passa a outro papel. Diga no motivo o que a rodada nova prova e por que as anteriores não valem.',
        { motivo: z.string().describe('Até 600 caracteres: o que a rodada nova prova e por que as anteriores não bastam.') },
        async ({ motivo }) => {
          const problema = validarTetos({ motivo }, { motivo: [20, 600, undefined, 'diga o que a rodada nova prova e por que as anteriores não bastam.'] })
          if (problema) return erro(problema)
          const resposta = await opts.perguntar({
            tipo: 'pergunta',
            natureza: 'permissao',
            rotulo: 'Permissão · mais uma rodada de QA',
            texto: `A QA chegou ao fim das rodadas que abre sozinha. Posso abrir mais uma?\n\n${motivo}\n\nSe a rodada nova depende de algo antes (republicar, criar a massa, corrigir o roteiro), escreva junto com o botão: vira a condição que o techlead cumpre antes de entregar.`,
            frase: 'Quero mais uma rodada de QA. O motivo está no cartão.',
            opcoes: [
              { rotulo: 'Liberar rodada', porque: PORQUE_DA_RODADA_EXTRA },
              { rotulo: 'Não liberar', porque: 'A atividade segue no fechamento, com a prova que há.' }
            ]
          })
          if (!resposta.texto.startsWith('Liberar rodada')) return texto(`O Jean não liberou a rodada: ${resposta.texto}`)
          // 14/11 (ponto 1: 13 de 13 cartões liberados, e a condição escrita junto não era cumprida): o que o Jean escreveu além do botão é condição.
          const condicao = condicaoDaRodadaExtra(resposta.texto)
          const r = atividades.liberarRodadaExtraDaQa(motivo, condicao ? { condicao } : {})
          if (!r.ok) return erro(r.mensagem)
          return texto(`${r.mensagem}\n\nA bola passou: encerre o turno; ${r.paraOTechlead ? 'o techlead cumpre a condição e entrega' : 'a QA assume na sequência'}.`)
        }
      ),

      // FLUXO-V3 (30/10): o review do código ANTES da publicação — o techlead entrega as fases de código à revisão, a Arquiteta
      // (momento `revisao`) faz o review final e libera a publicação. A lógica mora em `atividades.ts` e nos módulos dos papéis.
      tool('entregar_para_revisao', DESCRICAO_ENTREGAR_PARA_REVISAO, {}, async () => resposta(entregarParaRevisaoDoTechlead(agentes))),
      tool('liberar_publicacao', DESCRICAO_LIBERAR_PUBLICACAO, {}, async () => resposta(liberarPublicacao(agentes))),

      // Regra do teste (decisão do Jean, 28/10, depois da rodada 0 da REIN): o techlead decide arquivo, caso e situação do teste da
      // fase, e confere a redundância contra os testes da área, ANTES de `executar_fase` (que recusa a fase sem a decisão). A lógica
      // mora em `ferramentas-techlead.ts`; daqui vão a pasta, os comandos declarados e o `mapaDeTestes` do repositório da fase.
      tool('decidir_teste', DESCRICAO_DECIDIR_TESTE, ESQUEMA_DECIDIR_TESTE, async (args) => resposta(decidirTeste(agentes, args, ganchosDaDecisaoDeTeste))),

      // 09/11: o diff da fase para o techlead, que não tem Read (`tools: []`). Não conta como observação.
      tool('ler_diff_da_fase', DESCRICAO_LER_DIFF_DA_FASE, ESQUEMA_LER_DIFF_DA_FASE, async (args) => {
        const a = atividades.obterAtiva()
        if (!a) return erro('sem atividade ativa')
        const r = lerDiffDaFase(a.pasta, args)
        return r.ok ? texto(r.texto) : erro(r.texto)
      }),

      tool('entregar_veredito_qa', DESCRICAO_ENTREGAR_VEREDITO_QA, ESQUEMA_ENTREGAR_VEREDITO_QA, async (args) => resposta(entregarVereditoQa(agentes, args))),

      // PENDENCIAS-V2 item 13 (28/10): a correção do review final conferida pela própria Arquiteta, no lugar do 2º revisor. O diff
      // vem do snapshot `fases/fase-N.diff` que `executar_fase` grava; a lógica mora em `ferramentas-fechamento.ts`.
      tool(
        'conferir_correcao',
        DESCRICAO_CONFERIR_CORRECAO,
        ESQUEMA_CONFERIR_CORRECAO,
        async (args) =>
          resposta(
            conferirCorrecao(agentes, args, {
              lerDiffDaFase: (numero) => {
                const ativa = atividades.obterAtiva()
                if (!ativa) return null
                const caminho = join(ativa.pasta, PASTA_FASES, `fase-${numero}.diff`)
                try {
                  return existsSync(caminho) ? readFileSync(caminho, 'utf8') : null
                } catch {
                  return null
                }
              }
            })
          )
      ),

      // 14/11 (ponto 6 da avaliação da semana, docs/AVALIACAO-PONTO-6-LEGADO.md): o GET assinado na api/v1 do legado, pelo kit de prova da
      // ficha, sem cartão — para a PO e a Arquiteta do plano lerem o que o legado devolve HOJE antes da SPEC e do plano. Na semana de 09/11,
      // 8 fatos de GET chegaram tarde (formato de lista, código no lugar de texto, entidades HTML): 9 fases e 2 atividades novas.
      tool(
        'ler_legado',
        'GET assinado na api/v1 do legado (Ctrl-e), pelo kit de prova da ficha, no ambiente de TESTE — sem cartão do Jean. Para ver o que o legado devolve HOJE (campos, formato, listas, códigos) antes de escrever a SPEC ou o plano: o comportamento real que só aparecia na fase. Só leitura (GET); cada chamada abre uma sessão de teste na api/v1. Passe as rotas da api/v1 sem a barra inicial (ex.: "clientes/12", "listas/ie"), até 5; só letras, números e / _ . , : % = -. A plataforma envia o kit à pasta de prova do ambiente e roda o ler-api.php com a URL e a raiz da ficha; nunca imprime segredo.',
        {
          rotas: z.array(z.string()).min(1).max(5).describe('As rotas da api/v1 a ler (GET), sem a barra inicial: "clientes/12", "clientes?…" não (sem "?" nem "&").'),
          ambiente: z.string().optional().describe('O ambiente de teste com kit de prova na ficha; omita se só um tem.')
        },
        async ({ rotas, ambiente }) => {
          const ativa = atividades.obterAtiva()
          if (!ativa) return erro('sem atividade ativa: ler_legado grava o kit na provas/ da atividade.')
          const malFormadas = rotas.filter((r) => !/^[A-Za-z0-9][A-Za-z0-9/_.,:%=-]{0,200}$/.test(r.trim()) || r.includes('..'))
          if (malFormadas.length) return erro(`rota inválida: ${malFormadas.map((r) => `"${r}"`).join(', ')} — sem barra inicial, sem "..", sem "?" nem "&" (só letras, números e / _ . , : % = -).`)
          let fichas: ReturnType<typeof lerAmbientes>
          try {
            fichas = lerAmbientes(opts.projeto.pasta)
          } catch (e) {
            return erro(`não consegui ler a ficha dos ambientes: ${String((e as Error).message)}`)
          }
          const comKit = Object.entries(fichas).filter(([nome, f]) => !/prod/i.test(nome) && f.kitDeProva?.base && f.kitDeProva?.raiz)
          const escolhido = ambiente ? comKit.find(([nome]) => nome === ambiente) : comKit.length === 1 ? comKit[0] : undefined
          if (!escolhido) {
            return erro(
              comKit.length
                ? `diga o ambiente: ${comKit.map(([n]) => `"${n}"`).join(', ')}.`
                : 'nenhum ambiente de teste da ficha tem kit de prova com "base" e "raiz" (a URL da api/v1 e a pasta dela no servidor): peça ao Jean para completar a ficha. Enquanto isso, o legado se lê pelo código (observar_projeto) e pelo banco (consultar_ambiente, se for seu).'
            )
          }
          const [nomeAmb, ficha] = escolhido
          const mod = (await import(CAMINHO_AMBIENTE_MJS)) as {
            pastaDeProvaDoAmbiente?: (p: string, a: string) => string | null
            envioDeProvaSemCartao?: (p: string, a: string, d: string) => { semCartao: boolean; motivo?: string }
            enviarParaAmbiente: (p: string, a: string, o: string, d: string, extras?: string[]) => Promise<{ ok: boolean; saida: string }>
            comando?: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string }>
            comandoDeProvaSemCartao?: (p: string, a: string, c: string, b: string[]) => { semCartao: boolean; motivo?: string }
            comandoEscrita: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string; truncado?: boolean }>
          }
          const pastaProva = mod.pastaDeProvaDoAmbiente?.(opts.projeto.pasta, nomeAmb) ?? null
          if (!pastaProva) return erro(`o ambiente "${nomeAmb}" não tem pasta de prova válida na ficha (provaSemCartao): sem ela o kit não roda sem cartão.`)
          const kit = copiarKitsDeProva(opts.projeto.pasta, ativa.pasta).find((k) => k.ambiente === nomeAmb)
          const local = kit ? join(ativa.pasta, kit.pasta) : ''
          if (!kit || !existsSync(join(local, 'ler-api.php'))) return erro(`o kit de prova de "${nomeAmb}" não tem ler-api.php na pasta da ficha.`)
          // A pasta no servidor leva a versão do script: kit novo vai a pasta nova (o envio nunca sobrescreve).
          const { destino, comando: cmd } = comandoDoKitDeLeitura(ficha, pastaProva, readFileSync(join(local, 'ler-api.php')), rotas)
          const atalho = mod.comandoDeProvaSemCartao?.(opts.projeto.pasta, nomeAmb, cmd, [])
          if (!atalho?.semCartao) return erro(`a leitura não cabe no atalho sem cartão de "${nomeAmb}": ${atalho?.motivo ?? 'ponte sem o atalho'}. Nada rodou.`)
          const envio = mod.envioDeProvaSemCartao?.(opts.projeto.pasta, nomeAmb, destino)
          if (!envio?.semCartao) return erro(`o kit não pode ir sem cartão para "${destino}": ${envio?.motivo ?? 'ponte sem o atalho'}. Nada rodou.`)
          opts.emitir({ event: 'ferramenta-inicio', ator: atorDaSessao(), detalhe: true, nome: 'ler_legado', input: { ambiente: nomeAmb, rotas } })
          // O kit vem da provas/ da atividade, fora do projeto: sem a pasta como origem extra o envio recusa (1ª atividade de teste, 14/11).
          const enviado = await enviarKitDeLeitura(mod, opts.projeto.pasta, nomeAmb, local, destino, origensExtrasDoEnvio(atividades))
          if (!enviado.ok) return erro(`não consegui enviar o kit para a pasta de prova: ${enviado.saida.slice(0, 400)}`)
          const r = await mod.comandoEscrita(opts.projeto.pasta, nomeAmb, cmd)
          registrarEscritaNoIndice(opts, atividades, nomeAmb, 'leitura', `ler_legado ${rotas.join(' ')}`, r.ok)
          if (r.ok && papelDaPerna().papel === 'po') atividades.registrarOlhadaNaExperiencia('lerLegado')
          atividades.registrarLeituraDoLegado(rotas.map((x) => x.trim()), r.ok)
          const saida = mascararSegredosNaSaida(r.saida ?? '').slice(-12_000)
          opts.emitir({ event: 'ferramenta-fim', ator: atorDaSessao(), detalhe: true, saida: saida.slice(0, 4000), erro: !r.ok })
          return r.ok ? texto(`GET assinado em "${nomeAmb}" (${rotas.join(', ')}), sem cartão:\n\n${saida}`) : erro(`a leitura falhou em "${nomeAmb}":\n\n${saida}`)
        }
      ),

      tool(
        'chamar_api',
        DESCRICAO_CHAMAR_API,
        ESQUEMA_CHAMAR_API,
        async (args) => {
          const ativa = atividades.obterAtiva()
          // 15/11: o ambiente reinicia sozinho a cada fase; a chamada ao preview espera ele ficar de pé em vez de cair em "host não permitido".
          const espera = ativa ? await aguardarAmbienteDaUrl(ativa.pasta, [args.url]) : null
          if (espera?.esgotou) return erro(`o ambiente da atividade ainda está ${espera.estado === 'reiniciando' ? 'reiniciando' : 'subindo'} depois de 150 s de espera; repita a chamada daqui a pouco.`)
          const r = await chamarApi(agentes, args, { hostsExtras: ativa ? hostsDoPreviewVivo(ativa.pasta) : [], ...(ativa ? { sessaoDoPreview: sessaoDaApiDoPreviewDe(opts, ativa) } : {}) })
          // Avaliação de 30/10 (C4): a chamada que deu certo, na perna da PO, conta como "olhou a experiência" (aprovar_spec cobra).
          if (r.ok && papelDaPerna().papel === 'po') atividades.registrarOlhadaNaExperiencia('chamarApi')
          return resposta(r)
        }
      ),

      // G.29 melhorias por agente, bloco 4 (item 16) e bloco 5 (item 20). `ver_tela` serve à PO (discovery pela experiência) e à QA
      // (explorar sem roteiro); `dados_de_teste` é só da QA. A lista que cada papel enxerga é da ponte (`FERRAMENTAS_POR_PAPEL`).
      tool(
        'ver_tela',
        DESCRICAO_VER_TELA,
        ESQUEMA_VER_TELA,
        async (args) => {
          const ativa = atividades.obterAtiva()
          const espera = ativa ? await aguardarAmbienteDaUrl(ativa.pasta, [args.url]) : null
          if (espera?.esgotou) return erro(`o ambiente da atividade ainda está ${espera.estado === 'reiniciando' ? 'reiniciando' : 'subindo'} depois de 150 s de espera; repita a chamada daqui a pouco.`)
          const r = await verTela(agentes, args, {
            navegadorMjs: join(opts.base, 'navegador.mjs'),
            hostsExtras: ativa ? hostsDoPreviewVivo(ativa.pasta) : [],
            aoTerminar: (t) => opts.emitir({ event: 'tela', ator: atorDaSessao(), ...resumoDoEventoDeTela(t) })
          })
          // Avaliação de 30/10 (C4): a tela que abriu, na perna da PO, conta como "olhou a experiência" (aprovar_spec cobra).
          if (r.ok && papelDaPerna().papel === 'po') atividades.registrarOlhadaNaExperiencia('verTela')
          return resposta(r)
        }
      ),

      tool(
        'dados_de_teste',
        DESCRICAO_DADOS_DE_TESTE,
        ESQUEMA_DADOS_DE_TESTE,
        async (args) =>
          resposta(
            await dadosDeTeste(agentes, args, {
              // Import não-literal de propósito, como em `executar_no_ambiente`: `ambiente.mjs` mora em `ponte/` e não é gerado do TS.
              carregarAmbiente: async () => await import(CAMINHO_AMBIENTE_MJS),
              perguntar: (cartao) => opts.perguntar(cartao as Parameters<typeof opts.perguntar>[0]),
              rotuloDoBotao: ROTULO_EXECUTAR_NO_AMBIENTE,
              aoRodar: (ambiente, comando, ok) => registrarEscritaNoIndice(opts, atividades, ambiente, 'escrita', comando, ok)
            })
          )
      ),

      // FLUXO-V3 F7 (decisão do Jean, 30/10): a leitura só da QA — achar seletor, rota, data-testid e o texto do botão, nunca julgar código.
      // A lista de cada papel é de `papeis.ts`; a ferramenta ainda confere o papel por dentro.
      tool('ler_tela_no_codigo', DESCRICAO_LER_TELA_NO_CODIGO, ESQUEMA_LER_TELA_NO_CODIGO, async (args) => resposta(lerTelaNoCodigo(agentes, args))),

      tool(
        'registrar_pendencias',
        DESCRICAO_REGISTRAR_PENDENCIAS,
        ESQUEMA_REGISTRAR_PENDENCIAS,
        async (args) =>
          resposta(
            await registrarPendencias(agentes, args, {
              partirDeSugerido: () => {
                const origem = atividades.obterAtiva()
                return origem ? branchesSemMergeNaBase(opts, origem) : {}
              }
            })
          )
      ),

      tool(
        'documentar',
        DESCRICAO_DOCUMENTAR,
        ESQUEMA_DOCUMENTAR,
        async ({ arquivos, instrucao, motivo, base, repositorio }) => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          if (a.estado === 'concluida' || a.estado === 'cancelada') return erro(`a atividade está "${a.estado}".`)
          // Só no FECHAMENTO (decisão 9 do Jean). Durante a execução documento não é fase nem se escreve: o que faltou vira achado na fila
          // (techlead) e a Arquiteta o resolve aqui. A atividade do fluxo antigo (sem `agente`) não tem esse corte.
          if (a.agente && a.estado !== 'revisao' && a.estado !== 'aguardando-merge') {
            return erro(`estado atual é "${a.estado}" — documentar é do FECHAMENTO (atividade em "revisao"), depois do review final. Durante a execução documentação não é fase: o que faltou o techlead registra como achado, e você o resolve aqui.`)
          }
          // FLUXO-V3 F4 (30/10): `validarDocumentar` recusa a base de CONHECIMENTO (docs/.IA, CLAUDE.md, AGENTS.md) — ela é do
          // documentador de fundo (`ponte/documentador.mjs`), depois do merge, a partir do `para_documentar` de concluir_atividade.
          // Aqui só passa a base da verdade.
          const v = validarDocumentar(agentes, { arquivos, instrucao, motivo, base, repositorio })
          if (!v.ok) return erro(v.texto)
          const lista = arquivos.map((x) => x.trim()).filter(Boolean)
          const repoOk = conferirRepositorioDaFase(opts.projeto, repositorio, 'documentar', true)
          if (!repoOk.ok) return erro(repoOk.erro)
          const repoDoc = ehMultiRepo(opts.projeto) && repositorio && repositorio !== RAIZ_DO_PROJETO ? repositorioPorNome(opts.projeto, repositorio) : null
          if (repoDoc?.somenteLeitura) return erro(`${repoDoc.nome} é só leitura — nada se documenta nele.`)
          // 15/11: o miolo (branch, subagente, snapshot, registro) é `executarDocumentacao`, o mesmo caminho que o agente de documentação da
          // base da verdade usa em `concluir_atividade` (documentacaoDaVerdade.ts). A resposta à Arquiteta continua a daqui.
          const feita = await executarDocumentacao(opts, atividades, a, { repoDoc, lista, instrucao, motivo, base: v.base, repositorio })
          if (feita.tipo === 'erro') return erro(feita.mensagem)
          if (feita.tipo === 'nada') {
            return texto(
              `A documentação NÃO mudou nenhum arquivo (o diff é o mesmo de antes): o documento já dizia isso, ou o subagente foi barrado pelo envelope antes de escrever. Nada foi registrado em documentacoes (o custo, US$ ${feita.custoUsd.toFixed(4)}, foi somado).\n\nRelato do subagente:\n${feita.relato}`
            )
          }
          const { feito, mudados, numero, snapshot, r, modeloDoc } = feita
          const foraDoPedido = mudados.filter((m) => !lista.some((l) => m === l || m.endsWith(`/${l}`) || l.endsWith(`/${m}`)))
          return texto(
            `Documentação ${feito.registro.id} feita (${modeloDoc.modelo}, ${v.base === 'verdade' ? 'base da verdade' : 'base de conhecimento'}) — sem fase, sem techlead. Mudou: ${mudados.map((m) => `\`${m}\``).join(', ')}. Snapshot em fases/doc-${numero}.diff; custo US$ ${r.custoUsd.toFixed(4)} somado à atividade.\n\n` +
              `Relato do subagente:\n${r.resultado}\n\n` +
              `git diff --stat (só o que ele mudou):\n\`\`\`\n${statDoDiff(snapshot)}\n\`\`\`` +
              (foraDoPedido.length ? `\n\n⚠ mudou também ${foraDoPedido.map((m) => `\`${m}\``).join(', ')}, que você não pediu — confira o fases/doc-${numero}.diff.` : '') +
              (feito.baixados ? `\n\nBaixa automática em ${feito.baixados} achado(s) de documentação do review final (os arquivos que a documentação mudou) — nada de fase, nada de novo review.` : '') +
              (v.base === 'verdade' ? '\n\nBase da verdade: este documento só entra com o ok do Jean no merge (o cartão o lista à parte).' : '') +
              `\n\nO commit é seu: inclua ${mudados.map((m) => `\`${m}\``).join(', ')} em consolidar (arquivos). O review final não precisa rodar de novo por causa de documentação.`
          )
        }
      ),

      tool(
        'concluir_atividade',
        `Fecha a atividade ativa com sucesso — recusa se houver fase em curso ou não concluída. Escreva o resultado final (o que foi entregue, o que ficou de fora) antes de chamar; isto congela os artefatos, tira a atividade do session.md do projeto e move a pasta para o backlog. G.25 §8: "nao_confirmado" é campo SECUNDÁRIO — se vier vazio, a ferramenta aceita mesmo assim e grava "nada" (com um aviso na resposta), em vez de recusar; "resultado" e "consolidacao" continuam exigidos, porque são o que o Jean lê para saber o que foi entregue. TETOS: "resultado" e "nao_confirmado" aceitam até ${LIMITE_RESULTADO_CONCLUSAO} caracteres cada — acima disso a chamada é recusada e você a regera inteira. Merge autônomo em projeto com vários repositórios ou no Azure DevOps: esta ferramenta publica as branches, PEDE O OK DO JEAN listando o que entra em cada base e faz o merge (fast-forward) — não abra PR nem passe "producao"; se a base andou, ela recusa e diz como atualizar a branch antes.` + ACRESCIMO_CONCLUIR_ATIVIDADE,
        {
          // G.25 §12 item 3 — `resultado`/`consolidacao` sem `.min()`/`.max()`
          // no schema (ver `validarTetos`); o teto/piso de verdade é checado
          // no topo do handler.
          achados_descartados: z
            .string()
            .optional()
            .describe(
              'Só quando o Jean, na pergunta sobre os achados do review final, mandou DESCARTAR todos: a resposta dele, com as palavras dele. Sem isto, achado em aberto exige registrar_sub_atividade antes de concluir.'
            ),
          // 26/10 (REIN, duas vezes numa noite): achado que já foi resolvido NESTA atividade não precisa de sub-atividade vazia.
          achados_resolvidos: z
            .array(
              z.object({
                achado: z.string().describe('Qual achado em aberto: o NÚMERO da lista que a recusa mostra, ou um trecho do texto dele / "arquivo:linha".'),
                tipo: z
                  .enum(['comentario', 'documentacao', 'evidencia'])
                  .describe('comentario = corrigido por fase so_comentario; documentacao = por documentar (sem fase); evidencia = medido/registrado (ex.: "não foi medido" e você mediu). Achado de CÓDIGO não tem tipo: vai para registrar_sub_atividade.'),
                como: z
                  .string()
                  .describe('A prova que a plataforma confere: "fase N" (so_comentario fechada ok DEPOIS do review final), "documentar d-N" (documentacao: a documentação feita por documentar DEPOIS do review final; a baixa de achado de documento já é automática) ou, para evidencia, o arquivo na pasta da atividade ("provas/env-404.txt", "evidencia-fase3.txt") ou "fase N" fechada ok depois do final com a evidência registrada.')
              })
            )
            .optional()
            .describe(
              'Achados [bloqueia]/[corrige] do review final que JÁ FORAM resolvidos nesta atividade (comentário corrigido por fase so_comentario, documentação, ou medição registrada). Cada um com tipo e o "como" verificável; recusa se a prova não existir. Achado de comentário numa fase so_comentario posterior ao review já é baixado sozinho. Registrado no REVIEW.md.'
            ),
          resultado: z
            .string()
            .describe(
              // 25/10 (22/10, 1.0b: 1.275 contra 1.200, a chamada recusada e regerada): o teto vem com a meta, 15% abaixo.
              `Resumo final honesto da atividade, redigido por você — TETO de ${LIMITE_RESULTADO_CONCLUSAO} caracteres (acima disso a chamada é RECUSADA e você a regera inteira; mire em uns ${Math.floor(LIMITE_RESULTADO_CONCLUSAO * 0.85)}). O detalhe já está no historico.md e no REVIEW.md; aqui é o resumo que o Jean lê primeiro.`
            ),
          consolidacao: z
            .string()
            .describe(
              'O que aconteceu na consolidação (item 6): o commit é feito por `consolidar`, não por você digitando `git commit` numa fase — aqui é só o RELATO: o que você commitou (branch e mensagem, ou o hash que `consolidar` devolveu), ou por que NÃO havia o que commitar (nada versionável mudou, o arquivo está ignorado pelo git, o projeto não usa git, o Jean pediu para não commitar). Diga também se rodou a suíte/verify e o que ela deu. A PUBLICAÇÃO da branch da atividade (`git push`) acontece sozinha ao chamar esta ferramenta — não descreva isso aqui, o resultado dela vai anexado à sua resposta. O que continua sendo só do Jean é o merge em master/develop: isso não entra aqui.'
            ),
          // G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C, "o boletim de
          // entrega"): a terceira linha do boletim — hoje essa autocrítica só
          // morava solta no `turno-fim`/histórico, ilegível de fora da sessão.
          //
          // G.25 §8 alavanca 5: SEM `.min()` de propósito — campo SECUNDÁRIO.
          // Vazio não é recusado aqui (isso já custou duas recusas seguidas em
          // 2026-09-13, cada uma regenerando a chamada inteira — ver o
          // handler): a ferramenta aceita e grava "nada" por você, avisando.
          nao_confirmado: z
            .string()
            .max(
              tetoComFolga(LIMITE_RESULTADO_CONCLUSAO),
              recusaDeLimite('nao_confirmado', LIMITE_RESULTADO_CONCLUSAO, 'resuma numa lista curta.')
            )
            .optional()
            .describe(
              `TETO de ${LIMITE_RESULTADO_CONCLUSAO} caracteres (acima disso a chamada é recusada). O que VOCÊ (ou o review final) NÃO conseguiu confirmar antes de fechar — o que ficou sem evidência direta, uma suposição que não deu para testar, algo que o review apontou e você não verificou de novo. "nada" é a resposta quando tudo foi checado. Campo secundário: se vier vazio, a ferramenta grava "nada" por você — mas preencher de verdade é melhor que deixar a ferramenta adivinhar.`
            ),
          // G.22: só pesam em projeto de deploy autônomo com branch que mudou
          // arquivo versionado — ver `verificarProducaoAoConcluir`.
          producao: z
            .object({
              pr: z.string().min(1).describe('O PR (número ou URL) que levou a branch da atividade para a base.'),
              merge: z.string().min(7).describe('O sha do commit do merge NA BASE (o que merge_pull_request devolveu).'),
              deploys: z
                .string()
                .min(5)
                .describe('O estado final de cada plataforma, com o identificador do deploy (ex.: "Vercel ctrle2-web READY dpl_x; Railway api SUCCESS 7c50…").')
            })
            .optional()
            .describe(
              'Obrigatório quando o projeto publica em produção sozinho (deploy autônomo) e a branch da atividade mudou arquivos versionados: o PR, o sha do merge na base e os deploys. A ferramenta CONFERE no git que o merge está na base com o conteúdo da branch (e na Vercel que há deploy READY desse commit) e recusa se não estiver. Fora desse caso, deixe de fora.'
            ),
          roteiro_teste: z
            .string()
            .optional()
            .describe(
              'O roteiro de teste MANUAL para o Jean, escrito depois do review final: onde abrir (tela, rota, ambiente), o que fazer, passo a passo, e o que ele deve ver. Vai para o pedido de ok do merge e para o histórico.'
            ),
          documentacao: z
            .string()
            .optional()
            .describe(
              'NOTA para o agente de documentação (15/11: a Arquiteta não decide documentação): "nada — porque X" (a resposta padrão) ou o que você viu que vira documento e onde (ADR, regra de negócio, contrato). Vai para o histórico e para o agente que a plataforma roda NESTA chamada, antes do cartão do merge, para a base da verdade. A .IA em si quem escreve é o documentador de fundo, depois do merge, a partir de `para_documentar`.'
            ),
          sem_producao_motivo: z
            .string()
            .optional()
            .describe(
              'Só se, num projeto de deploy autônomo, o trabalho da branch NÃO deve ir para produção agora (ex.: o Jean pediu para segurar). A conclusão passa, mas fica registrado "NÃO foi para produção" com este motivo.'
            ),
          // Rodada 0 dos vendedores (08/11): o vermelho que já existia na base não tinha onde receber o ok do Jean.
          suite_vermelha_aceita: z
            .string()
            .optional()
            .describe(
              'Só quando a suíte que a plataforma mediu antes do cartão de merge saiu vermelha com uma falha que JÁ EXISTIA na base e o Jean, perguntado DEPOIS da medida, aceitou concluir assim: as palavras da resposta dele (o rótulo da opção basta). A plataforma confere a resposta e não roda a suíte de novo.'
            ),
          // FLUXO-V3 F4 (30/10, docs/FLUXO-V3.md §4): a .IA saiu do fechamento. O que a Arquiteta sabe e o diff não diz vai aqui, para
          // o documentador de fundo (Sonnet, depois do merge). Teto em `validarTetos`, no handler, como `resultado`.
          para_documentar: z
            .string()
            .optional()
            .describe(
              `NOTAS para os agentes de documentação (a Arquiteta não decide documentação): o agente da base da verdade, que a plataforma roda NESTA chamada antes do cartão do merge, e o documentador de FUNDO (base de conhecimento), depois do merge. O que eles precisam saber e o diff não diz (até ${TETO_PARA_DOCUMENTAR} caracteres): decisões tomadas e o porquê, o que o review achou sobre documento, armadilhas que a atividade achou, o que mudou de contrato (rota, campo, evento), comandos novos — e, por repositório tocado, o que vale para ele. Vai para observacoes/para-documentar.md; o documentador de fundo lê isto e o diff do merge e atualiza a docs/.IA e o CLAUDE.md de cada repositório, commitando só isso. Sem o campo ele decide pelo diff. Não repita o resultado nem a história.`
            ),
          // 14/11 (ponto 3, mudança 3): o destino de cada comentário que o Jean escreveu nos cartões (estado_da_atividade os lista).
          comentarios_atendidos: z
            .array(
              z.object({
                comentario: z.string().describe('O id do comentário (cj-N), como estado_da_atividade e a recusa o mostram.'),
                como: z.string().describe('Como foi atendido: a fase, a prova ou a pendência que o cumpre, ou "era só observação: …" (8 a 400 caracteres).')
              })
            )
            .optional()
            .describe(
              'O que foi feito com cada comentário do Jean nos cartões desta atividade (os de devolução de um ok que ele depois aprovou já estão atendidos). Os que ficarem sem destino aparecem no cartão do merge como "em aberto". A plataforma cobra uma vez só.'
            ),
          conferencia: campoConferencia,
          fraseParaOJean: campoFraseParaOJean
        },
        async ({ resultado, consolidacao, nao_confirmado, producao, sem_producao_motivo, documentacao, roteiro_teste, fraseParaOJean, achados_descartados, achados_resolvidos, para_documentar, suite_vermelha_aceita, comentarios_atendidos, conferencia }) => {
          // 26/10 (REIN): antes de cobrar o destino dos achados, dá baixa nos que JÁ foram resolvidos aqui — o de comentário que
          // uma fase `so_comentario` corrigiu (sozinho, pelo que a plataforma mediu no diff) e os que a Arquiteta declara em
          // `achados_resolvidos` com a prova. Só o que sobra pede atividade nova.
          const baixadosAuto = atividades.resolverAchadosDeComentario()
          if (baixadosAuto) {
            atividades.registrar(
              'O que a Arquiteta decidiu com cada achado',
              `${baixadosAuto} achado(s) de comentário do review final foram corrigidos por fase so_comentario nesta atividade (arquivo conferido pela plataforma); não viraram atividade nova.`
            )
          }
          if (achados_resolvidos?.length) {
            const rr = atividades.resolverAchadosDoFinal(achados_resolvidos)
            if (!rr.ok) return erro(rr.mensagem)
            atividades.registrar(
              'O que a Arquiteta decidiu com cada achado',
              'Resolvido(s) nesta atividade, sem atividade nova:\n' +
                rr.resolvidos.map((x) => `- ${x.arquivo ? `${x.arquivo}${x.linha ? `:${x.linha}` : ''} — ` : ''}${x.texto.slice(0, 200)} → ${x.resolvido?.tipo}: ${x.resolvido?.como}`).join('\n')
            )
          }
          // Decisão do Jean (2026-10-22): achado do review final não vira fase, mas não se perde — vai para uma
          // atividade nova vinculada antes de concluir.
          const abertos = atividades.obterAtiva()?.achadosDoFinalAbertos ?? 0
          if (abertos > 0 && achados_descartados?.trim()) {
            // A palavra do Jean fica no REVIEW.md, ao lado do veredito que ele descartou.
            atividades.registrar('O que a Arquiteta decidiu com cada achado', `O Jean descartou os ${abertos} achado(s) do review final: "${achados_descartados.trim()}"`)
          }
          if (abertos > 0 && !achados_descartados?.trim()) {
            return erro(
              // Decisão do Jean (2026-10-24): o mesmo texto fixo, com os mesmos rótulos, que `revisar_mudanca` devolve.
              `O review final deixou ${abertos} achado(s) [bloqueia]/[corrige] que ainda não foram para uma atividade nova. Antes de concluir: ` +
                textoDaPerguntaDosAchados(atividades.profundidadeDaCadeia()) +
                // 26/10: a lista numerada é o que `achados_resolvidos` aponta; sem ela a Arquiteta abria sub-atividade vazia.
                `\n\nEm aberto (aponte por número, por arquivo:linha do "onde" ou por um trecho do texto):\n${listaDosAchadosAbertos(atividades.achadosDoFinalEmAberto())}\n\n` +
                'Se algum JÁ foi resolvido nesta atividade (comentário corrigido por fase so_comentario, documentação feita por documentar DEPOIS do review, ou um "não foi medido" que você mediu e registrou em provas/), NÃO abra sub-atividade: chame concluir_atividade de novo com achados_resolvidos [{achado: <número>, tipo, como}]. Achado de código segue para a atividade nova.'
            )
          }
          // G.29: a FILA de achados (techlead, QA e review, `fases/achados.jsonl`) — [bloqueia]/[corrige] sem destino também barram a
          // conclusão: o fechamento dá destino a cada um (fase de correção, pendência) ou o Jean descarta. nit e endurece nunca barram.
          const ativaDaFila = atividades.obterAtiva()
          const filaSemDestino = ativaDaFila ? achadosDaFilaSemDestino(ativaDaFila.pasta) : []
          if (filaSemDestino.length && achados_descartados?.trim() && ativaDaFila) {
            for (const x of filaSemDestino) marcarDestinoDoAchado(ativaDaFila.pasta, x.id, 'descartado')
            atividades.registrar('O que a Arquiteta decidiu com cada achado', `O Jean descartou ${filaSemDestino.length} achado(s) da fila (${filaSemDestino.map((x) => x.id).join(', ')}): "${achados_descartados.trim()}"`)
          } else if (filaSemDestino.length) {
            return erro(
              `A fila de achados (fases/achados.jsonl) tem ${filaSemDestino.length} achado(s) [bloqueia]/[corrige] sem destino:\n` +
                filaSemDestino.map((x) => `- ${x.id} [${x.nivel}] ${x.oQue.slice(0, 160)}${x.onde ? ` (${x.onde})` : ''}`).join('\n') +
                '\n\nDê destino a cada um antes de concluir: o que está no ESCOPO da SPEC vira fase de correção (acrescentar_fase, origem review, com "achados": [ids]); o que está FORA vira pendência (registrar_pendencias, com "achados": [ids]). ' +
                'Se o Jean mandou descartá-los, concluir_atividade com achados_descartados (as palavras dele).'
            )
          }
          // G.25 §8 alavanca 5 (decisão do Jean): "nao_confirmado" é
          // SECUNDÁRIO — vazio/ausente não é recusado, é aceito-com-aviso
          // virando "nada". A investigação de por que `concluir_atividade`
          // foi recusada DUAS VEZES SEGUIDAS na sessão do laboratório
          // "reabrir" (2026-09-13, 3 chamadas em 40s) apontou para esta
          // classe de recusa: o `.min(1)` que este campo tinha (e o `.max(240)`
          // de `fraseParaOJean`, ver `campoFraseParaOJean`) falhavam na
          // VALIDAÇÃO DO SCHEMA — antes mesmo de a chamada chegar a este
          // handler — e o SDK MCP devolve, para esse tipo de falha (`too_small`/
          // `too_big`, diferente de `unrecognized_keys`, que já tinha
          // mensagem própria em `ferramentaEstrita.ts`), um erro genérico sem
          // dizer qual campo nem o que fazer. A arquiteta via um "Invalid
          // arguments" e regenerava a chamada de 3.800 caracteres inteira, às
          // cegas, em vez de corrigir só o campo que falhou — daí as DUAS
          // tentativas perdidas antes da terceira, que passou. A causa MAIS
          // PROVÁVEL, entre os campos que tinham teto/piso sem mensagem
          // própria: `fraseParaOJean` (min 15/max 240 — fácil de estourar
          // escrevendo em prosa) ou `nao_confirmado`/`consolidacao` vazios (se
          // a arquiteta considerou "nada a dizer" e deixou em branco). Os dois
          // ganharam mensagem reparadora acima; `nao_confirmado` também ganhou
          // aceitar-com-aviso, por ser o secundário dos dois.
          //
          // G.25 §12 item 3 — a amostra do "teste complexo" (2026-09-14)
          // provou que a mensagem reparadora do SCHEMA (parágrafo acima)
          // ainda não é garantia: `cancelar_atividade` com `fraseParaOJean`
          // acima de 240 voltou a devolver o JSON cru do validador. `resultado`/
          // `consolidacao`/`fraseParaOJean` não validam mais tamanho no
          // schema (ver `campoFraseParaOJean`/`validarTetos`) — só aqui,
          // depois que a chamada já chegou ao handler.
          const problemaFrase = problemaFraseParaOJean(fraseParaOJean)
          if (problemaFrase) return erro(problemaFrase)
          const problema = validarTetos(
            { resultado, consolidacao, nao_confirmado, para_documentar },
            {
              nao_confirmado: [0, LIMITE_RESULTADO_CONCLUSAO, undefined, 'resuma numa lista curta.'],
              // FLUXO-V3 F4: notas para o documentador de fundo, não a história — o diff ele lê sozinho.
              para_documentar: [0, TETO_PARA_DOCUMENTAR, undefined, 'corte para decisões, armadilhas, contratos e comandos novos — o documentador lê o diff do merge sozinho.'],
              resultado: [
                10,
                LIMITE_RESULTADO_CONCLUSAO,
                'diga em pelo menos uma frase o que foi entregue.',
                'resuma o essencial — o detalhe fica no historico.md/REVIEW.md, que já foram escritos.'
              ],
              consolidacao: [
                1,
                Infinity,
                'diga o que foi commitado (branch e mensagem) ou por que NÃO havia o que commitar — "nada a commitar porque X" é resposta legítima, silêncio não é.'
              ]
            }
          )
          if (problema) return erro(problema)
          // Avaliação de 30/10 (C6): "md5 conferido" sem prova na atividade não entra na conclusão (a sexta atividade da REIN fez isso).
          {
            const ativaDaProva = atividades.obterAtiva()
            const semProva = ativaDaProva ? recusaDeConferenciaSemProva({ resultado, nao_confirmado, consolidacao }, ativaDaProva) : null
            if (semProva) return erro(semProva)
          }
          // 14/11 (ponto 3, mudança 3): os comentários do Jean ganham destino antes do cartão do merge. Cobrança UMA vez: na segunda
          // chamada o que sobrou vai ao cartão como "em aberto" e o Jean decide (uma recusa em laço no fechamento custaria mais que isso).
          if (comentarios_atendidos?.length) {
            const ca = atividades.atenderComentarios(comentarios_atendidos)
            if (!ca.ok) return erro(ca.mensagem)
          }
          {
            const ativaDosComentarios = atividades.obterAtiva()
            // A devolução de um ok (com `gate`) se resolve no próximo ok do mesmo gate — a do merge, no cartão que vem logo depois desta
            // cobrança; cobrá-la aqui travaria o cartão onde o Jean decide de novo. Ela aparece no cartão do merge, na lista.
            const abertosDoJean = ativaDosComentarios ? comentariosEmAberto(ativaDosComentarios).filter((c) => !c.gate) : []
            if (abertosDoJean.length && ativaDosComentarios && !ativaDosComentarios.comentariosCobradosEm && !ativaDosComentarios.teste) {
              atividades.marcarComentariosCobrados()
              return erro(
                `O Jean escreveu ${abertosDoJean.length === 1 ? 'um comentário' : `${abertosDoJean.length} comentários`} nos cartões desta atividade que ainda não têm destino:\n` +
                  abertosDoJean.map((c) => `- ${c.id} (${c.cartao}, ${horaLocal(c.em)}): "${c.texto.replace(/\s+/g, ' ').slice(0, 400)}"`).join('\n') +
                  '\n\nPara cada um, confira se foi cumprido (a fase, a prova em provas/, a pendência) e chame concluir_atividade de novo com `comentarios_atendidos` [{comentario: "cj-N", como: "…"}]. O que não foi cumprido: cumpra antes (fase, pendência) ou diga por quê. O que ficar sem destino vai ao cartão do merge como "em aberto" — esta cobrança é uma vez só.'
              )
            }
          }
          const naoConfirmadoTrim = (nao_confirmado ?? '').trim()
          const naoConfirmadoVeioVazio = !naoConfirmadoTrim
          const naoConfirmadoFinal = naoConfirmadoVeioVazio ? 'nada' : naoConfirmadoTrim

          // Lido ANTES: `concluir` arquiva a pasta e a atividade deixa de ser a
          // ativa — depois disso não há mais de onde tirar título e slug.
          const a = atividades.obterAtiva()
          // 30/10 (REIN, 1.32 / BG): as correções do review final (fases 14–18) foram mergeadas e a atividade concluída sem republicar —
          // a homologação ficou com o build anterior. Só vale onde a atividade já publicou; o Jean decidir deixar a publicação para
          // depois (pendência registrada, com "publica" no título ou no motivo) libera.
          if (a) {
            const defasagem = publicacaoDefasada({
              entradasDoIndice: agentes.entradasDoIndice?.(a.slug) ?? [],
              fases: fasesForaDoAmbiente(a.fases, coberturaDoAmbienteDe(opts)),
              slug: a.slug,
              para: 'concluir',
              pendencias: a.pendencias ?? [],
              ambientesDosRepositorios: ambientesDosRepositoriosDaFicha(opts.projeto.pasta)
            })
            if (defasagem.defasada) return erro(defasagem.mensagem)
            // 15/11 (ambiente por atividade, etapa 3a): o veredito da QA vale para a foto do ambiente em que ela provou. Fase de código de repositório
            // coberto ok DEPOIS dele invalida a prova dos critérios que ela atende — a conclusão cobra a prova nova só deles.
            const refazer = a.qa?.exigida && a.qa.ultimoVeredito === 'aprovado' ? provasInvalidadasDaAtividade(opts, a) : null
            if (refazer?.ids.length) {
              // A rodada de QA é da PLATAFORMA: a entrega seguinte do techlead a abre sem cartão. Aqui só chega o que ela não abre (teto de rodadas).
              return erro(
                `o código mudou depois do veredito da QA (fase${refazer.fases.length > 1 ? 's' : ''} ${refazer.fases.join(', ')}, em repositório coberto pelo ambiente da atividade): a prova de ${refazer.ids.join(', ')} deixou de valer. ` +
                  (proximaRodadaDaQa(a).abre
                    ? 'A rodada nova da QA abre na entrega do techlead (entregar_para_qa), sem cartão ao Jean: devolva a bola a ele (uma fase acrescentada, ou a correção que falta) e conclua depois do veredito novo.'
                    : 'As rodadas da QA chegaram ao teto: só com o ok do Jean (pedir_rodada_extra_da_qa) a QA prova de novo esses critérios; ou registre a decisão dele de concluir sem a prova nova.')
              )
            }
          }
          // A condução entra no registro ANTES de fechar, para o historico.md
          // fechar com o número certo (ver custos.ts) — é a última estimativa
          // que existe antes do total_cost_usd real do fim do turno, então é
          // a melhor que temos na hora de escrever a história.
          const conducaoUsd = opts.custoDaConducaoUsd?.()
          if (a && conducaoUsd !== undefined) {
            atividades.registrarCustoConducao(conducaoRegistravel(a, conducaoUsd))
          }

          // A branch da atividade é PUBLICADA ao concluir (decisão do Jean,
          // G8.8.8b) — é assim que ele testa fora desta máquina. O que
          // continua sendo dele, sempre à parte, é o MERGE em master/develop
          // (item 6 da metodologia revisado). Só existe branch para publicar
          // quando a atividade tem `ambiente` (§ criarBranchDaAtividade); sem
          // isso não há o que fazer aqui, e não é erro.
          //
          // Falha é RELATADA, nunca engolida: sem rede ou sem permissão no
          // remoto não pode virar uma conclusão muda sobre o fato de que a
          // branch não saiu desta máquina — é exatamente o silêncio que a
          // decisão do Jean proíbe.
          // docs/PLANO-MERGE-MULTI-REPO.md: com o merge na base pelo caminho
          // abaixo, as travas do `concluir` (fase pendente ou em curso,
          // consolidação em branco) são conferidas ANTES — o merge não volta.
          if (a && mergeComGate(opts)) {
            const impedimento = atividades.impedimentoParaConcluir(consolidacao)
            if (impedimento) return erro(impedimento)
          }
          // 15/11 (decisão do Jean): a base da VERDADE deixa de ser decidida pela Arquiteta. A plataforma roda o agente de documentação aqui,
          // depois das travas e antes de publicar e de montar o cartão: o commit dele entra no push das branches e na lista do merge. A resposta
          // normal é "nada". Só em atividade conduzida por agentes e com cartão de merge; nunca bloqueia (a falha vira aviso no cartão e pendência).
          let blocoDaDocumentacaoDaVerdade = ''
          if (a && a.agente && mergeComGate(opts)) {
            blocoDaDocumentacaoDaVerdade = await passoDaDocumentacaoDaVerdade(opts, atividades, a, { paraDocumentar: para_documentar, documentacao })
          }
          let publicacao = ''
          if (a && ehMultiRepo(opts.projeto)) {
            // Fase 5 do plano multi-repo: cada repositório com branch é
            // publicado, e qualquer falha BLOQUEIA a conclusão.
            const p = publicarPorRepositorio(opts, a)
            if (!p.ok) {
              return erro(`A publicação falhou em algum repositório — a atividade continua aberta:\n${p.texto}\n\nResolva (rede, credencial, branch) e chame concluir_atividade de novo; o que já foi publicado fica como está.`)
            }
            publicacao = p.texto ? `\n\n**Publicação:**\n${p.texto}` : ''
          } else if (a?.branch && !a.ambiente) {
            // 06/11 (item 13): a branch de atividade sem ambiente é local (criarBranchSemAmbiente) — não há para onde publicar.
            // Item 12: a fala de fechamento mandava o Jean "conferir a branch antes de aprovar", e não havia nada a aprovar.
            publicacao = `\n\n**Onde ficou:** branch \`${a.branch}\`, local no clone do projeto (sem ambiente, nada é publicado). Na sua fala de fechamento, diga isso ao Jean em palavras simples; não há merge nem ok a pedir.`
          } else if (a?.branch && semCommitAlemDaBase(opts.projeto.pasta, a.branch, branchBaseDaAtividade(opts, a))) {
            publicacao = `\n\n**Publicação:** \`${a.branch}\` sem commit além da base — não publicada.`
          } else if (a?.branch && a.teste) {
            // 15/11 (rodada 3 da REIN): rodada de teste não faz push (ver `publicarPorRepositorio`).
            publicacao = `\n\n**Publicação:** rodada de teste — \`${a.branch}\` fica só no clone da VPS, sem push.`
          } else if (a?.branch) {
            const push = git(opts.projeto.pasta, ['push', '-u', 'origin', a.branch])
            publicacao = push.ok
              ? `\n\n**Publicação:** \`git push -u origin ${a.branch}\` — ${push.saida || 'ok'}`
              : `\n\n**Publicação:** ⚠ FALHOU — \`git push -u origin ${a.branch}\`: ${push.saida || '(sem saída)'}. O merge em master/develop continua sendo do Jean, mas ele não consegue testar isto fora desta máquina até a publicação funcionar; relate isto sem tentar de novo sozinha se a causa não for óbvia (rede, credencial).`
          }

          // G.22: a trava de produção vem ANTES de fechar — recusada, a
          // atividade continua viva e ela sabe exatamente o que falta.
          //
          // docs/PLANO-MERGE-MULTI-REPO.md: com vários repositórios, ou no
          // Azure DevOps, o merge autônomo passa pelo ok do Jean (`gate-merge`)
          // e é feito aqui mesmo — `producao` (o fluxo de PR do GitHub) não vale.
          // G.29: durante o gate do merge a atividade fica em "aguardando-merge" (a tela passa a saber que a vez é do Jean; antes o estado
          // continuava "executando"), e volta a "revisao" se o gate não termina em merge — recusa do Jean, imagem que falta, plano de
          // merge inválido. Só quando há gate: no deploy autônomo sem gate não há quem esperar. E só na atividade conduzida por
          // agentes (`agente` gravado): a do fluxo antigo (sem `agente`) continua "executando" durante o gate e depois dele — o que
          // PLANO-G29 §2 manda ("atividade sem os campos novos lê como hoje") e o que `testar-multi-repo.mjs` confere em sete casos.
          const comGateDeMerge = !!a && !!a.agente && mergeComGate(opts)
          if (comGateDeMerge) atividades.marcarAguardandoMerge()
          // G30 §3: numa rodada de teste SEM gate de merge (projeto de uma pasta, deploy autônomo do GitHub) não há cartão a
          // devolver — a produção simplesmente não é cobrada nem feita; a atividade fecha aqui com o bloco "sem merge" e a ponte
          // completa o fim da rodada (medição, régua, `merge: 'nao-feito-teste'`) ao ver o resultado. Com gate, o caminho é o de
          // sempre até o cartão, e `mergeComOkDoJean` recusa depois dele (a guarda dura).
          const producaoVerificada = !a
            ? ({ ok: true, bloco: '', linha: undefined } as const)
            : mergeComGate(opts)
              ? await mergeComOkDoJean(opts, atividades, a, resultado, sem_producao_motivo, roteiro_teste, suite_vermelha_aceita, para_documentar, conferencia)
              : a.teste
                ? ({ ok: true, bloco: '\n\n**Merge:** rodada de teste — sem merge (G30 §3); as branches ficam só nos clones da VPS, sem push.', linha: 'rodada de teste: sem merge' } as const)
                : await verificarProducaoAoConcluir(opts, a, producao, sem_producao_motivo)
          if (!producaoVerificada.ok) {
            if (comGateDeMerge) atividades.voltarDoMerge()
            return erro(producaoVerificada.mensagem)
          }
          // 01/11: o ambiente de teste volta para a base ANTES de arquivar — depois a sessão termina e ninguém o faria.
          let blocoDepoisDoMerge = ''
          const publicarDepois = (producaoVerificada as { publicarDepois?: PublicacaoDepoisDoMerge[] }).publicarDepois ?? []
          if (publicarDepois.length) {
            for (const p of publicarDepois) {
              const r = await publicarNoAmbienteComOk(planoDeVoltarParaABase(p))
              const saida = r.content.map((c) => ('text' in c ? c.text : '')).join('\n').trim()
              // 12/11 (7.7a): a volta que falhou era colada no boletim com o mesmo rótulo de sucesso, e a atividade concluía dizendo que
              // publicou. Falhou: o rótulo diz, o Jean vê no topo e a próxima publicação nesse ambiente sabe que ele não está na base.
              const falhou = !!(r as { isError?: boolean }).isError || /\bFALHOU\b|NÃO RODOU/.test(saida)
              if (falhou) atividades.registrarAmbienteForaDaBase(p.ambiente, p.base, truncarNaFrase(saida, 400))
              else atividades.registrarAmbienteNaBase(p.ambiente)
              blocoDepoisDoMerge += falhou
                ? `\n\n**⚠ ${p.ambiente} NÃO voltou para a \`${p.base}\`** — o ambiente continua com os arquivos publicados, mas o git dele não está na base. Antes da próxima publicação nele, alguém precisa conferir e acertar (\`git status\` e \`git checkout -f -B ${p.base} origin/${p.base}\`).\n${truncarNaFrase(saida, 1500)}`
                : `\n\n**${p.ambiente} de volta para a \`${p.base}\`:** ${truncarNaFrase(saida, 1500)}`
            }
          }
          // 15/11 (etapa 3b): a homologação dos repositórios cobertos sai da base mergeada, pelo ok do merge. Depois da volta do teste05 (cartão próprio).
          for (const p of (producaoVerificada as { publicarNaHomologacao?: PublicacaoDaHomologacao[] }).publicarNaHomologacao ?? []) blocoDepoisDoMerge += await publicarHomologacaoDepoisDoMerge(p)
          // Fechou: o preview que a Arquiteta subiu durante as fases (`subir_preview`) cai ANTES de a pasta ir para o backlog,
          // porque é nela que mora o `preview.json` com o pid. O do gate do merge já caiu quando o Jean respondeu.
          if (a) await fecharAmbienteDaAtividade(opts, a.pasta)

          // O que o fechamento deixa para o documentador de fundo (a mesma gravação da rodada de teste, que recusa antes de chegar aqui).
          if (a) gravarParaDocumentar(opts, a, para_documentar)

          // docs/PLANO-IA-ENXUTA.md: a decisão de documentar fica no histórico. Ausente
          // é aceito (como `nao_confirmado`), mas fica dito que não foi declarada.
          const blocoDocumentar = `\n\n**Documentar:** ${documentacao?.trim() || '_não declarada pela Arquiteta_'}${roteiro_teste?.trim() ? `\n\n**Roteiro de teste para o Jean:**\n\n${roteiro_teste.trim()}` : ''}`
          // G.29: o boletim lista as pendências (pendencias.json), lidas ANTES de fechar — `concluir` move a pasta para o backlog.
          // 15/11: o merge já foi feito (ou a rodada de teste fechou sem ele): a conclusão não volta mais. Só agora a falha da documentação
          // da base da verdade vira pendência, lida do estado da ÚLTIMA passada; uma só, e antes da leitura abaixo para entrar no boletim.
          if (a) registrarPendenciaSeAUltimaPassadaFalhou(a.pasta)
          const pendenciasLidas = a ? lerPendencias(a.pasta) : null
          const pendenciasDaAtividade = pendenciasLidas?.ok ? pendenciasLidas.valor : (a?.pendencias ?? [])
          const blocoPendencias = textoDasPendencias(pendenciasDaAtividade)
          const custoPorPapel = a?.custoPorPapelUsd ?? {}
          const r = atividades.concluir(resultado, consolidacao + producaoVerificada.bloco + blocoDepoisDoMerge + blocoDocumentar + (blocoPendencias ? `\n\n**Pendências (${pendenciasDaAtividade.length}):**\n${blocoPendencias}` : ''), naoConfirmadoFinal)
          if (!r.ok) {
            if (comGateDeMerge) atividades.voltarDoMerge()
            return erro(r.mensagem)
          }
          // Fechou de verdade: o que a condução gastou até aqui ficou nesta atividade; a próxima começa do zero.
          opts.fecharContaDaConducao?.()
          await derrubarVpnDaAtividade(opts)
          // 08/11: a sessão de login das provas de tela morre com a atividade.
          if (a) apagarSessoesDeTela(opts.projeto.apelido, basename(a.pasta), opts.home)
          // O relato da volta à base vai também na resposta (25/10): era só um aviso solto, e a Arquiteta não sabia que o clone
          // sujo ficou onde estava.
          const devolvidos = a ? devolverClonesABase(opts, a) : []
          if (devolvidos.length) opts.emitir({ event: 'aviso', tipo: 'clone-na-base', texto: `Clones depois de concluir:\n${devolvidos.join('\n')}` })
          const blocoClones = devolvidos.length ? `\n\n**Clones depois de concluir:**\n${devolvidos.join('\n')}` : ''
          // G.25 §11 (rodada 4e, achado 2) — "um custo só": os TRÊS números
          // que `concluir()` acabou de calcular E GRAVAR em `atividade.json`
          // (`custoFasesUsd`, `custoConducaoUsd`, `custoTotalUsd = fases +
          // condução`), emitidos aqui para o ÍNDICE (`ponte/indice.mjs`)
          // projetar exatamente os mesmos três — em vez de reconstruir o
          // total por conta própria a partir de eventos soltos (`fase-fim`
          // sem os reviews, o defeito medido: US$ 1,17 no índice contra
          // US$ 2,61 no boletim). Só quando os três vieram number — `r`
          // sempre os tem quando `r.ok`, mas o tipo é opcional por causa do
          // `return { ok: false, ... }` sem eles, mais acima em `concluir()`.
          if (typeof r.custoFasesUsd === 'number' && typeof r.custoConducaoUsd === 'number' && typeof r.custoTotalUsd === 'number') {
            opts.emitir({
              event: 'custo-final',
              fases: r.custoFasesUsd,
              conducao: r.custoConducaoUsd,
              total: r.custoTotalUsd,
              // G.29: quanto cada papel gastou de condução (po | arquiteta | techlead | qa) — a conta que mostra se o techlead em Sonnet baixou a da Arquiteta.
              porPapel: custoPorPapel
            })
          }
          if (a) {
            // A deriva e o custo saem da mensagem que a própria `concluir`
            // montou, em vez de serem recalculados aqui: recalcular seria o
            // segundo lugar que declara a mesma coisa e desatualiza (§0.3.2).
            const deriva = r.mensagem.match(/\*\*Deriva do plano:\*\*[^\n]*/)?.[0] ?? ''
            const custo = r.mensagem.match(/\*\*Custo da atividade:\*\*[^\n]*/)?.[0] ?? ''
            // G.24 A3: `truncarNaFrase`, não `.slice` cru — o defeito medido
            // era o aviso cortado no meio da palavra sem marca nenhuma.
            //
            // G.25 §9 (R4d, item 6, achado do ctrle2): o bloco Produção
            // (`producaoVerificada.bloco`) entrava DEPOIS do Resultado, e
            // `truncarNaFrase(LIMITE_BLOCO_AVISO)` cortava o texto ANTES de
            // chegar nele — só o `historico.md` (via `consolidacao +
            // producaoVerificada.bloco`, acima) ficava com a prova. Vai
            // PRIMEIRO agora, fora do que trunca: nunca cai no corte.
            opts.avisar({
              tipo: 'concluida',
              atividade: { titulo: a.titulo, slug: a.slug },
              texto:
                `A atividade **${a.titulo}** foi concluída.` +
                (producaoVerificada.bloco ? `\n${producaoVerificada.bloco.trimStart()}${blocoDepoisDoMerge}` : '') +
                `\n\n**Consolidação:** ${truncarNaFrase(consolidacao, LIMITE_BLOCO_AVISO)}\n\n` +
                `**Resultado:** ${truncarNaFrase(resultado, LIMITE_BLOCO_AVISO)}` +
                (deriva ? `\n\n${deriva}` : '') +
                (custo ? `\n\n${custo}` : '') +
                (blocoPendencias ? `\n\n**Pendências (${pendenciasDaAtividade.length}):**\n${truncarNaFrase(blocoPendencias, LIMITE_BLOCO_AVISO)}` : '') +
                publicacao,
              frase: fraseParaOJean,
              // G.29: quantas pendências o fechamento registrou (a lista está em pendencias.json, que a tela lê no detalhe).
              pendencias: pendenciasDaAtividade.length,
              // G.24 §3.C: o boletim de quatro linhas que `concluir()` já
              // devolveu estruturado — só `pronto`/`naoConfirmado` truncam
              // aqui (apresentação, não fato — ver o comentário de
              // `AtividadeService.boletim`, atividades.ts). `producao`
              // (G.25 §9, R4d, item 6) é a QUINTA linha, opcional — só
              // existe quando `verificarProducaoAoConcluir` mediu uma
              // produção de verdade (`linha`, acima).
              ...(r.boletim
                ? {
                    boletim: {
                      pronto: truncarNaFrase(r.boletim.pronto, 240),
                      doPlano: r.boletim.doPlano,
                      naoConfirmado: truncarNaFrase(r.boletim.naoConfirmado, 400),
                      custoTempo: r.boletim.custoTempo,
                      ...(producaoVerificada.linha ? { producao: producaoVerificada.linha } : {}),
                      // G.27 §3: a linha `nits`, quando `concluir()` já a
                      // computou (`AtividadeService.boletim`) — repassa tal e
                      // qual, sem truncar (é uma frase curta, sempre).
                      ...(r.boletim.nits ? { nits: r.boletim.nits } : {}),
                      // G.28 §3 E5 / G.25 §10 item 5 (rodada 4d): a linha
                      // `criterios` ("N de M") — `AtividadeService.boletim()`
                      // já a computa, mas este objeto era montado campo a
                      // campo e esqueceu de repassá-la: uma atividade com
                      // `criterios` C1–C4 na SPEC e fase `ok` com `atende`
                      // fechava sem a linha, mesmo com tudo certo em
                      // `atividade.json`. Sem truncar, mesma régua de `nits`.
                      ...(r.boletim.criterios ? { criterios: r.boletim.criterios } : {})
                    }
                  }
                : {})
            })
          }
          // O resumo termina com ambiente/branch/base (quando há) e o roteiro
          // de deploy — sempre TEXTO, nunca executado (Fase 6 do G.8.8a).
          const extra = `${a ? infoAmbiente(opts, a) : ''}${publicacao}${blocoDaDocumentacaoDaVerdade}\n\n${lerRoteiroDeploy(opts.projeto.pasta)}`
          // G.25 §8 alavanca 5: aceito-com-aviso — "nao_confirmado" veio
          // vazio e a ferramenta gravou "nada" sozinha; dito aqui, não
          // escondido, para não virar um "tudo confirmado" que ninguém
          // decidiu de verdade.
          const avisoNaoConfirmado = naoConfirmadoVeioVazio
            ? '\n\n[aceito-com-aviso: "nao_confirmado" veio vazio — gravado como "nada". Se havia algo não confirmado, registre com registrar_atividade.]'
            : ''
          const respostaFinal = texto(`${r.mensagem}${blocoClones}${extra}${avisoNaoConfirmado}${blocoPendencias ? `\n\n**Pendências registradas (${pendenciasDaAtividade.length}) — estão no boletim:**\n${blocoPendencias}` : ''}`)

          // Situação `arquiteta:consolidacao-pendencia` (item 18): medida
          // aqui, mecanicamente — nunca presumida do texto que ela escreveu em
          // `consolidacao`, pelo mesmo motivo de `caminhosInvisiveisAoGit`:
          // medir, não confiar em relato. Duas formas de medir, e a escolha
          // entre elas importa:
          //
          //  - COM branch de ambiente (`a.branch`): conta os commits entre a
          //    BASE do ambiente e a branch da atividade — zero é o sinal sem
          //    ambiguidade de que nada foi commitado, porque a branch nasceu
          //    exatamente dali (`criarBranchDaAtividade`, em `aprovar_plano`).
          //    NÃO usa `git status` aqui: árvore limpa também é o resultado
          //    normal de quem JÁ commitou tudo — confundir os dois faria esta
          //    seção aparecer em toda conclusão bem-sucedida, o oposto de
          //    "situacional".
          //  - SEM branch de ambiente (atividade comum, sem isolamento): não
          //    há uma base para medir "o que ESTA atividade commitou"
          //    separado do histórico do projeto, então cai no que o próprio
          //    contrato recomenda conferir — `git status --porcelain` vazio.
          //    Aqui a ambiguidade (árvore limpa por já ter commitado tudo vs.
          //    por não haver nada versionável) é real; é exatamente o que a
          //    seção situacional existe para a arquiteta resolver, olhando.
          // A contagem da branch é `nadaCommitadoNaBranch` (a mesma do observar_projeto). Projeto multi sem repositório com branch fica
          // `false`, como sempre: a raiz dele nem é repositório para o `git status`.
          let semNadaParaCommitar = false
          const medidaDaBranch = a ? nadaCommitadoNaBranch(opts, a) : null
          if (medidaDaBranch !== null) {
            semNadaParaCommitar = medidaDaBranch
          } else if (!(a && ehMultiRepo(opts.projeto))) {
            const statusFinal = git(opts.projeto.pasta, ['status', '--porcelain'])
            semNadaParaCommitar = statusFinal.ok && !statusFinal.saida
          }
          // A conclusão tem a vez própria (07/11): é a medição que vale, e o observar_projeto do meio da atividade não pode calá-la por
          // ter anexado a mesma seção antes. O preço, aceito pelo Jean: numa atividade que observou o git limpo e fechou sem commit, a
          // seção aparece duas vezes.
          return semNadaParaCommitar && primeiraVez('arquiteta:consolidacao-pendencia:conclusao', a?.slug)
            ? comSituacional(respostaFinal, 'arquiteta:consolidacao-pendencia')
            : respostaFinal
        }
      ),

      tool(
        'cancelar_atividade',
        'Encerra a atividade ativa SEM concluir — use quando o Jean desistir ou redirecionar para outra coisa. A história do que foi tentado fica registrada, não é apagada.',
        {
          // G.25 §12 item 3 — sem `.min()`/`.max()` no schema (ver
          // `validarTetos`): foi ESTA ferramenta, com `fraseParaOJean` acima
          // de 240, que devolveu o JSON cru do validador MCP na amostra do
          // "teste complexo" (2026-09-14), mesmo depois da correção da 4d em
          // `ferramentaEstrita.ts`.
          motivo: z.string().describe(`Por que foi cancelada — até ${LIMITE_RESULTADO_CONCLUSAO} caracteres.`),
          fraseParaOJean: campoFraseParaOJean
        },
        async ({ motivo, fraseParaOJean }) => {
          // G.25 §12 item 3 — teto/piso de verdade, no handler (ver `validarTetos`).
          const problemaFrase = problemaFraseParaOJean(fraseParaOJean)
          if (problemaFrase) return erro(problemaFrase)
          const problema = validarTetos(
            { motivo },
            {
              motivo: [
                3,
                LIMITE_RESULTADO_CONCLUSAO,
                'diga em poucas palavras por que foi cancelada.',
                'resuma — o detalhe já está no historico.md.'
              ]
            }
          )
          if (problema) return erro(problema)
          const a = atividades.obterAtiva()
          // G.24 A3: mesmo espelho de `concluir_atividade` — cancelar também
          // gasta condução, e o registro (e o aviso) precisam do número
          // antes de a atividade fechar e `a` deixar de ser a ativa.
          const conducaoUsd = opts.custoDaConducaoUsd?.()
          if (a && conducaoUsd !== undefined) {
            atividades.registrarCustoConducao(conducaoRegistravel(a, conducaoUsd))
          }
          // Cancelar também derruba o preview de `subir_preview`, antes de a pasta mudar de lugar (o pid mora nela).
          if (a) await fecharAmbienteDaAtividade(opts, a.pasta)
          const r = atividades.cancelar(motivo)
          if (!r.ok) return erro(r.mensagem)
          await derrubarVpnDaAtividade(opts)
          opts.fecharContaDaConducao?.() // mesmo recorte de `concluir_atividade`: o gasto até aqui é desta atividade
          if (a) apagarSessoesDeTela(opts.projeto.apelido, basename(a.pasta), opts.home) // 08/11: a sessão de login das provas morre com a atividade
          // Cancelar também devolve os clones à base (25/10): a atividade cancelada deixava o clone na branch dela, e a
          // seguinte lia a branch errada. Clone sujo (o trabalho inacabado da própria atividade) não é tocado, só dito.
          // G30 (decisão 2 do Jean, 28/10): numa rodada de teste as branches `feat/<slug>-teste-N` são a REFERÊNCIA da rodada
          // (o `desde` de uma etapa restaura a partir do sha delas) — cancelar NÃO apaga branch nenhuma, local nem remota; só os
          // clones voltam à base, como em qualquer cancelamento. `devolverClonesABase` nunca apagou branch, e aqui fica dito que
          // não pode passar a apagar.
          const devolvidos = a ? devolverClonesABase(opts, a) : []
          if (devolvidos.length) opts.emitir({ event: 'aviso', tipo: 'clone-na-base', texto: `Clones depois de cancelar:\n${devolvidos.join('\n')}` })
          // G.25 §11 (rodada 4e, achado 2) — mesmo `custo-final` de
          // `concluir_atividade`, acima: cancelar também fecha a atividade,
          // e o índice precisa dos três números certos aqui também.
          if (typeof r.custoFasesUsd === 'number' && typeof r.custoConducaoUsd === 'number' && typeof r.custoTotalUsd === 'number') {
            opts.emitir({
              event: 'custo-final',
              fases: r.custoFasesUsd,
              conducao: r.custoConducaoUsd,
              total: r.custoTotalUsd
            })
          }
          if (a) {
            const custo = r.mensagem.match(/\*\*Custo da atividade:\*\*[^\n]*/)?.[0] ?? ''
            opts.avisar({
              tipo: 'cancelada',
              atividade: { titulo: a.titulo, slug: a.slug },
              texto:
                `A atividade **${a.titulo}** foi CANCELADA (não concluída).\n\n` +
                `**Motivo:** ${truncarNaFrase(motivo, LIMITE_BLOCO_AVISO)}` +
                (custo ? `\n\n${custo}` : ''),
              frase: fraseParaOJean
            })
          }
          return texto(`${r.mensagem}${devolvidos.length ? `\n\n**Clones depois de cancelar:**\n${devolvidos.join('\n')}` : ''}`)
        }
      ),

      tool(
        'publicar_codigo',
        'Commita e publica (`git push`) a branch da atividade NO MEIO dela — antes da fase de ambiente que busca a branch no origin (`git fetch` + `git checkout -B` no servidor). Só entra o que as fases de código OK tocaram: sem "arquivos", todos os que delas têm mudança pendente; com "arquivos", só esses, e recusa o que não for de fase (documentação é do consolidar, no fechamento). Recusa com fase de código em curso, fora da branch da atividade ou em repositório só leitura. Rodada de teste commita e não publica. Nunca peça ao Jean commit ou push de código de fase: é esta ferramenta.',
        {
          mensagem: z
            .string()
            .min(3, recusaDeMinimo('mensagem', 3, 'escreva a mensagem do commit, no padrão do projeto.'))
            .describe('A mensagem do commit, no padrão do projeto (o que as fases fizeram) — pode ter várias linhas.'),
          repositorio: z.string().optional().describe('Num projeto com vários repositórios: qual (obrigatório; uma chamada por repositório). Projeto de uma pasta só: não informe.'),
          arquivos: z
            .array(z.string().min(1))
            .optional()
            .describe('Opcional: os caminhos do commit, relativos ao repositório. Sem isto, entram todos os arquivos das fases de código ok com mudança pendente.')
        },
        async ({ mensagem, repositorio, arquivos }) => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          const antesDoReview = recusaDePublicacaoAntesDoReview(a)
          if (antesDoReview) return erro(`nada foi commitado nem enviado: ${antesDoReview}`)
          const r = publicarCodigoDaAtividade(opts, a, mensagem, arquivos, repositorio)
          if (r.ok) opts.emitir({ event: 'codigo-publicado', repositorio: repositorio ?? null, resumo: r.mensagem.slice(0, 300) })
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'anotar_no_caderno',
        `Escreve no caderno da atividade (\`caderno.md\`), que PO, Arquiteta e techlead recebem na abertura de cada perna. Anote antes de passar a bola o que o próximo papel precisaria redescobrir: a decisão e o porquê, o \`arquivo:linha\` que você conferiu, o que mediu e o que descartou. Não repita plano, SPEC nem estado da atividade. Até ${TETO_DA_NOTA_DO_CADERNO} caracteres por nota e ${TETO_DO_CADERNO} no caderno; passou, reescreva tudo com substituir_tudo: true, mantendo as respostas do Jean.`,
        {
          texto: z.string().describe('A nota, curta e direta.'),
          substituir_tudo: z.boolean().optional().describe('true: troca o caderno inteiro por este texto, o resumo do que ainda vale.')
        },
        async ({ texto: nota, substituir_tudo }) => {
          const quem = { po: 'PO', arquiteta: 'Arquiteta', techlead: 'Techlead', qa: 'QA' }[atorDaSessao()]
          const r = atividades.anotarNoCaderno(quem, nota, { substituirTudo: substituir_tudo === true })
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'registrar_prova',
        'Grava um texto como PROVA na pasta da atividade (`provas/<nome>.md`) — fora do repositório, então não entra em diff nem commit. Para o que o Jean pediu "em arquivo" e que não é documentação do projeto: um relatório que ele confere junto do ok (ex.: "onde sobra o ClienteRepositoryCtrle"), um levantamento, a evidência de um critério. Regrava se o nome já existe (diga isso no texto, se importar). Documentação do projeto é `documentar`; decisão e pendência, `registrar_atividade`/`registrar_pendencias`.',
        {
          nome: z.string().describe('O nome do arquivo, sem extensão: letras minúsculas, dígitos e "-" (ex.: "c11", "residuo-do-clienterepositoryctrle"). Vai para provas/<nome>.md.'),
          texto: z.string().describe(`O conteúdo, em markdown, até ${TETO_DA_PROVA} caracteres.`)
        },
        async ({ nome, texto: conteudo }) => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          const limpo = nome.trim().toLowerCase()
          if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(limpo)) return erro('"nome": só letras minúsculas, dígitos e "-", até 60, sem extensão (ex.: "c11").')
          if (!conteudo.trim()) return erro('"texto" vazio: nada foi gravado.')
          if (conteudo.length > TETO_DA_PROVA) return erro(`"texto" com ${conteudo.length} caracteres; o teto é ${TETO_DA_PROVA}. Resuma e grave de novo.`)
          const dir = join(a.pasta, 'provas')
          mkdirSync(dir, { recursive: true })
          const caminho = join(dir, `${limpo}.md`)
          const existia = existsSync(caminho)
          writeFileSync(caminho, conteudo.endsWith('\n') ? conteudo : `${conteudo}\n`, 'utf8')
          return texto(`${existia ? 'regravado' : 'gravado'}: provas/${limpo}.md (${conteudo.length} caracteres). Cite o caminho onde o Jean vai procurar (o resultado do concluir, o cartão).`)
        }
      ),

      tool(
        'consolidar',
        'G.25 §8 (item 6 da metodologia): COMMITA a consolidação da atividade — `git add` NOMINAL (nunca `-A`) e `git commit`, na pasta do projeto. SEM executor: é você commitando direto, pela ferramenta — não abra uma fase inteira só para um `git commit` (o que já custou uma fase inteira numa atividade medida). Recusa se a branch atual for a base do ambiente (ou master/develop, sempre protegidas) ou se algum caminho de "arquivos" estiver fora da pasta do projeto. Depois de consolidar, relate o hash e o resumo no campo `consolidacao` de `concluir_atividade` — esta ferramenta não fecha a atividade sozinha.',
        {
          mensagem: z
            .string()
            .min(3, recusaDeMinimo('mensagem', 3, 'escreva a mensagem do commit, no padrão do projeto.'))
            .describe('A mensagem do commit, no padrão do projeto — pode ter várias linhas.'),
          arquivos: z
            .array(z.string().min(1))
            .min(1)
            .describe(
              'OBRIGATÓRIO: os caminhos que entram NESTE commit, relativos à raiz do projeto — NOMINAL, nunca `-A`; uma pasta vale pelo que mudou dentro dela. Cada um precisa ter mudança pendente: um caminho sem mudança recusa o commit inteiro (era assim que um "fix" já commitado levava outra coisa com a mensagem errada). Commits separados = chamadas uma depois da outra, cada uma com a sua lista. Num projeto com vários repositórios: com "repositorio", relativos a ele; sem, com o nome do repositório na frente ("api/app/X.php").'
            ),
          repositorio: z
            .string()
            .optional()
            .describe(
              'Num projeto com vários repositórios: só este. Sem isto, commita em CADA repositório da atividade que tem mudança, com a mesma mensagem. Projeto de uma pasta só: não informe.'
            )
        },
        async ({ mensagem, arquivos, repositorio }) => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          // Avaliação de 30/10 (C1): o review final disse "Suíte: não rodada" e nenhuma fase de medição a rodou — não há commit sem a medida.
          {
            // 01/11 (REIN, GET /clientes/{cod} no Ctrle): repositório sem suíte não tem o que medir — a fase de medição fecha sem teste
            // gravado (o harness só roda corredor reconhecido ou comando declarado) e o consolidar ficava preso para sempre.
            const suite = suiteDoReviewPendente(a, 'ok', comandosDeTesteDaAtividade(opts, atividades)[0], { repositorioSemSuite: repositoriosDeCodigoSemSuite(opts, atividades, a) })
            if (suite) return erro(`consolidar recusado: ${suite}`)
          }
          {
            if (ehMultiRepo(opts.projeto)) {
              const r = consolidarPorRepositorio(opts, a, mensagem, arquivos, repositorio)
              return r.ok ? texto(r.mensagem) : erro(r.mensagem)
            }
          }
          if (repositorio) return erro('este projeto tem uma pasta só — não informe "repositorio"')
          const pasta = opts.projeto.pasta

          const branchAtual = git(pasta, ['rev-parse', '--abbrev-ref', 'HEAD'])
          if (!branchAtual.ok) {
            return erro(`não consegui ler a branch atual com "git rev-parse --abbrev-ref HEAD": ${branchAtual.saida}`)
          }
          // "master"/"develop" protegidas INCONDICIONALMENTE, sempre (mesma
          // régua do push em `criarBranchDaAtividade`); a base do AMBIENTE
          // desta atividade, quando há uma, entra também — consolidar nunca
          // commita direto na base, só na branch da atividade.
          const branchBase = branchBaseDaAtividade(opts, a)
          const protegidas = new Set(['master', 'develop', ...(branchBase ? [branchBase] : [])])
          if (protegidas.has(branchAtual.saida.trim())) {
            return erro(
              `a branch atual é "${branchAtual.saida.trim()}", protegida (master/develop, ou a base "${branchBase ?? '?'}" do ambiente desta atividade) — consolidar não commita direto nela. Mude para a branch da atividade (${a.branch ?? 'ainda não criada — aprove o plano'}) antes.`
            )
          }

          const lista = arquivos ?? []
          if (!lista.length) {
            return erro(
              'diga o que entra no commit em "arquivos" — a lista é obrigatória (o consolidar sem lista levava tudo o que estava sujo, até o que não era desta mensagem). Se nada mudou dentro do git, não há o que consolidar: diga isso em "consolidacao" de concluir_atividade.'
            )
          }
          const foraDaPasta = lista.filter((c) => !dentroDaPasta(pasta, c))
          if (foraDaPasta.length) {
            return erro(
              `arquivo(s) fora da pasta do projeto: ${foraDaPasta.join(', ')} — "arquivos" só aceita caminhos dentro de ${pasta}.`
            )
          }
          const parados = semMudanca(pasta, lista)
          if (parados.length) {
            return erro(
              `sem mudança pendente em ${parados.join(', ')} — já foi commitado, ou o caminho está errado? Confira com observar_projeto (git status --short, git log -3 --stat) e mande só o que mudou. Nada foi commitado.`
            )
          }

          const recusaDaMensagem = recusaDeMensagemComRastro(mensagem)
          if (recusaDaMensagem) return erro(recusaDaMensagem)
          const add = git(pasta, ['add', '--', ...lista])
          if (!add.ok) return erro(`"git add" falhou: ${add.saida}`)
          const proibido = conferirOQueVaiEntrar(pasta, a)
          if (proibido) {
            git(pasta, ['reset', '-q', '--', ...lista])
            return erro(`${proibido} Nada foi commitado.`)
          }

          // `-F` por arquivo temporário, não `-m`: a mensagem pode ter várias
          // linhas, e escapar isso num argv é mais frágil do que um arquivo.
          const arquivoTemp = join(tmpdir(), `mikoshi-consolidar-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`)
          let commit: { ok: boolean; saida: string }
          try {
            writeFileSync(arquivoTemp, mensagem, 'utf8')
            commit = git(pasta, ['commit', '-F', arquivoTemp])
          } finally {
            try {
              rmSync(arquivoTemp, { force: true })
            } catch {
              // Arquivo temporário — falha ao apagar não pode derrubar um commit que já aconteceu.
            }
          }
          if (!commit.ok) return erro(`"git commit" falhou: ${commit.saida}`)

          const hash = git(pasta, ['rev-parse', 'HEAD'])
          const stat = git(pasta, ['show', '--stat', '--oneline', 'HEAD'])
          const sobra = arquivosModificados(pasta)
          return texto(
            `Commit ${hash.ok ? hash.saida.slice(0, 12) : '(hash não lido)'} na branch \`${branchAtual.saida.trim()}\` — ${lista.length} arquivo(s):\n\n${lista.map((c) => `- ${c}`).join('\n')}\n\n${stat.saida || commit.saida}${sobra.length ? `\n\nFicou sem commit: ${sobra.join(', ')}` : ''}`
          )
        }
      ),

      tool(
        'corrigir_commit',
        'Troca SÓ A MENSAGEM do último commit da branch da atividade num repositório (`git commit --amend -F`, sem `--no-verify`: o hook de commit roda) — para o caso de um commit ter ficado com a mensagem errada, que antes não tinha saída (consolidar só cria commit novo). Não muda conteúdo: recusa se houver QUALQUER coisa no index, e confere que a árvore do commit é a mesma depois. Recusa, sem mudar nada, quando: o commit já foi PUBLICADO (existe em branch remota, no upstream da branch ou no origin agora — reescrever o que saiu quebra quem puxou); a branch é a base do ambiente ou master/main/develop; a branch atual não é a da atividade; o último commit não é desta atividade (está na base, ou não há base para provar) ou é um merge; ou o repositório é só leitura. Num projeto com vários repositórios, diga qual em `repositorio`. Não serve para esconder commit nem para acrescentar arquivo: para isso, commit novo com consolidar.',
        {
          mensagem: z
            .string()
            .min(3, recusaDeMinimo('mensagem', 3, 'escreva a mensagem nova do commit, no padrão do projeto.'))
            .describe('A mensagem NOVA e inteira do commit (substitui a de antes), no padrão do projeto — pode ter várias linhas.'),
          repositorio: z.string().optional().describe('Num projeto com vários repositórios: em qual emendar (obrigatório). Projeto de uma pasta só: não informe.')
        },
        async ({ mensagem, repositorio }) => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          const r = corrigirUltimoCommit(opts, a, mensagem, repositorio)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      ...construirFerramentasDeIntegracoes()
    ]
  })
}
