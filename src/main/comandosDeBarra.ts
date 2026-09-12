/**
 * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): comandos de barra no campo
 * de digitar — por hora só `/arquiteta`. PURA, sem I/O nem Electron, de
 * propósito (`npm run test:comandos-de-barra`, sem subir o app inteiro):
 * recebe o texto que o Jean digitou e o que `src/main/index.ts` já sabe
 * sobre projetos/foco/atividades vivas, e devolve O QUE É o comando — quem
 * decide o que FAZER com isso (consultar a Arquiteta de verdade, mostrar uma
 * nota no chat) é `index.ts`, não este módulo.
 *
 * `null` quando o texto não é comando nenhum (não começa com `/`) — o
 * chamador segue o caminho de sempre, mandando ao agente sem passar por aqui.
 */

/** O que `index.ts` já sabe na hora de interpretar o comando — nada disto é lido por este módulo, só recebido. */
export type CtxComandos = {
  /** Todos os apelidos de projeto registrados (locais e remotos). */
  apelidos: string[]
  /**
   * A categoria do assunto em foco agora (G.19, docs/G19-ASSUNTOS.md), quando
   * ela existir — pode não ser um apelido de projeto nenhum (categoria
   * qualquer), então quem infere confere contra `apelidos` antes de usar.
   */
  apelidoDoFoco: string | null
  /** Apelidos com atividade viva (spec/aguardando-ok/executando) agora — G.13 §6. */
  apelidosComAtividadeViva: string[]
  /** Apelidos de projetos remotos (host !== 'local') — só eles têm Arquiteta (docs/G8-MIKOSHI-SERVIDOR.md §0.6.1). */
  apelidosRemotos: string[]
}

export type ComandoInterpretado =
  | null
  | { tipo: 'desconhecido'; nome: string }
  | {
      tipo: 'arquiteta'
      /**
       * `null` quando não deu para saber de qual projeto — G.20 §7
       * (docs/G20-AJUSTES-DE-INTERFACE.md §7): não é mais motivo para negar a
       * consulta, é o MODO GERAL (a Arquiteta responde sobre a metodologia,
       * sem projeto na mão). Quem decide o host/chave/abertura desse modo é
       * `trabalho.consultarArquiteta(null, …)`, não este módulo.
       */
      apelido: string | null
      pergunta: string
      /**
       * A pergunta ficou vazia depois de tirar o comando (e o apelido, se
       * houver um) — nada para mandar à Arquiteta. Pode vir junto de
       * `apelido: null` (`/arquiteta` sozinho, sem projeto pra inferir E
       * sem pergunta nenhuma) — os dois são independentes.
       */
      perguntaVazia?: true
    }

/**
 * A ordem de inferência do §4: a categoria do assunto em foco (se ela for um
 * projeto registrado) → o projeto da única atividade viva → o único projeto
 * remoto registrado. Qualquer ambiguidade (dois candidatos, ou nenhum) devolve
 * `null` — a régua é "só quando não sobra dúvida", não "o mais provável".
 */
function inferirApelido(ctx: CtxComandos): string | null {
  if (ctx.apelidoDoFoco && ctx.apelidos.includes(ctx.apelidoDoFoco)) return ctx.apelidoDoFoco
  if (ctx.apelidosComAtividadeViva.length === 1) return ctx.apelidosComAtividadeViva[0]
  if (ctx.apelidosRemotos.length === 1) return ctx.apelidosRemotos[0]
  return null
}

export function interpretarComando(texto: string, ctx: CtxComandos): ComandoInterpretado {
  if (!texto.startsWith('/')) return null

  const corpo = texto.slice(1)
  const fimDoNome = corpo.search(/\s/)
  const nomeComando = (fimDoNome === -1 ? corpo : corpo.slice(0, fimDoNome)).trim()
  const resto = (fimDoNome === -1 ? '' : corpo.slice(fimDoNome + 1)).trim()

  // Case-insensitive (§4: "aceita /Arquiteta") — só no NOME do comando; o
  // apelido, abaixo, compara contra `ctx.apelidos` (sempre slugs minúsculos,
  // ver `ProjetosService.normalizar`) do mesmo jeito tolerante.
  if (nomeComando.toLowerCase() !== 'arquiteta') {
    return { tipo: 'desconhecido', nome: nomeComando }
  }

  // A primeira palavra do resto É o apelido só se ela bater com um projeto
  // registrado — senão ela é só o começo da pergunta, e a inferência decide
  // o projeto sozinha (§4: "senão o projeto é inferido").
  const fimDaPrimeiraPalavra = resto.search(/\s/)
  const primeiraPalavra = fimDaPrimeiraPalavra === -1 ? resto : resto.slice(0, fimDaPrimeiraPalavra)
  const restoDepoisDoApelido =
    fimDaPrimeiraPalavra === -1 ? '' : resto.slice(fimDaPrimeiraPalavra + 1).trim()

  const candidato = primeiraPalavra.toLowerCase()
  const apelidoDito = primeiraPalavra
    ? ctx.apelidos.find((a) => a.toLowerCase() === candidato)
    : undefined

  const apelido = apelidoDito ?? inferirApelido(ctx)
  const pergunta = apelidoDito ? restoDepoisDoApelido : resto

  if (!apelido) {
    // G.20 §7: sem como inferir, a consulta roda em modo geral — `apelido:
    // null` — em vez de pedir o projeto.
    return {
      tipo: 'arquiteta',
      apelido: null,
      pergunta,
      ...(pergunta ? {} : { perguntaVazia: true as const })
    }
  }
  if (!pergunta) {
    return { tipo: 'arquiteta', apelido, pergunta, perguntaVazia: true }
  }
  return { tipo: 'arquiteta', apelido, pergunta }
}
