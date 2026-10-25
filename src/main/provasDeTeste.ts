/**
 * A saída dos testes guardada pela plataforma — o lado da ARQUITETA (decisão do Jean, 2026-10-25, docs/REAVALIACAO-CAPACIDADES.md
 * item 6). Quem GRAVA é a ponte (`ponte/provas-e-conteineres.mjs`, a partir do `tool_result` do Bash do executor/revisor); aqui
 * ficam o que a Arquiteta precisa para pedir isso à ponte e para apontar os arquivos no brief do review.
 *
 * O contrato de nome (único lugar que o descreve; o teste scripts/testar-provas-e-conteineres.mjs confere os dois lados juntos):
 *   `<pasta da atividade>/provas/teste-<papel>-<rotulo>-<AAAAMMDD-HHMMSS>[-n].log`
 * `papel` = executor | revisor; `rotulo` = `fase3`, `final`…; a hora é local e ordena como texto.
 *
 * O caso que motivou: um review final rodou a suíte da Api 3 vezes porque a saída da rodada anterior se perdia com o contêiner
 * que a gerou (e vinha cortada na conversa). Com o arquivo, o revisor LÊ a última rodada em vez de repetir 4 a 5 minutos de suíte.
 *
 * Puro de Electron e do SDK (entra no bundle da ponte).
 */
import { existsSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { imagensDockerDoTexto } from './dockerImagens'

export const PASTA_DE_PROVAS = 'provas'

const NOME_DE_PROVA = /^teste-(executor|revisor)-(.+?)-\d{8}-\d{6}(?:-\d+)?\.log$/

/** O que `rodarExecutor` manda à ponte no pedido (`provas`): onde gravar, quem é, e o que reconhecer como teste e como contêiner. */
export type ProvasDaSessao = {
  pasta: string
  papel: 'executor' | 'revisor'
  rotulo: string
  /** Comandos de teste e de verificação declarados no ambiente: a saída de cada um desses é gravada. */
  comandos: string[]
  /** As imagens docker desses comandos: os contêineres delas, criados durante a sessão, são removidos no fim. */
  imagens: string[]
}

export function provasDaSessao(args: { pastaDaAtividade: string; papel: 'executor' | 'revisor'; rotulo: string; comandos: readonly string[] }): ProvasDaSessao {
  const comandos = [...new Set(args.comandos.map((c) => c.trim()).filter(Boolean))]
  return {
    pasta: join(args.pastaDaAtividade, PASTA_DE_PROVAS),
    papel: args.papel,
    rotulo: args.rotulo,
    comandos,
    imagens: [...new Set(comandos.flatMap(imagensDockerDoTexto))]
  }
}

/** `fase3`, para o nome do arquivo. */
export function rotuloDaFase(numero: number): string {
  return `fase${numero}`
}

export type ProvaGuardada = { caminho: string; nome: string; modificadoEm: number }

/**
 * Os logs de teste da atividade, do mais recente para o mais antigo. `rotulo` filtra por fase (`fase3`); sem ele vêm todos.
 * Pasta inexistente ou ilegível é lista vazia — a falta de prova nunca impede o review.
 */
export function provasDeTeste(pastaDaAtividade: string, rotulo?: string, maximo = 3): ProvaGuardada[] {
  const dir = join(pastaDaAtividade, PASTA_DE_PROVAS)
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .map((nome) => ({ nome, m: NOME_DE_PROVA.exec(nome) }))
      .filter((x): x is { nome: string; m: RegExpExecArray } => x.m !== null && (!rotulo || x.m[2] === rotulo))
      .map(({ nome }) => ({ caminho: join(dir, nome), nome, modificadoEm: statSync(join(dir, nome)).mtimeMs }))
      .sort((a, b) => b.modificadoEm - a.modificadoEm || b.nome.localeCompare(a.nome))
      .slice(0, maximo)
  } catch {
    return []
  }
}

/**
 * O parágrafo do brief do revisor: onde está a saída da última rodada. Vazio quando não há nenhuma gravada (o brief fica
 * como era). Não diz "o teste passou": diz onde LER, e que a hora está no nome para ele comparar com o que mudou depois.
 */
export function paragrafoDasProvasDeTeste(pastaDaAtividade: string, rotulo?: string): string {
  const provas = provasDeTeste(pastaDaAtividade, rotulo)
  if (!provas.length) return ''
  const lista = provas.map((p) => `\`${p.caminho}\``).join(' · ')
  return `**Saída de teste já guardada** (a plataforma grava a saída inteira de cada rodada de teste ou verificação desta atividade; a mais recente primeiro; a hora está no nome): ${lista}. A saída da última rodada está nesse arquivo: leia antes de rodar de novo, e só rode de novo o que o código mudou depois dela — rodar a suíte inteira outra vez porque a saída se perdeu custou 4 a 5 minutos por rodada.`
}
