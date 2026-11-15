/**
 * Os ambientes de teste que ficaram FORA da base depois de um merge: a volta (`git fetch` + `git checkout -B <base>`) falhou e o git
 * do servidor ficou na branch antiga, com os arquivos publicados por cima.
 *
 * 12/11 (7.7a → 7.7b da REIN): a volta do teste05 falhou, a 7.7a concluiu dizendo que publicou, e a 7.7b partiu do princípio de que
 * a rota nova estava no ar — a QA reprovou com 503 e a Arquiteta só achou o motivo investigando. A lista mora na raiz das atividades
 * (por projeto e ambiente), sobrevive à atividade que a gravou e some quando uma volta posterior dá certo.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

/** `tipo: 'publicacao'` (15/11, etapa 3b): a publicação da homologação depois do merge falhou — o ambiente tem o build de ANTES do merge. Ausente: a volta do git à base. */
export type AmbienteForaDaBase = { ambiente: string; base: string; em: string; atividade: string; saida: string; tipo?: 'publicacao' }

/** O arquivo da lista, oculto na raiz das atividades (os laços `for d in *` de lá não o veem). */
export function arquivoDosAmbientesForaDaBase(home: string): string {
  return join(home, 'atividades', '.ambientes-fora-da-base.json')
}

function ler(home: string): Record<string, AmbienteForaDaBase[]> {
  try {
    const arq = arquivoDosAmbientesForaDaBase(home)
    if (!existsSync(arq)) return {}
    const v = JSON.parse(readFileSync(arq, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

function gravar(home: string, tudo: Record<string, AmbienteForaDaBase[]>): void {
  try {
    const arq = arquivoDosAmbientesForaDaBase(home)
    mkdirSync(dirname(arq), { recursive: true })
    const tmp = `${arq}.${process.pid}.tmp`
    writeFileSync(tmp, `${JSON.stringify(tudo, null, 2)}\n`, 'utf8')
    renameSync(tmp, arq)
  } catch {
    // só memória da plataforma: sem ela, o aviso some, como antes
  }
}

/** Os ambientes do projeto que estão fora da base agora. */
export function ambientesForaDaBase(home: string, apelido: string): AmbienteForaDaBase[] {
  return ler(home)[apelido] ?? []
}

/** Marca o ambiente como fora da base (substitui o registro anterior do mesmo ambiente). */
export function marcarAmbienteForaDaBase(home: string, apelido: string, registro: AmbienteForaDaBase): void {
  const tudo = ler(home)
  tudo[apelido] = [...(tudo[apelido] ?? []).filter((r) => r.ambiente !== registro.ambiente), registro]
  gravar(home, tudo)
}

/** A volta deu certo (ou alguém acertou o ambiente): tira da lista. */
export function limparAmbienteForaDaBase(home: string, apelido: string, ambiente: string): void {
  const tudo = ler(home)
  const antes = tudo[apelido] ?? []
  const depois = antes.filter((r) => r.ambiente !== ambiente)
  if (depois.length === antes.length) return
  tudo[apelido] = depois
  gravar(home, tudo)
}

/** O aviso para o plano e para o cartão: vazio quando nenhum ambiente do projeto está fora da base. */
export function avisoDosAmbientesForaDaBase(registros: readonly AmbienteForaDaBase[]): string {
  if (!registros.length) return ''
  return registros
    .map((r) =>
      r.tipo === 'publicacao'
        ? `⚠ **${r.ambiente} fora da \`${r.base}\`** desde ${r.em.slice(0, 16).replace('T', ' ')}Z (atividade ${r.atividade}): o merge entrou na base, mas a publicação depois dele não foi concluída, e o ambiente ficou com o build de antes (ou parcial, se a volta pelo backup falhou). O defeito vira atividade nova — o merge já foi feito. Confira com \`consultar_ambiente\` o que está no ar antes de provar contra ele: ${r.saida.slice(0, 300)}`
        : `⚠ **${r.ambiente} fora da \`${r.base}\`** desde ${r.em.slice(0, 16).replace('T', ' ')}Z (atividade ${r.atividade}): a volta à base falhou e o git do servidor não está no merge. O que está no ar pode não ser o que a base tem — confira com \`consultar_ambiente\` (\`git status\`, \`git log -1\`) antes de contar com ele, e acerte com \`git checkout -f -B ${r.base} origin/${r.base}\` num plano de publicação.`
    )
    .join('\n')
}
