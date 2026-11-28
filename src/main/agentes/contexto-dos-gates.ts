/**
 * O que as ferramentas de GATE da Arquiteta (`aprovar_spec`, `definir_fases`, `aprovar_plano`) usam do fecho de
 * `criarFerramentasArquiteta` e dos ajudantes de `arquiteta.ts` (15/11, avaliação de 14/11, foco 7.1: fatiar o arquiteta.ts).
 *
 * Por que um contexto e não import direto: os ajudantes vivem em `arquiteta.ts`, que importa estes arquivos; importar de volta
 * criaria um ciclo em tempo de execução. Aqui só entram TIPOS de `arquiteta.ts` (`import type` some na compilação), e o
 * `arquiteta.ts` monta o objeto uma vez e o passa na chamada — o mesmo molde do `ContextoDeAgentes`, sem variável global.
 * Comportamento idêntico ao de antes: as funções passadas são as mesmas que o handler chamava no fecho.
 */
import type { AtividadeService } from '../atividades'
import type { AmbienteDoProjetoFora } from '../ambienteDoProjeto'
import type {
  arquivosCitados,
  arvoresSujasAntesDoPlano,
  conferirBranchAntesDoPlano,
  avisarTamanho,
  avisoDePublicacaoNoOk,
  completarContratoNoSpecJson,
  consultasAoAmbienteQueChegaram,
  contratoParaOSpecJson,
  criarBranchDaAtividade,
  declararContrato,
  exigeContrato,
  fasesQueFiltramPorBancoSemMedida,
  hostsDoPreviewVivo,
  objetivoParaOCartao,
  OpcoesArquiteta,
  preparoDaConferencia,
  problemaFraseParaOJean,
  procurarConsumidoresPelaPlataforma,
  projetoTemPreview,
  renomearBranchDaAtividade,
  semASecaoDoContrato,
  tetoComFolga,
  textoDaDevolucaoDoChat,
  textoDaSpecNoGate,
  validarNomeDeBranch,
  validarTetos
} from '../arquiteta'
import type { ContextoDeAgentes } from './ferramentas-techlead'

/** O que `texto()` e `erro()` do fecho devolvem: o bloco de conteúdo do MCP (o erro leva `isError`). */
export type BlocoDeResposta = { content: Array<{ type: 'text'; text: string }>; isError?: true }

export type GanchosDosGates = {
  opts: OpcoesArquiteta
  atividades: AtividadeService
  /** `texto`/`erro` do fecho: passam por `entregar` (recado do Jean, aviso de compactação, avisos de tamanho). */
  texto: (t: string) => BlocoDeResposta
  erro: (t: string) => BlocoDeResposta
  papelDaPerna: ContextoDeAgentes['papelAtual']
  ondeAPoOlhaAExperiencia: () => { urls: string[]; apis: string[] }
  loginsDaFicha: () => string[]
  primeiraVez: (chave: string, slug: string | undefined | null) => boolean
  comSituacional: <R extends { content: Array<{ type: 'text'; text: string }> }>(r: R, chave: string) => R
  fluxoComAgentes: () => boolean
  lerClaudeMdDoRepositorio: (repositorio: string | undefined) => string
  /** 17/11: o passo da base da verdade (agente de documentação do fechamento) roda neste projeto? Mesma condição de `concluir_atividade`. */
  passoDaVerdadeNoFechamento: () => { roda: boolean; motivo: string; existe?: (caminhoRelativo: string) => boolean; acha?: (nomeDoArquivo: string) => string[] }
  /** Os comandos de ambiente de um plano (a guarda do servidor); '' = nada a recusar. */
  recusaDosComandosDeAmbienteDoPlano: (
    fases: ReadonlyArray<{ numero?: number; nome?: string; tipo?: string; instrucao?: string; padroes?: readonly string[]; repositorio?: string | null }>,
    primeiroNumero?: number,
    fasesDeContexto?: ReadonlyArray<{ tipo?: string; repositorio?: string | null }>
  ) => Promise<string>
  // Ajudantes de `arquiteta.ts` (módulo), passados em vez de importados — ver o comentário do arquivo.
  tetoComFolga: typeof tetoComFolga
  avisarTamanho: typeof avisarTamanho
  problemaFraseParaOJean: typeof problemaFraseParaOJean
  exigeContrato: typeof exigeContrato
  declararContrato: typeof declararContrato
  objetivoParaOCartao: typeof objetivoParaOCartao
  contratoParaOSpecJson: typeof contratoParaOSpecJson
  preparoDaConferencia: typeof preparoDaConferencia
  textoDaSpecNoGate: typeof textoDaSpecNoGate
  textoDaDevolucaoDoChat: typeof textoDaDevolucaoDoChat
  arquivosCitados: typeof arquivosCitados
  consultasAoAmbienteQueChegaram: typeof consultasAoAmbienteQueChegaram
  fasesQueFiltramPorBancoSemMedida: typeof fasesQueFiltramPorBancoSemMedida
  projetoTemPreview: typeof projetoTemPreview
  renomearBranchDaAtividade: typeof renomearBranchDaAtividade
  validarNomeDeBranch: typeof validarNomeDeBranch
  validarTetos: typeof validarTetos
  procurarConsumidoresPelaPlataforma: typeof procurarConsumidoresPelaPlataforma
  hostsDoPreviewVivo: typeof hostsDoPreviewVivo
  completarContratoNoSpecJson: typeof completarContratoNoSpecJson
  semASecaoDoContrato: typeof semASecaoDoContrato
  arvoresSujasAntesDoPlano: typeof arvoresSujasAntesDoPlano
  /** Beco 4: a conferência da branch sem efeito colateral, antes do cartão do plano (opcional: contextos de teste antigos não a trazem). */
  conferirBranchAntesDoPlano?: typeof conferirBranchAntesDoPlano
  avisoDePublicacaoNoOk: typeof avisoDePublicacaoNoOk
  /** 28/11: o registro do ambiente de teste do PROJETO fora do ar (opcional: contextos de teste antigos não o trazem; sem ele o cartão do plano não muda). */
  ambienteDoProjetoFora?: () => AmbienteDoProjetoFora | null
  criarBranchDaAtividade: typeof criarBranchDaAtividade
}

/** Os campos de esquema que `aprovar_spec`, `definir_fases` e `aprovar_plano` repartem (definidos em `arquiteta.ts`, junto de `recusaDeLimite`). */
export type CamposDosGates = {
  contrato: import('zod').ZodTypeAny
  conferencia: import('zod').ZodOptional<import('zod').ZodString>
  fraseParaOJean: import('zod').ZodString
  renomearBranch: import('zod').ZodOptional<import('zod').ZodString>
}
