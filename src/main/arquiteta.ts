import { tool } from '@anthropic-ai/claude-agent-sdk'
import { execFile, spawn } from 'child_process'
import { createInterface } from 'readline'
import { join } from 'path'
import { z } from 'zod'
import { AtividadeService, type ProjetoDaArquiteta } from './atividades'
import { criarServidorEstrito } from './ferramentaEstrita'
import { classificar } from './risco'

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

/** Modelo padrão de uma fase — o mesmo ponto de partida de sempre. */
const MODELO_PADRAO = 'claude-sonnet-5'
/** Comando de evidência é leitura: se demora mais que isso, não é leitura. */
const OBSERVAR_TIMEOUT_MS = 60_000

const MODELOS = ['claude-haiku-4-5', 'claude-sonnet-5', 'claude-opus-5', 'claude-fable-5'] as const

export type Pergunta = {
  /** `gate-plano` é o ok do Jean sobre o `PLAN.md`; `pergunta` é qualquer outra dúvida. */
  tipo: 'gate-plano' | 'pergunta'
  texto: string
}

export type Resposta = {
  texto: string
  /** Só no `gate-plano`: o Jean aprovou ou não. */
  aprovado?: boolean
}

/** Um evento para o JSONL da sessão — o mesmo fluxo que a Mikoshi já segue por `tail -F`. */
export type EmitirEvento = (evt: Record<string, unknown>) => void

export type OpcoesArquiteta = {
  /** `/home/jean` — onde moram `atividades/`, `backlog/` e `mikoshi-ponte/`. */
  home: string
  /** `~/mikoshi-ponte` — onde estão a ponte do executor e o envelope compilado. */
  base: string
  projeto: ProjetoDaArquiteta
  /**
   * O contrato do executor — a metade do `/home/jean/metodologia.md` mais o
   * `claude-especialista.md`, lidos pela `ponte-arquiteta.mjs` aqui na VPS
   * (8.6). Não vem mais no hand-off: o Windows não guarda cópia.
   */
  contratoExecutor: string
  /**
   * Emite no JSONL. É por aqui que o espelho da Mikoshi enxerga o que o
   * EXECUTOR está fazendo: os eventos da sessão-filha são repassados tal e
   * qual, então a dock não sabe (nem precisa saber) que houve uma camada nova.
   */
  emitir: EmitirEvento
  /** O canal de pergunta (§C): emite o pedido e espera o arquivo de resposta. */
  perguntar: (p: Pergunta) => Promise<Resposta>
}

function texto(t: string): { content: Array<{ type: 'text'; text: string }> } {
  return { content: [{ type: 'text' as const, text: t }] }
}

function erro(t: string): {
  content: Array<{ type: 'text'; text: string }>
  isError: true
} {
  return { content: [{ type: 'text' as const, text: t }], isError: true }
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
function rodarExecutor(
  opts: OpcoesArquiteta,
  pedido: string,
  systemPrompt: string,
  modelo: string,
  sessaoAnterior: string | null
): Promise<{ resultado: string; custoUsd: number; sessionId: string | null }> {
  return new Promise((resolvePromise, rejectPromise) => {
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
        opts.home
      ],
      {
        cwd: opts.projeto.pasta,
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
    const finalizar = (fn: () => void): void => {
      if (finalizado) return
      finalizado = true
      fn()
    }

    proc.stdin?.on('error', () => {})
    proc.stdin?.end(
      `${JSON.stringify({
        cmd: 'iniciar',
        pedidoBase64: Buffer.from(pedido, 'utf8').toString('base64'),
        systemPromptBase64: Buffer.from(systemPrompt, 'utf8').toString('base64')
      })}\n`
    )

    createInterface({ input: proc.stdout }).on('line', (linha) => {
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(linha)
      } catch {
        return
      }
      if (msg.event === 'sessao') {
        // NÃO repassado: quem lê o JSONL guarda o `sessionId` como sendo o da
        // sessão daquele canal, e este aqui é o do EXECUTOR — deixá-lo passar
        // faria a Mikoshi achar que a sessão da arquiteta trocou de id. Ele é
        // guardado no `atividade.json`, que é onde o `--resume` da fase
        // seguinte vai buscá-lo.
        if (typeof msg.sessionId === 'string') sessionId = msg.sessionId
        return
      }
      if (msg.event === 'turno-fim') {
        const sid = typeof msg.sessionId === 'string' ? msg.sessionId : sessionId
        // Renomeado ao atravessar: `turno-fim` é o evento que faz quem lê o
        // JSONL dar a sessão por encerrada. O turno que acabou foi o do
        // EXECUTOR — a arquiteta continua viva e vai colher evidência agora.
        // Deixá-lo passar com o nome original encerraria o `tail` no meio da
        // atividade, que é exatamente o que esta etapa existe para impedir.
        opts.emitir({ ...msg, event: 'fase-fim' })
        finalizar(() =>
          resolvePromise({
            resultado: String(msg.resultado ?? '(sem resumo)'),
            custoUsd: Number(msg.custoUsd ?? 0),
            sessionId: sid
          })
        )
        return
      }
      opts.emitir(msg)
    })

    proc.on('error', (err) => finalizar(() => rejectPromise(err)))
    proc.on('exit', (code) =>
      finalizar(() =>
        rejectPromise(new Error(`a sessão do executor encerrou sem resultado (código ${code})`))
      )
    )
  })
}

/** Comando cru de leitura na máquina do projeto — a evidência que a arquiteta colhe entre fases. */
function observar(pasta: string, comando: string): Promise<string> {
  return new Promise((resolvePromise) => {
    execFile(
      '/bin/sh',
      ['-c', comando],
      { cwd: pasta, timeout: OBSERVAR_TIMEOUT_MS, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const saida = `${stdout}${stderr}`.trim()
        resolvePromise(saida || (err ? String(err) : '(sem saída)'))
      }
    )
  })
}

export function criarFerramentasArquiteta(
  opts: OpcoesArquiteta
): ReturnType<typeof criarServidorEstrito> {
  const atividades = new AtividadeService({
    home: opts.home,
    projeto: opts.projeto,
    // O checklist da dock vem daqui: mesmo formato de sempre, só que agora
    // atravessa o JSONL em vez de um `emit` de processo (docs/G7.8-PALCO.md §7.8.5).
    aoMudar: (resumo) => opts.emitir({ event: 'atividade', resumo })
  })

  return criarServidorEstrito({
    name: 'arquiteta',
    version: '0.1.0',
    tools: [
      tool(
        'iniciar_atividade',
        'Abre uma ATIVIDADE de desenvolvimento neste projeto — o ciclo formal para trabalho não-trivial: SPEC → plano aprovado pelo Jean → fases → review → consolidação. Só uma atividade ativa por vez; se já houver uma, recusa e diz qual é. Depois de abrir, siga o contrato da arquiteta: interrogue a solicitação antes de planejar.',
        {
          titulo: z
            .string()
            .min(3)
            .describe('Título curto da atividade, ex.: "Página de suporte".'),
          objetivo: z
            .string()
            .min(10)
            .describe('O que se busca com isso e por quê — o objetivo, não o como.')
        },
        async ({ titulo, objetivo }) => {
          const r = atividades.iniciar(titulo, objetivo)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'registrar_atividade',
        'Registra um trecho de texto nos artefatos da atividade ativa — SEMPRE redigido por você, nunca copiado do relato do executor. Seção contendo "spec" vai para o SPEC.md; começando com "plano" vai para o PLAN.md; o resto vai para o historico.md.',
        {
          secao: z
            .string()
            .min(2)
            .describe('Nome da seção, ex.: "SPEC", "Plano — teste final", "Decisão".'),
          texto: z.string().min(1).describe('O texto em si, já redigido por você.')
        },
        async ({ secao, texto: corpo }) => {
          const r = atividades.registrar(secao, corpo)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'definir_fases',
        'Grava o PLANO da atividade ativa como fases pequenas e verificáveis — cada uma com nome curto, a instrução completa que será dada ao executor, e como julgar que passou. É o "momento chato": minucioso de propósito, um plano fraco contamina toda a execução. Depois disto a atividade fica "aguardando-ok" — complete os testes e os critérios de aceite e chame aprovar_plano, que leva o plano ao Jean.',
        {
          fases: z
            .array(
              z.object({
                nome: z
                  .string()
                  .min(2)
                  .describe('Nome curto da fase, ex.: "Criar o componente de formulário".'),
                instrucao: z
                  .string()
                  .min(10)
                  .describe(
                    'Instrução completa e atômica para o executor — o QUE fazer e COMO entregar, não o porquê.'
                  ),
                teste: z
                  .string()
                  .min(10)
                  .describe(
                    'COMO saber que esta fase passou: o comando ou a observação concreta, e o que na saída significa passou versus falhou. Nada de "verificar se funcionou" — algo que você mesma consiga julgar com observar_projeto.'
                  )
              })
            )
            .min(1)
        },
        async ({ fases }) => {
          const r = atividades.definirFases(fases)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'acrescentar_fase',
        'ACRESCENTA fase(s) a um plano JÁ APROVADO, sem tocar no que já rodou — use quando o teste de uma fase revelar trabalho que serve ao MESMO objetivo desta atividade (docs/G8 §6.4). Não substitui nada: as fases concluídas mantêm número, nome, estado e evidência, e nenhuma entrada aqui consegue apagá-las. Se o que apareceu serve a OUTRO objetivo, não force aqui — é registrar_sub_atividade. Para reescrever um plano que ainda não foi aprovado, é definir_fases.',
        {
          fases: z
            .array(
              z.object({
                nome: z.string().min(2).describe('Nome curto da fase nova.'),
                instrucao: z
                  .string()
                  .min(10)
                  .describe(
                    'Instrução completa e atômica para o executor — o QUE fazer e COMO entregar.'
                  ),
                teste: z
                  .string()
                  .min(10)
                  .describe(
                    'COMO saber que esta fase passou: o comando ou a observação concreta, e o que na saída significa passou versus falhou.'
                  )
              })
            )
            .min(1),
          motivo: z
            .string()
            .min(10)
            .describe(
              'Por que isto é o MESMO objetivo da atividade (e não outra atividade), e o que no teste da fase anterior revelou a necessidade. Vai para o PLAN.md — é o critério da §6.4 ficando escrito.'
            ),
          depois_da: z
            .number()
            .int()
            .min(1)
            .optional()
            .describe(
              'Número da fase depois da qual esta entra. Sem isto, entra no fim. Só é aceito se nada que já rodou vier adiante — a fase nova nunca se mete antes do que já aconteceu.'
            )
        },
        async ({ fases, motivo, depois_da }) => {
          const r = atividades.acrescentarFases(fases, motivo, depois_da)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'registrar_sub_atividade',
        'Registra um achado que serve a OUTRO objetivo como atividade nova, VINCULADA a esta (docs/G8 §6.4) — vale tanto para achado do code-review quanto para achado no teste de uma fase. Ela nasce com pasta, SPEC e o vínculo dos dois lados, mas NÃO começa: a trava de uma atividade ativa por projeto continua valendo, e a atividade em curso não é sequestrada para caber o que apareceu. Fica no registro de dívida do projeto até alguém assumir. Se o achado serve ao MESMO objetivo desta atividade, é acrescentar_fase.',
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
            )
        },
        async ({ titulo, objetivo, motivo }) => {
          const r = atividades.registrarSubAtividade(titulo, objetivo, motivo)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'assumir_atividade',
        'Começa uma atividade que estava REGISTRADA esperando a vez (nasceu de um achado de outra). Recusa se ainda houver atividade ativa neste projeto — uma de cada vez, sempre. Depois de assumir, o ciclo é o de sempre: interrogue, registre a SPEC, planeje, peça o ok.',
        {
          slug: z
            .string()
            .min(3)
            .describe(
              'O slug da pasta da atividade registrada, como veio de registrar_sub_atividade.'
            )
        },
        async ({ slug }) => {
          const r = atividades.assumir(slug)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'aprovar_plano',
        'Leva o plano ao Jean e ESPERA a resposta dele — este é o gate principal do método, e a única forma de sair de "aguardando-ok". Você não aprova nada sozinha: a chamada fica parada até ele responder, quanto tempo for preciso (pode ser horas, se ele estiver longe do computador). Se ele recusar, a resposta dele volta aqui e você revisa o plano com definir_fases.',
        {
          resumo: z
            .string()
            .min(20)
            .describe(
              'O plano apresentado ao Jean, em português e por extenso: as fases, o que cada uma entrega, o teste de cada uma, e o que a atividade vai precisar além do chão de permissão (§5.3). É isto que ele lê para decidir.'
            )
        },
        async ({ resumo }) => {
          const a = atividades.obterAtiva()
          if (!a) return erro('sem atividade ativa')
          if (a.estado !== 'aguardando-ok') {
            return erro(
              `estado atual é "${a.estado}", não "aguardando-ok" — chame definir_fases antes de pedir o ok`
            )
          }
          const resposta = await opts.perguntar({ tipo: 'gate-plano', texto: resumo })
          if (resposta.aprovado !== true) {
            return texto(
              `O Jean NÃO aprovou o plano. O que ele respondeu:\n\n${resposta.texto}\n\nRevise o plano (definir_fases) levando isso em conta e peça o ok de novo.`
            )
          }
          const r = atividades.aprovarPlano()
          return r.ok
            ? texto(`O Jean aprovou. O que ele disse: ${resposta.texto}\n\n${r.mensagem}`)
            : erro(r.mensagem)
        }
      ),

      tool(
        'perguntar_ao_jean',
        'Faz uma pergunta ao Jean e ESPERA a resposta. Use quando faltar uma decisão que é dele — uma ambiguidade da SPEC, uma escolha de produto, uma confirmação que nenhuma evidência do repositório responde. A chamada fica parada até ele responder; se ele estiver com a Mikoshi fechada, a pergunta aparece quando ele voltar. Não use para o ok do plano (isso é aprovar_plano) nem para o que você mesma pode descobrir com observar_projeto.',
        {
          pergunta: z
            .string()
            .min(10)
            .describe(
              'A pergunta, em português, com o contexto mínimo para ele responder sem abrir nada — e as opções, se houver.'
            )
        },
        async ({ pergunta }) => {
          const resposta = await opts.perguntar({ tipo: 'pergunta', texto: pergunta })
          return texto(`O Jean respondeu:\n\n${resposta.texto}`)
        }
      ),

      tool(
        'executar_fase',
        'Roda UMA fase do plano aprovado: abre (ou retoma) a sessão do executor na pasta do projeto com a instrução da fase e o contrato do executor. Fases rodam em ordem — a anterior precisa estar concluída (marcar_fase). Depois que a fase voltar, NÃO confie só no resumo dela: use observar_projeto para colher evidência crua antes de marcar_fase.',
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
              'Modelo desta fase — padrão sonnet; haiku só para o trivial de 1-2 passos; opus para review; fable se o Jean pedir capricho.'
            )
        },
        async ({ numero, instrucao, modelo }) => {
          const check = atividades.podeExecutarFase(numero)
          if (!check.ok || !check.fase || !check.atividade) return erro(check.mensagem)

          const instrucaoFinal = instrucao ?? check.fase.instrucao
          const sessaoAnterior = check.atividade.sessaoExecutor ?? null
          atividades.marcarFaseEmCurso(numero, instrucaoFinal)

          const systemPrompt = `${opts.contratoExecutor}\n\n---\n\nEste pedido é a **fase ${numero}** de uma atividade em andamento — valem as regras de fase acima.`
          try {
            const r = await rodarExecutor(
              opts,
              instrucaoFinal,
              systemPrompt,
              modelo ?? MODELO_PADRAO,
              sessaoAnterior
            )
            atividades.somarCusto(r.custoUsd)
            atividades.gravarSessaoExecutor(r.sessionId)
            return texto(
              `${r.resultado}\n\n(Isto é o RELATO do executor — colha evidência com observar_projeto antes de marcar_fase.)`
            )
          } catch (err) {
            return erro(`Não consegui rodar a fase ${numero}: ${String(err)}`)
          }
        }
      ),

      tool(
        'observar_projeto',
        'Roda um comando de LEITURA na pasta do projeto e devolve a saída crua — é como você colhe evidência real (git diff, git status, saída de teste) em vez de confiar no resumo do executor. Só aceita comando classificado como leitura pura; comando que altera algo é recusado — para isso, use uma fase.',
        {
          comando: z
            .string()
            .min(1)
            .describe(
              'Comando de leitura, ex.: "git status --short", "git diff --stat", "cat tests/resultado.txt".'
            )
        },
        async ({ comando }) => {
          const risco = classificar('Bash', { command: comando })
          if (risco.classe !== 'livre') {
            return erro(
              `Recusado: "${comando}" não é um comando de leitura pura (${risco.motivo}). observar_projeto é só para colher evidência, não para agir.`
            )
          }
          opts.emitir({ event: 'ferramenta-inicio', nome: 'observar_projeto', input: { comando } })
          const saida = await observar(opts.projeto.pasta, comando)
          opts.emitir({ event: 'ferramenta-fim', saida: saida.slice(0, 4000), erro: false })
          return texto(saida)
        }
      ),

      tool(
        'marcar_fase',
        'Registra o veredito de uma fase — SEMPRE baseado em evidência que você colheu (observar_projeto), nunca só no relato do executor. "falhou" NÃO avança: abre uma nova tentativa da MESMA fase (visível no checklist, não escondida).',
        {
          numero: z.number().int().min(1).describe('Número da fase.'),
          resultado: z.enum(['ok', 'falhou']).describe('Seu veredito sobre a evidência.'),
          evidencia: z
            .string()
            .min(1)
            .describe('A evidência crua que embasou o veredito (o que observar_projeto devolveu).'),
          achados: z
            .string()
            .min(1)
            .describe(
              'O que a evidência revelou ALÉM do passou/falhou — trabalho que o plano não previa. Responda "nada" se não houve, e siga. Se houve, o critério é o objetivo (§6.4): serve ao MESMO objetivo desta atividade → acrescentar_fase; serve a OUTRO objetivo → registrar_sub_atividade. Este campo não te obriga a nenhum dos dois; obriga só a olhar antes de seguir.'
            )
        },
        async ({ numero, resultado, evidencia, achados }) => {
          const r = atividades.marcarFase(numero, resultado, evidencia, achados)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'concluir_atividade',
        'Fecha a atividade ativa com sucesso — recusa se houver fase em curso ou não concluída. Escreva o resultado final (o que foi entregue, o que ficou de fora, o que não deu para confirmar) antes de chamar; isto congela os artefatos, tira a atividade do session.md do projeto e move a pasta para o backlog.',
        {
          resultado: z
            .string()
            .min(10)
            .describe('Resumo final honesto da atividade, redigido por você.')
        },
        async ({ resultado }) => {
          const r = atividades.concluir(resultado)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      ),

      tool(
        'cancelar_atividade',
        'Encerra a atividade ativa SEM concluir — use quando o Jean desistir ou redirecionar para outra coisa. A história do que foi tentado fica registrada, não é apagada.',
        {
          motivo: z.string().min(3).describe('Por que foi cancelada.')
        },
        async ({ motivo }) => {
          const r = atividades.cancelar(motivo)
          return r.ok ? texto(r.mensagem) : erro(r.mensagem)
        }
      )
    ]
  })
}
