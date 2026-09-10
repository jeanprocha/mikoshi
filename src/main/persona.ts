import { copyFileSync, existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type { AuditLog } from './logger'

/**
 * O JEITO DELA DE FALAR (etapa 9.1, docs/G9-CABINE.md §4 9.1).
 *
 * Mesmo padrão semente/vivo da metodologia (ver src/main/metodologia.ts):
 * semente em `ponte/persona.md` (versionada, reescrita a cada arranque do
 * app), arquivo vivo em `~/Mikoshi/persona.md` (o Jean edita ali e ela muda
 * no turno seguinte; a máquina nunca sobrescreve depois de criado).
 *
 * POR QUE UM ARQUIVO, E NÃO UM PARÁGRAFO NO system prompt: o system prompt
 * de agent.ts dizia só "tom natural e direto", uma linha, contra as centenas
 * de linhas do contrato da arquiteta (metodologia.md). O jeito dela de falar
 * merece o mesmo tratamento que o jeito dela de trabalhar: prosa versionada
 * e editável, não código escapado numa string dentro do .ts.
 *
 * Ao contrário da metodologia, esta semente não vai para a VPS: a persona
 * hoje só regula a Mikoshi local (agent.ts, que roda no PC do Jean), então
 * `vivoDir` é sempre `~/Mikoshi`. Os dois diretórios continuam parâmetros
 * explícitos (e não `app.getPath('home')` chamado aqui dentro) pelo mesmo
 * motivo de metodologia.ts: um teste seco precisa apontar para um HOME falso
 * sem precisar subir o Electron.
 */

export const ARQUIVO_PERSONA = 'persona.md'

/**
 * Lê o arquivo vivo, semeando a partir de `ponte/persona.md` quando ele
 * ainda não existe. Se o vivo existir mas estiver vazio (apagado por engano,
 * por exemplo), cai na semente sem reescrever o vivo: o Jean pode ter
 * esvaziado de propósito para "resetar" e o próximo texto que ele escrever
 * ali é que deve valer, não uma cópia forçada por cima.
 *
 * Loga `persona-semente` nas duas situações em que quem responde é a
 * semente, não o vivo (item 4 da etapa 9.1): dá para notar, pelo log, que a
 * Mikoshi está falando com o jeito padrão porque o Jean ainda não escreveu
 * o dele.
 */
export function carregarPersona(vivoDir: string, sementeDir: string, log?: AuditLog): string {
  const vivo = join(vivoDir, ARQUIVO_PERSONA)
  const semente = join(sementeDir, ARQUIVO_PERSONA)
  try {
    if (!existsSync(vivo) && existsSync(semente)) {
      copyFileSync(semente, vivo)
      log?.write('persona-semente', { motivo: 'primeira vez, semeado em ' + vivo })
    }
    const texto = readFileSync(vivo, 'utf8')
    if (texto.trim()) return texto
    log?.write('persona-semente', { motivo: 'arquivo vivo vazio' })
    return readFileSync(semente, 'utf8')
  } catch {
    // Vivo ausente e a cópia falhou (pasta ainda não existe, por exemplo):
    // degradar para a semente é melhor que a Mikoshi ficar sem jeito nenhum
    // de falar.
    log?.write('persona-semente', { motivo: 'arquivo vivo ausente ou ilegível' })
    try {
      return readFileSync(semente, 'utf8')
    } catch {
      return ''
    }
  }
}

/**
 * Extrai o conteúdo entre "## <título>" e o próximo "##" (ou o fim).
 *
 * Mesma regra de `extrairSecao` em metodologia.ts: uma implementação só, não
 * duas verdades sobre "onde uma seção termina" vivendo em arquivos
 * diferentes. Não foi importada de lá porque metodologia.ts é compilada para
 * o bundle da ponte (`npm run build:ponte:metodologia`) e não deveria ganhar
 * uma dependência nova só por causa de uma função pura de dez linhas.
 */
export function secaoDaPersona(persona: string, titulo: string): string {
  const re = new RegExp(`##\\s*${titulo}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i')
  return persona.match(re)?.[1]?.trim() ?? ''
}

/**
 * Lista os títulos de seção "## <título>" pela ordem em que aparecem no
 * texto. Mesma marcação de seção que `secaoDaPersona` usa para achar onde
 * uma seção TERMINA — aqui é só para enumerar QUAIS seções existem, sem
 * saber os nomes de antemão. `###` (subseção) não conta: a persona não tem
 * hoje, e se vier a ter, uma subseção não é uma seção nova para o
 * migrador tratar sozinha.
 *
 * Criada em 2026-09-10 para `scripts/persona.mjs` (o migrador da persona:
 * acrescenta ao arquivo vivo do Jean só as seções que a semente tem e ele
 * não tem ainda) — sem isto, o migrador teria que reimplementar a marcação
 * de seção por conta própria, a duplicação que este arquivo já evita para
 * `secaoDaPersona` (ver o comentário dela).
 */
export function titulosDeSecoes(texto: string): string[] {
  const titulos: string[] = []
  const re = /^##(?!#)\s+(.+?)\s*$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(texto))) {
    titulos.push(m[1].trim())
  }
  return titulos
}

/**
 * As frases curtas da seção "## Reconhecimento imediato" (etapa 9.8 item 1,
 * ver reconhecimentoImediato em index.ts), uma por linha de lista `- `.
 */
export function frasesDeReconhecimento(persona: string): string[] {
  const secao = secaoDaPersona(persona, 'Reconhecimento imediato')
  return secao
    .split('\n')
    .map((linha) => linha.trim())
    .filter((linha) => linha.startsWith('-'))
    .map((linha) =>
      linha
        .replace(/^-\s*/, '')
        .replace(/^["“]|["”]$/g, '')
        .trim()
    )
    .filter(Boolean)
}

/**
 * Sorteia uma frase de reconhecimento sem repetir a última falada (regra do
 * plano: "nunca a mesma duas vezes seguidas"). Lista de um item só não trava
 * esperando um sorteio impossível de acertar.
 */
export function sortearFrase(frases: string[], ultima: string | null): string {
  if (frases.length === 0) return ''
  if (frases.length === 1) return frases[0]
  let escolhida = frases[Math.floor(Math.random() * frases.length)]
  while (escolhida === ultima) {
    escolhida = frases[Math.floor(Math.random() * frases.length)]
  }
  return escolhida
}
