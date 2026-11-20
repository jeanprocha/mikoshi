/**
 * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): comandos de barra no campo
 * de digitar — `/arquiteta`, e desde G.21 (docs/G21-EXEC-SPEC-E-PLAN.md §1.1)
 * `/exec-spec`/`/exec-plan`. PURA, sem I/O nem Electron, de propósito
 * (`npm run test:comandos-de-barra`, sem subir o app inteiro):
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
  /** Apelidos com atividade viva (spec/plano/aguardando-ok/executando/qa/revisao/aguardando-merge) agora — G.13 §6 e G.29. */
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
  | {
      tipo: 'exec'
      /** Qual dos dois — a Arquiteta chama `definir_fases` só no `exec-plan` (G.21 §1.3). */
      comando: 'exec-spec' | 'exec-plan'
      /**
       * G.21 §1.1: AO CONTRÁRIO de `/arquiteta`, aqui o projeto é
       * OBRIGATÓRIO — a Arquiteta mora na VPS, e sem projeto não há para
       * onde entregar o documento. `null` só quando não deu para inferir
       * (ver `motivoSemProjeto`, logo abaixo) — quem decide a `nota` "diga o
       * projeto" é `index.ts`, este módulo só sinaliza.
       */
      apelido: string | null
      /**
       * O texto da mensagem depois da PRIMEIRA LINHA — o markdown que o
       * Jean colou embaixo do comando (G.21 §1.1). Pode vir vazio: quando o
       * documento chegou por ANEXO em vez de colado, é `index.ts` quem
       * decide (o anexo vence quando os dois vierem — G.21 §1.1).
       */
      documentoInline: string
      /**
       * Só existe quando `apelido` é `null` — a mensagem pronta para a
       * `nota` que `index.ts` mostra ("diga o projeto: /exec-spec dkt …").
       * Volta a existir aqui porque, ao contrário do modo geral do
       * `/arquiteta` (G.20 §7), estes dois comandos não têm modo sem
       * projeto — sem apelido não há como entregar nada.
       */
      motivoSemProjeto?: string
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

/**
 * G.21 §1.1: `/exec-spec [projeto]`/`/exec-plan [projeto]` — a PRIMEIRA
 * LINHA da mensagem é só o comando (e o apelido, se o Jean o disse); tudo a
 * partir da SEGUNDA linha é `documentoInline`. Por isso este comando NÃO
 * reusa o `resto` de `interpretarComando` (que trata QUALQUER espaço,
 * inclusive quebra de linha, como separador de apelido/pergunta — certo
 * para `/arquiteta`, errado aqui): a quebra de linha é a fronteira entre
 * "apelido" e "documento colado", não só mais um espaço.
 */
/**
 * 20/11 (SPEC de passagem): o que `interpretarComandoExec` faz com a PRIMEIRA LINHA, separado para a ponte usar o MESMO corte. O pedido
 * da web não passa por `interpretarComando` (esse é o caminho do app desktop): ele chega à ponte como texto comum, com `/exec-spec REIN`
 * na primeira linha e o documento colado depois (o `cmd` do pedido é só `iniciar` e não há `modo`). A web não interpreta a barra e não
 * pode ser mudada daqui, então quem lê o comando na ponte precisa cortar a mensagem exatamente como o app corta.
 *
 * `null` quando a primeira linha NÃO começa por `/<comando>` (com `/exec-spec` colado a outra palavra, como `/exec-specs`, não vale).
 * Aceita linhas em branco antes do comando (colar costuma trazê-las) e CRLF.
 */
export function separarComandoExec(
  texto: string,
  comandos: ReadonlyArray<'exec-spec' | 'exec-plan'> = ['exec-spec', 'exec-plan']
): { comando: 'exec-spec' | 'exec-plan'; primeiraPalavraDepois: string; documento: string } | null {
  const limpo = String(texto ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*\n/, '')
    .trimStart()
  const m = /^\/(exec-spec|exec-plan)(?=\s|$)/i.exec(limpo)
  if (!m) return null
  const comando = m[1]!.toLowerCase() as 'exec-spec' | 'exec-plan'
  if (!comandos.includes(comando)) return null
  const quebra = limpo.indexOf('\n')
  const primeiraLinha = quebra === -1 ? limpo : limpo.slice(0, quebra)
  const documento = (quebra === -1 ? '' : limpo.slice(quebra + 1)).trim()
  const resto = primeiraLinha.slice(m[0].length).trim()
  return { comando, primeiraPalavraDepois: resto.split(/\s/)[0] ?? '', documento }
}

function interpretarComandoExec(
  texto: string,
  nomeComando: string,
  comando: 'exec-spec' | 'exec-plan',
  ctx: CtxComandos
): ComandoInterpretado {
  const quebra = texto.indexOf('\n')
  const primeiraLinha = quebra === -1 ? texto : texto.slice(0, quebra)
  const documentoInline = (quebra === -1 ? '' : texto.slice(quebra + 1)).trim()
  // Tudo na primeira linha depois de "/nome-do-comando" — `nomeComando` tem
  // o mesmo tamanho (e case) de como o Jean digitou (`corpo.search`, acima),
  // então `1 + nomeComando.length` pula exatamente "/exec-spec"/"/exec-plan".
  const restoPrimeiraLinha = primeiraLinha.slice(1 + nomeComando.length).trim()
  const primeiraPalavra = restoPrimeiraLinha.split(/\s/)[0] ?? ''
  const apelidoDito = primeiraPalavra
    ? ctx.apelidos.find((a) => a.toLowerCase() === primeiraPalavra.toLowerCase())
    : undefined

  const apelido = apelidoDito ?? inferirApelido(ctx)
  if (!apelido) {
    return {
      tipo: 'exec',
      comando,
      apelido: null,
      documentoInline,
      motivoSemProjeto: `não deu para saber de qual projeto — diga o apelido logo depois de /${comando}`
    }
  }
  return { tipo: 'exec', comando, apelido, documentoInline }
}

export function interpretarComando(texto: string, ctx: CtxComandos): ComandoInterpretado {
  if (!texto.startsWith('/')) return null

  const corpo = texto.slice(1)
  const fimDoNome = corpo.search(/\s/)
  const nomeComando = (fimDoNome === -1 ? corpo : corpo.slice(0, fimDoNome)).trim()
  const resto = (fimDoNome === -1 ? '' : corpo.slice(fimDoNome + 1)).trim()

  const nomeMinusculo = nomeComando.toLowerCase()

  // G.21 §1.1: os dois comandos novos, antes da checagem de `/arquiteta` —
  // case-insensitive pelo mesmo motivo de sempre (§4: "aceita /Arquiteta").
  if (nomeMinusculo === 'exec-spec' || nomeMinusculo === 'exec-plan') {
    return interpretarComandoExec(texto, nomeComando, nomeMinusculo, ctx)
  }

  // Case-insensitive (§4: "aceita /Arquiteta") — só no NOME do comando; o
  // apelido, abaixo, compara contra `ctx.apelidos` (sempre slugs minúsculos,
  // ver `ProjetosService.normalizar`) do mesmo jeito tolerante.
  if (nomeMinusculo !== 'arquiteta') {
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
