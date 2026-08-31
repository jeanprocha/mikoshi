import { copyFileSync, existsSync, readFileSync } from 'fs'
import { join } from 'path'

/**
 * Os DOIS DOCUMENTOS VIVOS do modo trabalho (etapa 8.6,
 * docs/G8-MIKOSHI-SERVIDOR.md §0.6 e §6.1).
 *
 * ONDE ELES MORAM, e por quê: em `/home/jean/` **na VPS**, ao lado de
 * `atividades/` e `backlog/`. A decisão do Jean (§0.6) é que tudo de que o modo
 * trabalho precisa mora na VPS, porque o destino é ele trabalhar do celular ou
 * do PC de outra pessoa — e um contrato que só existe no Windows é uma porta a
 * menos. Não vão para `~/mikoshi-ponte/`: aquela pasta é destino de `scp` e é
 * reescrita a cada arranque do app, e arquivo que o Jean edita não pode morar
 * onde a máquina sobrescreve.
 *
 * QUEM LÊ: a própria VPS, nos dois lugares onde um contrato vira system prompt
 * — `ponte-arquiteta.mjs` (a arquiteta) e `ponte-trabalho.mjs` (o executor).
 * Este arquivo é compilado para `ponte/metodologia.bundle.mjs` por
 * `npm run build:ponte`, do mesmo jeito que o `envelope.ts` e o `arquiteta.ts`:
 * uma implementação só, na linguagem do repositório, rodando dos dois lados.
 *
 * A SEMENTE deixou de ser um template literal aqui dentro e virou
 * `ponte/metodologia.md` (+ `ponte/claude-especialista.md`), copiados para
 * `~/mikoshi-ponte/` junto com a ponte. Motivo: a semente divergir do arquivo
 * vivo já causou bug (§0.3.3 — ela não apontava a `.IA` e o executor avulso
 * nascia cego), e enquanto era código escapado dentro de uma crase a
 * divergência era invisível. Sendo um `.md`, é um `diff` de uma linha.
 */

/** Nome dos dois arquivos, igual na semente e no lugar vivo — o que muda é a pasta. */
export const ARQUIVO_METODOLOGIA = 'metodologia.md'
export const ARQUIVO_ESPECIALISTA = 'claude-especialista.md'

/** Extrai o conteúdo entre "## <título>" e o próximo "##" (ou o fim). */
function extrairSecao(md: string, titulo: string): string {
  const re = new RegExp(`##\\s*${titulo}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i')
  return md.match(re)?.[1]?.trim() ?? ''
}

/**
 * Lê o arquivo vivo, criando-o a partir da semente quando ainda não existe.
 *
 * É aqui que "instalação nova não nasce sem contrato" se resolve: o primeiro
 * pedido que chega numa VPS limpa encontra o arquivo faltando e o cria antes de
 * ler. Nenhum passo de instalação para alguém esquecer.
 */
function lerVivoOuSemear(vivoDir: string, sementeDir: string, nome: string): string {
  const vivo = join(vivoDir, nome)
  const semente = join(sementeDir, nome)
  try {
    if (!existsSync(vivo) && existsSync(semente)) copyFileSync(semente, vivo)
    return readFileSync(vivo, 'utf8')
  } catch {
    // Degradar para a semente é melhor que subir sem contrato: sem ela o
    // executor volta a ser cego (§0.3.3) e a arquiteta perde o ciclo inteiro.
    try {
      return readFileSync(semente, 'utf8')
    } catch {
      return ''
    }
  }
}

export type Metodologia = {
  /** System prompt da sessão da ARQUITETA (ponte-arquiteta.mjs). */
  arquiteta: string
  /** System prompt da sessão que roda dentro do projeto (ponte-trabalho.mjs). */
  executor: string
  /**
   * System prompt da sessão de REVIEW (etapa 8.7a) — a mesma ponte do
   * executor, com sessão nova e envelope somente leitura.
   *
   * Contrato próprio, e não um parágrafo dentro do contrato do executor,
   * porque o que se pede aos dois é oposto: o executor faz o que foi pedido e
   * não expande escopo; o revisor não faz nada e existe justamente para
   * apontar o que ninguém pediu. Misturar os dois num texto só é pedir que o
   * modelo escolha metade — e a metade que ele escolheria é a de agir.
   */
  revisor: string
}

/**
 * Os dois contratos prontos para virar system prompt — cada um já com o
 * `claude-especialista.md` anexado.
 *
 * O especialista vai para os DOIS de propósito (§6.1): quem escreve a
 * instrução da fase é a arquiteta ("o quê fazer e como entregar"), então ela
 * precisa saber que capacidade existe para mandar usar; quem invoca é o
 * executor, que precisa saber como. Ligar só num dos lados deixaria o outro
 * adivinhando — e é a arquiteta que decide modelo por fase.
 *
 * Compor aqui, e não em cada ponte, é o que impede as duas de anexarem coisas
 * diferentes com o tempo.
 *
 * `vivoDir` é `/home/jean` na VPS; `sementeDir` é `~/mikoshi-ponte` (ou a pasta
 * `ponte/` do repositório, quando quem chama é o lado Windows).
 */
export function carregarContratos(vivoDir: string, sementeDir: string): Metodologia {
  const md = lerVivoOuSemear(vivoDir, sementeDir, ARQUIVO_METODOLOGIA)
  const especialista = lerVivoOuSemear(vivoDir, sementeDir, ARQUIVO_ESPECIALISTA).trim()
  const anexo = especialista
    ? `\n\n---\n\n# O que o Claude Code sabe fazer\n\nO bloco abaixo é FATO verificável na documentação oficial da Anthropic, não opinião — cada afirmação carrega a URL da fonte. Use-o para escolher o mecanismo certo; se ele não menciona uma capacidade, trate como não confirmada.\n\n${especialista}`
    : ''
  return {
    arquiteta: extrairSecao(md, 'Contrato da arquiteta') + anexo,
    executor: extrairSecao(md, 'Contrato do executor') + anexo,
    revisor: extrairSecao(md, 'Contrato do revisor') + anexo
  }
}
