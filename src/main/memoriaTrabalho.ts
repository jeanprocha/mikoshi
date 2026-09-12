/**
 * G.12.3 (docs/G12-MEMORIA-DO-TRABALHO.md §12.3) — a memória do trabalho,
 * escrita SOZINHA, sem depender do juízo do modelo.
 *
 * Chamada de dois lugares (index.ts `aoAvisar`, ferramentas.ts
 * `entregar_a_arquiteta`): uma atividade da arquiteta terminou (concluída,
 * cancelada, conflito no merge), ou o Jean acabou de mandar um trabalho para
 * ela. Nos dois casos o main grava, sem esperar que a Mikoshi lembre de
 * chamar `lembrar`:
 * - uma linha no diário do dia, quando `linhaDiario` vem preenchida;
 * - `~/Mikoshi/memoria/projetos/<apelido>.md`, a partir do MESMO histórico
 *   que `historico_do_projeto` (12.2, historicoProjeto.ts) monta — para o
 *   `carregarBloco()` de `memoria.ts` trazer isso na PRÓXIMA sessão mesmo que
 *   esta compacte, reinicie ou vire o dia (o critério de aceite 3 do G.12).
 *
 * NUNCA lança. SSH fora do ar (ou qualquer outra falha) vira log
 * (`memoria-projeto-erro`) — nunca exceção, nunca nota na UI: isto é
 * bastidor, e um aviso da arquiteta ou uma entrega não podem travar por
 * causa de uma atualização de conveniência.
 *
 * As duas dependências (`FonteDeProjetos`/`EscritorDeMemoria`) são só o
 * pedaço de `ProjetosService`/`MemoriaService` que este módulo usa — duck
 * typing de propósito, para `scripts/testar-memoria-trabalho.mjs` injetar
 * dublês em vez de montar as classes inteiras (que arrastariam `fs`/SSH de
 * verdade para dentro do teste seco).
 */
import { apelidoValido, formatarArquivoDeMemoriaDoProjeto, interpretarHistoricoBruto } from './historicoProjeto'
import type { Projeto } from './projetos'

export type FonteDeProjetos = {
  obter(apelido: string): Projeto | null
  buscarHistoricoBruto(projeto: Projeto): Promise<string | null>
}

export type EscritorDeMemoria = {
  lembrar(fato: string, categoria: 'perfil' | 'diario'): { arquivo: string }
  escreverArquivoDeProjeto(apelido: string, conteudo: string): { arquivo: string }
}

export type LogDeAuditoria = { write: (evento: string, dados?: Record<string, unknown>) => void }

/**
 * Quantas concluídas entram no arquivo de memória — fixo em 10 (o número do
 * plano), diferente do `quantas` (padrão 5, teto 20) que `historico_do_projeto`
 * aceita por turno: aqui não há ninguém pedindo, então vale o teto que cabe
 * folgado no bloco de memória sem estourar `MAX_CARACTERES_PROJETOS`.
 */
const CONCLUIDAS_NO_ARQUIVO = 10

export async function atualizarMemoriaDeTrabalho(
  deps: { projetos: FonteDeProjetos; memoria: EscritorDeMemoria; log: LogDeAuditoria },
  apelido: string,
  linhaDiario?: string
): Promise<void> {
  if (linhaDiario) deps.memoria.lembrar(linhaDiario, 'diario')

  // O apelido vira nome de arquivo (`memoria/projetos/<apelido>.md`) e entra
  // no script remoto — fora do formato, nem uma coisa nem outra.
  if (!apelidoValido(apelido)) {
    deps.log.write('memoria-projeto-erro', { apelido, motivo: 'apelido inválido' })
    return
  }
  const projeto = deps.projetos.obter(apelido)
  // Atividades só existem em ~/atividades e ~/backlog na VPS (12.2) — projeto
  // local não tem o que regravar aqui, e não registrado idem.
  if (!projeto || projeto.host === 'local') return

  try {
    const bruto = await deps.projetos.buscarHistoricoBruto(projeto)
    if (bruto === null) {
      deps.log.write('memoria-projeto-erro', { apelido, motivo: 'ssh indisponível ou sem resposta' })
      return
    }
    const { viva, concluidas, registradas } = interpretarHistoricoBruto(bruto, apelido)
    const conteudo = formatarArquivoDeMemoriaDoProjeto({
      apelido,
      viva,
      concluidas: concluidas.slice(0, CONCLUIDAS_NO_ARQUIVO),
      // G.17 §I: achados mapeados esperando a vez também entram na memória de
      // trabalho — `formatarArquivoDeMemoriaDoProjeto` já tem teto próprio.
      registradas
    })
    const { arquivo } = deps.memoria.escreverArquivoDeProjeto(apelido, conteudo)
    // G.16 (docs/G16-VALIDACAO-DO-FLUXO-PELA-MIKOSHI.md §5, salto 13): a
    // memória do trabalho gravou sozinha — sem isto não havia como o
    // validador confirmar que `atualizarMemoriaDeTrabalho` realmente rodou
    // até o fim (só os erros eram logados, nunca o sucesso).
    deps.log.write('fluxo-memoria', { apelido, arquivo })
  } catch (err) {
    deps.log.write('memoria-projeto-erro', { apelido, erro: String(err) })
  }
}
