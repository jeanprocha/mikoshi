// G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — os comandos de barra do
// campo (`/arquiteta`). Módulo PURO: nenhum React, nenhum DOM, nenhum
// transporte — só a lógica de "o que sugerir" e "o que vira o rascunho
// depois de completar", testada em `scripts/testar-comandos.mjs` sem
// precisar montar a árvore inteira (mesmo molde de `acoesDaFala.ts`).

export type Comando = {
  nome: string
  descricao: string
  usoExemplo: string
}

/** Por hora só um — a lista cresce aqui, sem tocar em mais nada. */
export const COMANDOS: Comando[] = [
  {
    nome: 'arquiteta',
    descricao: 'consulta a Arquiteta do projeto — visão técnica, VPS, projetos',
    usoExemplo: '/arquiteta dkt como funciona o cache de sessão?'
  }
]

export type SugestaoComando =
  | { nivel: 'comando'; itens: Comando[] }
  | { nivel: 'apelido'; itens: string[] }

/**
 * O que mostrar no popover para o rascunho atual — `null` fecha o menu (ou
 * nunca abre). Dois níveis, cada um só enquanto o CURSOR (aproximado pela
 * ausência de um espaço à direita do token que está sendo editado — não há
 * posição de cursor de verdade aqui, só o rascunho) ainda está em cima
 * dele:
 *
 *  - nível `comando`: o rascunho é `/` seguido de um token só (sem espaço
 *    depois) — filtra `COMANDOS` por `nome` começando com esse token.
 *  - nível `apelido`: o rascunho é `/<comando> ` seguido de um segundo
 *    token só (sem espaço depois dele) — filtra `apelidos` do mesmo jeito.
 *    Assim que um TERCEIRO token aparece (espaço depois do apelido, ou mais
 *    texto), o cursor já passou o apelido escolhido — `null`, regra do
 *    Jean: "limitado ao começo da mensagem".
 *
 * Uma lista de sugestões vazia (nenhum comando bate o prefixo, nenhum
 * apelido bate) também vira `null` — não há popover para mostrar em
 * branco.
 */
export function sugestoes(rascunho: string, apelidos: string[]): SugestaoComando | null {
  if (!rascunho.startsWith('/')) return null
  const semBarra = rascunho.slice(1)

  // Nível 1: só o nome do comando sendo digitado — nenhum espaço ainda.
  const soComando = /^(\S*)$/.exec(semBarra)
  if (soComando) {
    const parcial = soComando[1].toLowerCase()
    const itens = COMANDOS.filter((c) => c.nome.startsWith(parcial))
    return itens.length > 0 ? { nivel: 'comando', itens } : null
  }

  // Nível 2: `<comando> <apelido-parcial>` — exatamente dois tokens, o
  // segundo ainda sem espaço depois (senão o regex não bate a string
  // inteira e cai no `null` do fim).
  const comandoMaisApelido = /^(\S+)\s+(\S*)$/.exec(semBarra)
  if (comandoMaisApelido) {
    const [, nomeComando, parcialApelido] = comandoMaisApelido
    const comando = COMANDOS.find((c) => c.nome === nomeComando.toLowerCase())
    if (!comando) return null
    const parcial = parcialApelido.toLowerCase()
    const itens = apelidos.filter((a) => a.toLowerCase().startsWith(parcial))
    return itens.length > 0 ? { nivel: 'apelido', itens } : null
  }

  // Três tokens ou mais (ou espaço sobrando depois do segundo) — o cursor
  // já passou o começo da mensagem que o menu cobre.
  return null
}

/**
 * O rascunho novo depois de escolher um item do menu (Enter/Tab/clique) —
 * nunca envia, só completa. `item` é um `Comando` (nível `comando`) ou uma
 * string de apelido (nível `apelido`); o nome do comando já digitado (o
 * primeiro token do rascunho) é reaproveitado para montar `/<comando>
 * <apelido> `.
 */
export function completar(rascunho: string, item: Comando | string): string {
  if (typeof item === 'string') {
    const semBarra = rascunho.slice(1)
    const nomeComando = semBarra.split(/\s+/)[0] ?? ''
    return `/${nomeComando} ${item} `
  }
  return `/${item.nome} `
}
