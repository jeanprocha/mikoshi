/**
 * G.29 (docs/PLANO-G29.md §4.2 e §4) — as ferramentas do FECHAMENTO da Arquiteta: `registrar_pendencias` e as conferências
 * que o `revisar_mudanca` e o `concluir_atividade` passam a fazer.
 *
 * O desenho que este módulo aplica: ninguém abre atividade no meio da execução (princípio 2.9 do G.29). O que não coube no
 * escopo vira PENDÊNCIA, registrada em lote no fim, com o motivo, no boletim — e só a pendência que vale uma atividade
 * própria (`registrar: true`) vira atividade `registrada`. É o que substitui, no review final, a pergunta "Atacar agora /
 * Parar aqui" seguida de `registrar_sub_atividade`: a decisão de escopo já foi tomada (fase de correção, ou pendência), e o
 * Jean só entra se uma pendência de nível `bloqueia` precisa dele.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'fs'
import { isAbsolute, join, relative, resolve } from 'path'
import { z } from 'zod'
import { indiceDoAchadoAberto, listaDosAchadosAbertos, type Atividade, type AtividadeService } from '../atividades'
import {
  acrescentarPendencias,
  atualizarPendencia,
  escreverAtomico,
  lerPendencias,
  ligarPendenciaASubAtividade,
  listarAchados,
  marcarDestinoDoAchado,
  NIVEIS_DE_ACHADO,
  type Pendencia, linhasDoPedidoRecebido } from './estado'
import { cardParaOJson, secaoDoCard, type EstadoDoCard } from './cardDoFecho'
import { TETOS_DOS_AGENTES } from './descricoes'
import { ehDaBaseDeConhecimento, ehDocumentacaoDeFase, problemaDosArquivosDeDocumentacao, TETOS_DA_DOCUMENTACAO, type BaseDaDocumentacao } from './documentacao'
import type { ContextoDeAgentes, Resposta } from './ferramentas-techlead'
import { comandoDeDentroDoEmbrulho } from '../comandoDeDentro'
import { proximoPassoDaEntrega } from './fumaca-da-entrega'
import { exigenciasDoClaudeMd, exigenciasQueCasam, type ExigenciaDoClaudeMd } from './ferramentas-triagem'

const recusa = (texto: string): Resposta => ({ ok: false, texto })
const sucesso = (texto: string): Resposta => ({ ok: true, texto })

// ---------------------------------------------------------------------------------------------------------------------
// registrar_pendencias
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_REGISTRAR_PENDENCIAS = {
  pendencias: z
    .array(
      z.object({
        titulo: z
          .string()
          .describe(
            `O que ficou, até ${TETOS_DOS_AGENTES.tituloDaPendencia} caracteres. Vira o título da atividade registrada, quando registrar: true — capriche.`
          ),
        motivo: z
          .string()
          .describe(
            `Por que ficou para depois, até ${TETOS_DOS_AGENTES.motivoDaPendencia} caracteres: vai no boletim e na SPEC da atividade registrada.`
          ),
        achados: z
          .array(z.string())
          .optional()
          .describe(
            'Ids a-N da fila de achados (fases/achados.jsonl) que esta pendência leva; o destino deles passa a ser a pendência.'
          ),
        do_final: z
          .array(z.string())
          .optional()
          .describe(
            'Os achados [bloqueia]/[corrige] do REVIEW FINAL que esta pendência leva: o número da lista que concluir_atividade mostra ("1"), um trecho do texto ou "arquivo:linha". Recebem baixa, para o concluir_atividade não recusar por eles.'
          ),
        nivel: z
          .enum(NIVEIS_DE_ACHADO)
          .describe(
            'bloqueia | corrige | endurece | nit — o maior nível entre os achados que ela leva.'
          ),
        registrar: z
          .boolean()
          .describe(
            'true: vira atividade registrada (entra no registro de dívida do projeto, com SPEC curta); false: só anotada em pendencias.json e no boletim.'
          )
      })
    )
    .min(1)
    .describe('As pendências, em lote. Tudo ou nada: uma entrada inválida e nenhuma é gravada.')
}

export type DependenciasDasPendencias = {
  /** As branches da atividade que o Jean ainda mergeia (`branchesSemMergeNaBase`): vão como `partirDeSugerido` da atividade registrada. */
  partirDeSugerido: () => Record<string, string>
}

type EntradaDePendencia = {
  titulo: string
  motivo: string
  achados?: string[]
  do_final?: string[]
  nivel: (typeof NIVEIS_DE_ACHADO)[number]
  registrar: boolean
}

/** Resolve uma referência a achado do review final (número da lista, `arquivo:linha` do `onde` ou trecho do texto) — a mesma regra de `achados_resolvidos` (item 23). */
function indiceDoAchadoDoFinal(
  abertos: ReturnType<AtividadeService['achadosDoFinalEmAberto']>,
  ref: string,
  jaLevados: ReadonlySet<number>
): number {
  return indiceDoAchadoAberto(abertos, ref, jaLevados)
}

export async function registrarPendencias(
  ctx: ContextoDeAgentes,
  args: { pendencias: EntradaDePendencia[] },
  deps: DependenciasDasPendencias
): Promise<Resposta> {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  // O fechamento é o único momento (G.29 §2.9). A atividade do fluxo antigo (sem `agente`) não tem esse corte e registra quando quiser.
  if (a.agente && a.estado !== 'revisao' && a.estado !== 'aguardando-merge') {
    return recusa(
      `estado atual é "${a.estado}" — pendência se registra no FECHAMENTO (atividade em "revisao"), depois do review final. Durante a execução, o que não está no plano é achado na fila (techlead) ou triagem; nada vira atividade agora.`
    )
  }
  if (a.estado === 'concluida' || a.estado === 'cancelada')
    return recusa(`a atividade está "${a.estado}".`)

  for (const [i, p] of args.pendencias.entries()) {
    const problema = ctx.validarTetos(
      { titulo: p.titulo, motivo: p.motivo },
      {
        titulo: [
          3,
          TETOS_DOS_AGENTES.tituloDaPendencia,
          'diga o que ficou, em poucas palavras.',
          'o título vira o nome da pasta da atividade — encurte.'
        ],
        motivo: [
          3,
          TETOS_DOS_AGENTES.motivoDaPendencia,
          'diga por que ficou para depois — vai no boletim.',
          'resuma o motivo: o detalhe está nos achados.'
        ]
      }
    )
    if (problema) return recusa(`pendencias[${i}].${problema}`)
  }

  // Os ids da fila têm de existir; os do review final têm de apontar achado EM ABERTO e cada um só vale numa pendência.
  const naFila = new Map(listarAchados(a.pasta).map((x) => [x.id, x]))
  const abertosDoFinal = ctx.atividades.achadosDoFinalEmAberto(a)
  const levados = new Set<number>()
  const indicesPorPendencia: number[][] = []
  for (const [i, p] of args.pendencias.entries()) {
    const faltando = (p.achados ?? []).filter((id) => !naFila.has(id))
    if (faltando.length)
      return recusa(
        `pendencias[${i}].achados: ${faltando.join(', ')} não existe(m) em fases/achados.jsonl (existem: ${[...naFila.keys()].join(', ') || 'nenhum'}).`
      )
    const idx: number[] = []
    for (const ref of p.do_final ?? []) {
      const j = indiceDoAchadoDoFinal(abertosDoFinal, ref, levados)
      if (j < 0 || j >= abertosDoFinal.length || levados.has(j)) {
        const lista = listaDosAchadosAbertos(abertosDoFinal)
        return recusa(
          `pendencias[${i}].do_final: "${ref}" não aponta um achado do review final em aberto (ou aponta um que outra pendência já leva). Em aberto:\n${lista || '(nenhum)'}`
        )
      }
      levados.add(j)
      idx.push(j)
    }
    indicesPorPendencia.push(idx)
  }

  // 17/11 (REIN, atividade real): a Arquiteta chamou `registrar_pendencias` duas vezes e p-1 e p-2 saíram IGUAIS. Título igual (normalizado) a
  // uma pendência já registrada na atividade, ou repetido no mesmo lote, não cria outra entrada: atualiza a existente (motivo, nível, achados).
  const atuais = lerPendencias(a.pasta)
  if (!atuais.ok) return recusa(atuais.erro)
  // Normalizado: sem acento, sem caixa, pontuação e espaços viram um espaço só (a repetição real veio igual, mas a Arquiteta reescreve à toa).
  const chaveDoTitulo = (t: string): string => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const idPorTitulo = new Map(atuais.valor.map((p) => [chaveDoTitulo(p.titulo), p.id]))
  const primeiraNoLote = new Map<string, number>()
  const repetida = args.pendencias.map((p, i) => {
    const chave = chaveDoTitulo(p.titulo)
    if (idPorTitulo.has(chave)) return true
    if (primeiraNoLote.has(chave)) return true
    primeiraNoLote.set(chave, i)
    return false
  })
  const gravadas = acrescentarPendencias(
    a.pasta,
    args.pendencias.flatMap((p, i) => (repetida[i] ? [] : [{ titulo: p.titulo, motivo: p.motivo, achados: p.achados ?? [], nivel: p.nivel }]))
  )
  if (!gravadas.ok) return recusa(gravadas.erro)
  // `novas[i]` fica alinhado a `args.pendencias[i]`: a repetida aponta para o id da que já existe (a do arquivo ou a primeira do lote).
  let proximaNova = 0
  const novas: Array<{ id: string }> = args.pendencias.map((p, i) => {
    if (!repetida[i]) return { id: (gravadas.valor[proximaNova++] as { id: string }).id }
    const chave = chaveDoTitulo(p.titulo)
    return { id: idPorTitulo.get(chave) ?? '' }
  })
  // Repetida dentro do lote: o id da primeira só existe depois de gravar.
  for (const [i, p] of args.pendencias.entries()) {
    if (repetida[i] && !novas[i]!.id) novas[i] = { id: novas[primeiraNoLote.get(chaveDoTitulo(p.titulo)) as number]!.id }
  }
  const jaTinhaAtividade = new Set(atuais.valor.filter((p) => p.subAtividade).map((p) => p.id))
  for (const [i, p] of args.pendencias.entries()) {
    if (repetida[i]) atualizarPendencia(a.pasta, novas[i]!.id, { motivo: p.motivo, nivel: p.nivel, achados: p.achados })
  }
  const atualizadas = [...new Set(args.pendencias.flatMap((_p, i) => (repetida[i] ? [novas[i]!.id] : [])))]

  // Atividades registradas, uma por pendência com `registrar: true`. `registrarSubAtividade` zera os achados do review final
  // (ele os "encaminhou" todos): por isso a lista que sobra é regravada depois, só com os que NENHUMA pendência levou.
  const restantes = abertosDoFinal.filter((_x, j) => !levados.has(j))
  const sugerido = deps.partirDeSugerido()
  // 15/11 (rodada de teste da REIN): a funcionalidade da rodada é sintética e nunca vai ao merge, mas as pendências com `registrar: true`
  // viraram atividades REGISTRADAS reais na fila do projeto. Em modo teste elas ficam em pendencias.json e na pasta da rodada na régua.
  const emTeste = !!a.teste
  if (emTeste) {
    try {
      mkdirSync(a.teste!.regua, { recursive: true })
      const arquivo = join(a.teste!.regua, 'pendencias.json')
      let antes: unknown[] = []
      try {
        const lido = JSON.parse(readFileSync(arquivo, 'utf8'))
        if (Array.isArray(lido)) antes = lido
      } catch {
        // sem arquivo ainda
      }
      const agora = new Date().toISOString()
      writeFileSync(
        arquivo,
        `${JSON.stringify([...antes, ...args.pendencias.flatMap((p, i) => (repetida[i] ? [] : [{ id: novas[i].id, titulo: p.titulo, motivo: p.motivo, nivel: p.nivel, achados: p.achados ?? [], registrarPedido: p.registrar, em: agora }]))], null, 2)}\n`,
        'utf8'
      )
    } catch {
      // a régua é cópia: o pendencias.json da atividade já tem as pendências
    }
  }
  const linhas: string[] = []
  const registradas: string[] = []
  const registradasPorId = new Set<string>()
  const falhas: string[] = []
  for (const [i, p] of args.pendencias.entries()) {
    const id = novas[i].id
    let destino = repetida[i] ? 'já estava registrada com este título: atualizei motivo e nível, não criei outra entrada' : 'só anotada'
    if (p.registrar && repetida[i] && (jaTinhaAtividade.has(id) || registradasPorId.has(id))) destino += ' (já virou atividade registrada)'
    else if (p.registrar && emTeste) destino = 'na régua da rodada (teste: não vira atividade registrada)'
    else if (p.registrar) {
      const doFila = (p.achados ?? [])
        .map((x) => naFila.get(x))
        .filter((x): x is NonNullable<typeof x> => !!x)
      const doFinal = indicesPorPendencia[i].map((j) => abertosDoFinal[j])
      const objetivo = [
        `${p.titulo.trim()}. ${p.motivo.trim()}`,
        ...(doFila.length
          ? [
              '',
              'Achados da fila:',
              ...doFila.map(
                (x) => `- ${x.id} [${x.nivel}] ${x.oQue}${x.onde ? ` (${x.onde})` : ''}`
              )
            ]
          : []),
        ...(doFinal.length
          ? [
              '',
              'Achados do review final:',
              ...doFinal.map(
                (x) =>
                  `- ${x.arquivo ? `${x.arquivo}${x.linha ? `:${x.linha}` : ''} — ` : ''}${x.texto.slice(0, 300)}`
              )
            ]
          : [])
      ].join('\n')
      const r = ctx.atividades.registrarSubAtividade(
        p.titulo.trim().slice(0, TETOS_DOS_AGENTES.tituloDaPendencia),
        objetivo,
        `Pendência ${id} do fechamento da atividade «${a.titulo}»: ${p.motivo.trim()}`,
        false,
        sugerido
      )
      if (r.ok && r.slug) {
        ligarPendenciaASubAtividade(a.pasta, id, r.slug)
        registradasPorId.add(id)
        registradas.push(r.slug)
        destino = `atividade registrada \`${r.slug}\``
      } else {
        falhas.push(`${id}: ${r.mensagem}`)
        destino = `NÃO registrada como atividade (${r.mensagem.slice(0, 120)}) — fica anotada`
      }
    }
    linhas.push(`- ${id} [${p.nivel}] ${p.titulo.trim()} — ${destino}`)
    for (const achado of p.achados ?? []) marcarDestinoDoAchado(a.pasta, achado, `pendencia:${id}`)
  }

  // Baixa nos achados do review final: os levados saem; os que nenhuma pendência cobriu continuam em aberto (e continuam barrando o concluir).
  if (abertosDoFinal.length) {
    if (a.achadosDoFinal)
      ctx.atividades.registrarAchadosDoFinal(
        restantes.map((x) => ({ arquivo: x.arquivo, linha: x.linha, texto: x.texto }))
      )
    else ctx.atividades.registrarAchadosDoFinal(restantes.length)
  }
  const todas = lerPendencias(a.pasta)
  if (todas.ok) ctx.atividades.gravarPendencias(todas.valor)

  if (levados.size) {
    ctx.atividades.registrar(
      'O que a Arquiteta decidiu com cada achado',
      `${levados.size} achado(s) do review final foram para pendência (registrar_pendencias): ${novas
        .map((n, i) =>
          indicesPorPendencia[i].length
            ? `${n.id} ← ${indicesPorPendencia[i].map((j) => abertosDoFinal[j].arquivo ?? `achado ${j + 1}`).join(', ')}`
            : ''
        )
        .filter(Boolean)
        .join('; ')}.`
    )
  }
  ctx.emitir({ event: 'pendencias-registradas', quantas: gravadas.valor.length, registradas, ...(atualizadas.length ? { atualizadas } : {}) })
  return sucesso(
    `${gravadas.valor.length} pendência(s) nova(s) em pendencias.json${atualizadas.length ? ` (${atualizadas.length} já existia(m): ${atualizadas.join(', ')} atualizada(s) com o motivo e o nível novos, sem entrada nova)` : ''}:\n${linhas.join('\n')}` +
      (levados.size
        ? `\n\nBaixa em ${levados.size} achado(s) do review final${restantes.length ? `; ainda em aberto: ${restantes.length} (concluir_atividade os cobra — dê destino a eles também)` : ' — o concluir_atividade não recusa mais por eles'}.`
        : '') +
      (falhas.length ? `\n\n⚠ ${falhas.join(' | ')}` : '') +
      (emTeste ? '\n\nrodada de teste: a pendência fica na régua, não na fila do projeto' : '') +
      '\n\nO boletim da conclusão lista estas pendências. Próximo: consolidar/documentar e concluir_atividade.'
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// liberar_publicacao — FLUXO-V3 (30/10): o fim do momento de revisão do código, antes da publicação
// ---------------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------------
// Avaliação de 30/10 (C1, revisor): a SUÍTE do review. O revisor da P2b disse "não consegui rodar a suíte (docker recusado)" e a atividade
// foi publicada com 5 testes vermelhos. O pedido passa a exigir a linha "Suíte: rodada (…)" ou "Suíte: não rodada (…)", a plataforma a
// extrai e grava (`Atividade.suiteDoReview`), e `liberar_publicacao`/`consolidar` recusam com "não rodada" até uma fase de MEDIÇÃO
// (`Fase.medicao`, C2) rodar a suíte e fechar ok.
// ---------------------------------------------------------------------------------------------------------------------

export type SuiteDoVeredito = { estado: 'rodada' | 'nao-rodada' | 'nao-declarada'; texto: string }

const RE_LINHA_DA_SUITE = /^[\s>*_-]*\**\s*su[íi]te\s*\**\s*[:—-]\s*\**\s*(rodada|n[ãa]o[\s-]rodada|nao-rodada)\b\s*\**\s*(.*)$/gim
const RE_NAO_RODOU_SOLTO = /n[ãa]o consegui rodar (?:a |as? )?su[íi]tes?[^.\n]*|su[íi]te n[ãa]o (?:rodou|foi rodada|executada)[^.\n]*|n[ãa]o rodei a su[íi]te[^.\n]*/i

/** A linha "Suíte: …" do veredito (a ÚLTIMA, se houver mais de uma); sem a linha, a frase solta de "não consegui rodar a suíte" vale como não rodada. */
export function suiteDoVeredito(veredito: string): SuiteDoVeredito {
  let ultima: RegExpExecArray | null = null
  for (const m of veredito.matchAll(RE_LINHA_DA_SUITE)) ultima = m
  if (ultima) {
    const rodada = /^rodada/i.test(ultima[1] ?? '')
    const resto = (ultima[2] ?? '').replace(/^\s*[(:—-]\s*/, '').replace(/[)*]+\s*$/, '').trim()
    return { estado: rodada ? 'rodada' : 'nao-rodada', texto: `${rodada ? 'rodada' : 'não rodada'}${resto ? ` (${resto.slice(0, 240)})` : ''}` }
  }
  const solto = RE_NAO_RODOU_SOLTO.exec(veredito)
  if (solto) return { estado: 'nao-rodada', texto: `não rodada (${solto[0].trim().slice(0, 240)})` }
  return { estado: 'nao-declarada', texto: 'o veredito não trouxe a linha "Suíte: …"' }
}

/** A frase fixa que o pedido ao revisor leva (C1). */
export const PEDIDO_DA_LINHA_DA_SUITE =
  'Termine o veredito com UMA linha fixa, obrigatória: "Suíte: rodada (<N> testes, <M> vermelhos, <comando>)" ou "Suíte: não rodada (<motivo>)". A plataforma lê essa linha. Quando o pedido diz que ela mede a suíte inteira, "não rodada" é o esperado: ela mede de novo depois das correções, sem fase de medição.'

/**
 * A suíte do review envelheceu: uma fase de código fechou depois dela e nenhuma medição cobre esse repositório depois da última mudança.
 * 04/11 (item 6): o cartão de merge do serviço saiu com a suíte de cinco horas antes, sem 7 arquivos de produção. `null` = em dia.
 * `temSuite`: o repositório declara comando de teste (o de outra equipe, sem suíte, não tem o que medir).
 */
export function suiteVelhaNoMerge(
  a: Pick<Atividade, 'fases' | 'suiteDoReview' | 'suitesMedidas'>,
  temSuite: (repositorio: string | undefined) => boolean
): string | null {
  const v = reposComSuiteVelha(a, temSuite)
  if (!v.faltam.length) return null
  return (
    `a suíte do review é anterior às fases ${v.fases.join(', ')}, e nada mediu ${v.faltam.map((r) => r || 'o projeto').join(', ')} depois delas. ` +
    'Acrescente uma fase de medição por repositório (acrescentar_fase com medicao: true, origem review, teste com a suíte inteira), compare com a linha de base e peça o merge depois.'
  )
}

/**
 * Os repositórios cuja suíte envelheceu depois do review (e as fases de código que a envelheceram). Uma medição cobre o repositório
 * quando veio depois da última mudança: a fase de medição ok com o teste saindo 0 ou, desde 08/11, a suíte que a plataforma rodou no
 * fechamento com saída 0 ou com o vermelho aceito pelo Jean. `ultimas`: a hora da última mudança de cada repositório.
 */
export function reposComSuiteVelha(
  a: Pick<Atividade, 'fases' | 'suiteDoReview' | 'suitesMedidas'>,
  temSuite: (repositorio: string | undefined) => boolean
): { fases: number[]; faltam: string[]; ultimas: Record<string, string> } {
  const nada = { fases: [], faltam: [], ultimas: {} }
  // 16/11 (rodada 10 da REIN): com "Suíte: não rodada" porque a plataforma mede em paralelo (há `suitesMedidas`), o review também é o marco:
  // sem isso as fases de correção fechavam depois da medida e o cartão do merge saía com a suíte antiga, sem nada medir depois delas.
  // 17/11 (REIN, atividade real, GRAVE): sem marco (a suíte do review foi cancelada pela fase de correção, ou estourou o teto sem veredito, e
  // não ficou NENHUMA medida DAQUELE repositório) a lista saía vazia, "nada a medir", e o cartão do merge abriu sem a suíte inteira ter rodado
  // sobre o código final (a fase 4 mudou 3 arquivos depois da última suíte). Sem marco, toda mudança de código do repositório conta: o que o
  // cobre é só uma medida depois da última (`pelaPlataforma` abaixo) ou a fase de medição.
  // Sem NENHUM registro do review final (`suiteDoReview` ausente: atividade antiga, ou o review não rodou) não há "suíte do review que envelheceu" a
  // comparar: quem cobra é a guarda do review; aqui só vale o que o review registrou.
  if (!a.suiteDoReview) return nada
  const marcoDe = (repo: string | undefined): string => {
    const medidaDoRepo = a.suiteDoReview?.estado === 'nao-rodada' && (a.suitesMedidas ?? []).some((s) => (s.repositorio ?? '') === (repo ?? ''))
    return a.suiteDoReview?.estado === 'rodada' || medidaDoRepo ? a.suiteDoReview?.em ?? '' : ''
  }
  // 6.3 da REIN (07/11): a fase 4 fechou com o diff vazio e mesmo assim pediu a fase 5, que só repetiu a suíte do review (~6 min).
  // Fase que não tocou arquivo não envelhece a suíte.
  const semDiff = (f: Atividade['fases'][number]): boolean => Array.isArray(f.arquivosTocados) && f.arquivosTocados.length === 0
  // 12/11 (7.7b da REIN): a fase 5 só trocou um PHPDoc e a plataforma rodou a suíte inteira de novo (5 min) e trouxe de volta o cartão
  // dos vermelhos antigos (50 min de espera). Fase só de comentário, ou que tocou só documentação, não muda o que a suíte mede.
  const soTexto = (f: Atividade['fases'][number]): boolean =>
    !!f.so_comentario || (Array.isArray(f.arquivosTocados) && f.arquivosTocados.length > 0 && f.arquivosTocados.every((c) => /\.(md|markdown|txt|rst)$/i.test(c) || /(^|\/)docs\//.test(c.replace(/\\/g, '/'))))
  const mudaram = a.fases.filter(
    (f) => f.estado === 'ok' && f.tipo !== 'ambiente' && !f.documentacao && !f.medicao && !semDiff(f) && !soTexto(f) && !!f.concluidaEmIso && f.concluidaEmIso > marcoDe(f.repositorio) && temSuite(f.repositorio)
  )
  if (!mudaram.length) return nada
  const ultimas: Record<string, string> = {}
  const faltam = [...new Set(mudaram.map((f) => f.repositorio ?? ''))].filter((repo) => {
    const ultima = mudaram.filter((f) => (f.repositorio ?? '') === repo).map((f) => f.concluidaEmIso as string).sort().pop() as string
    ultimas[repo] = ultima
    // Medição fechada antes de 06/11 não tem `concluidaEmIso`; a hora em que foi acrescentada basta, porque ela só roda depois de nascer.
    // Rodada 0 dos vendedores (08/11): a medição "ok" com a suíte vermelha cobria o repositório e virou a saída torta da trava; o
    // vermelho que já existia passa pelo ok do Jean (`aceitaPeloJean`), não por uma fase que fecha ok com exit 1.
    const porFase = a.fases.some((m) => {
      const hora = m.concluidaEmIso ?? m.acrescentadaEm
      // 16/11 (rodada 10): a medição sem teste gravado (fechada pela triagem) não mediu nada; só o teste gravado com saída 0 cobre,
      // como em `medicoesDaSuite`.
      const vermelha = !m.testeDaFase || m.testeDaFase.semTeste || m.testeDaFase.codigo !== 0
      return m.medicao === true && m.estado === 'ok' && !vermelha && !medicaoRecortada(m) && (m.repositorio ?? '') === repo && !!hora && hora >= ultima
    })
    const pelaPlataforma = (a.suitesMedidas ?? []).some((s) => s.repositorio === repo && (s.codigo === 0 || !!s.aceitaPeloJean) && s.em >= ultima)
    return !porFase && !pelaPlataforma
  })
  return faltam.length ? { fases: mudaram.map((f) => f.numero), faltam, ultimas } : nada
}

/**
 * 10/11 (REIN, card do Cliente): a "medição da suíte completa" do techlead rodou `--testsuite=Arquitetura`, `--filter=Os`… — o harness
 * gravou só o primeiro comando (exit 0) e a fase contou como suíte verde, mas o `RotasFechadasTest` estava fora de todos os recortes.
 * Medição com filtro, grupo ou recorte de arquivo não responde pela suíte inteira.
 */
export function medicaoRecortada(f: { teste?: string; testeDaFase?: { comando?: string } | null }): boolean {
  const texto = `${f.teste ?? ''}\n${f.testeDaFase?.comando ?? ''}`
  return /--(?:filter|testsuite|group|exclude-group|grep|testNamePattern|project)\b|\s-t\s|\s--\s+\S+\.(?:test|spec)\.|\btests?\/\S+\.(?:php|[jt]s)\b/.test(texto)
}

/**
 * 10/11 (REIN, card do Cliente): a Api ganhou `GET /cep/{cep}` e passou a chamar o ViaCEP, e o Documentar não pôs nada na base da
 * verdade — foi o chat que lembrou no cartão de merge, e o Jean aprovou com comentário (segundo cartão). O que no diff é contrato novo,
 * pelo texto das linhas ACRESCENTADAS: rota declarada (Laravel `Route::`, `router.get(`…) em arquivo de rotas e endereço de serviço externo
 * (http/https que não é local nem exemplo) em código que não é teste nem documentação. Lista curta, para a Arquiteta conferir.
 */
export function contratoNovoNoDiff(diff: string): string[] {
  const achados: string[] = []
  let arquivo = ''
  for (const linha of diff.split('\n')) {
    const cab = /^\+\+\+ b\/(.+)$/.exec(linha)
    if (cab) {
      arquivo = cab[1]!
      continue
    }
    if (!linha.startsWith('+') || linha.startsWith('+++')) continue
    const texto = linha.slice(1).trim()
    if (!arquivo || /(^|\/)(tests?|__tests__|docs)\//.test(arquivo) || /\.(test|spec)\.[jt]sx?$|Test\.php$|\.md$/.test(arquivo)) continue
    if (/(^|\/)routes?\//.test(arquivo) && /\bRoute::(get|post|put|patch|delete|match|any|resource|apiResource)\s*\(|\brouter\.(get|post|put|patch|delete)\s*\(/.test(texto)) {
      achados.push(`rota nova em \`${arquivo}\`: \`${texto.slice(0, 120)}\``)
      continue
    }
    const url = /https?:\/\/([a-z0-9.-]+)/i.exec(texto)
    if (url && !/^(localhost|127\.|0\.0\.0\.0|example\.|exemplo\.|.*\.test$|.*\.local$)/i.test(url[1]!) && !/^\s*(\/\/|\*|#)/.test(texto)) {
      achados.push(`serviço externo em \`${arquivo}\`: ${url[1]}`)
    }
  }
  return [...new Set(achados)].slice(0, 6)
}

/** Uma suíte inteira que o review final deixou rodando em segundo plano (16/11, C3): ainda sem medida quando o revisor terminou. */
export type SuiteAindaRodando = { repositorio: string; comando: string; comecouEm: string; tetoMin: number }

/** A nota que acompanha o veredito do review final com a suíte inteira medida em paralelo. */
export function notaDasSuitesInteiras(
  medidas: ReadonlyArray<{ repositorio: string; comando: string; codigo: number; ms: number; resumo: string; vermelhos?: readonly string[]; repetidaPorTempoEsgotado?: readonly string[]; semVeredito?: boolean; tetoMin?: number; vermelhosParciais?: readonly string[] }>,
  aindaRodando: readonly SuiteAindaRodando[] = []
): string {
  if (!medidas.length && !aindaRodando.length) return ''
  if (!medidas.length) return notaDaSuiteAindaRodando(aindaRodando)
  // 16/11 (rodada 10, item 3): a suíte repetida uma vez por tempo esgotado diz isso, com os nomes: a Arquiteta não a trata como vermelho de código.
  const repetida = (m: { repetidaPorTempoEsgotado?: readonly string[] }): string =>
    m.repetidaPorTempoEsgotado?.length ? ` — repetida uma vez por tempo esgotado (na primeira estouraram: ${m.repetidaPorTempoEsgotado.slice(0, 8).map((v) => `\`${v}\``).join(', ')}); vale a segunda rodada` : ''
  const linhas = medidas.map((m) =>
    m.semVeredito
      ? textoSemVeredito(m)
      : m.codigo === 0
      ? `- ${m.repositorio || 'o projeto'}: verde (\`${m.comando.slice(-80)}\`, ${Math.round(m.ms / 1000)} s)${repetida(m)}.`
      : `- ${m.repositorio || 'o projeto'}: saiu ${m.codigo} (\`${m.comando.slice(-80)}\`, ${Math.round(m.ms / 1000)} s)${repetida(m)}${m.vermelhos?.length ? `; vermelhos pelo nome: ${m.vermelhos.slice(0, 20).map((v) => `\`${v}\``).join(', ')}` : ''}:\n\n\`\`\`\n${m.resumo.slice(-1200)}\n\`\`\``
  )
  const vermelha = medidas.some((m) => m.codigo !== 0 && !m.semVeredito)
  const cortada = medidas.some((m) => m.semVeredito)
  return (
    `\n\n**Suíte INTEIRA, medida pela plataforma em paralelo a este review** (vale tenha o revisor rodado a suíte ou não: não depende da linha "Suíte: …" dele; "Suíte: não rodada" é o esperado, não abra fase de medição — a plataforma mede de novo depois das fases de correção):\n${linhas.join('\n')}` +
    (vermelha
      ? '\n\nCompare com a linha de base e com as pendências: falha NOVA que o review não citou entra NESTA rodada de correção, como um achado [corrige]; o vermelho que já existia (pendência registrada) não pede fase — no merge ele vai ao Jean como sempre.'
      : '') +
    (cortada ? '\n\nSuíte cortada no teto NÃO é vermelho nem verde: não abra fase de correção por ela. O cartão do merge a mede de novo se o código mudar; sem veredito no merge, a decisão é do Jean.' : '') +
    notaDaSuiteAindaRodando(aindaRodando)
  )
}

/**
 * 16/11 (decisão do Jean, atividade só da Api): o review esperava a suíte inteira para o vermelho chegar junto do veredito; o revisor levou 6m28s, a
 * suíte passou do teto de 20 min e a ferramenta ficou 13,5 min parada. Agora `revisar_mudanca` devolve quando o REVISOR termina; a suíte que ainda roda
 * segue em segundo plano e o resultado chega no fim do retorno da próxima ferramenta (`avisoDaSuiteQueTerminou`).
 */
export function notaDaSuiteAindaRodando(aindaRodando: readonly SuiteAindaRodando[]): string {
  if (!aindaRodando.length) return ''
  const linhas = aindaRodando.map((s) => `- ${s.repositorio || 'o projeto'}: a suíte inteira ainda está rodando (começou às ${s.comecouEm.slice(11, 16)}Z; teto de ${s.tetoMin} min).`)
  return (
    `\n\n**Suíte INTEIRA ainda em segundo plano** — o review não esperou por ela:\n${linhas.join('\n')}\n` +
    'O resultado chega no fim do retorno da PRÓXIMA ferramenta que você chamar ("A suíte terminou: verde / vermelhos …"); não espere por ela, não abra fase de medição. ' +
    'Fase de código que comece antes de ela terminar muda a árvore: a plataforma CANCELA a suíte (a medida não valeria) e o cartão do merge mede de novo.'
  )
}

/** O aviso que chega depois do review, quando a suíte que ele deixou rodando termina. */
export function avisoDaSuiteQueTerminou(m: { repositorio: string; comando: string; codigo: number; ms: number; vermelhos?: readonly string[]; falharam?: number | null; semVeredito?: boolean; tetoMin?: number; vermelhosParciais?: readonly string[] }): string {
  const quem = m.repositorio || 'o projeto'
  if (m.semVeredito) return `⚠ A suíte terminou sem veredito: ${textoSemVeredito(m).replace(/^- /, '')} Não é vermelho nem verde.`
  const segundos = `${Math.round(m.ms / 1000)} s`
  if (m.codigo === 0) return `⚠ A suíte inteira de ${quem} terminou (${segundos}): verde.`
  const nomes = m.vermelhos?.length ? `; vermelhos pelo nome: ${m.vermelhos.slice(0, 20).map((v) => `\`${v}\``).join(', ')}` : ''
  return `⚠ A suíte inteira de ${quem} terminou (${segundos}): saiu ${m.codigo}${m.falharam ? ` (${m.falharam} falharam)` : ''}${nomes}. Compare com a linha de base e as pendências: falha NOVA entra na correção; vermelho que já existia vai ao Jean no merge.`
}

/**
 * 16/11 (atividade só da Api): a suíte morta no teto de 20 min gravava `codigo: 1` e um vermelho tirado da saída incompleta, e os textos a liam como
 * resultado. A linha diz "sem veredito" e a lista parcial aparece como o que é: o que a saída mostrou antes do corte.
 */
export function textoSemVeredito(m: { repositorio?: string; comando: string; ms: number; tetoMin?: number; vermelhosParciais?: readonly string[] }): string {
  const parcial = m.vermelhosParciais?.length ? ` A saída incompleta citou ${m.vermelhosParciais.slice(0, 5).map((v) => `\`${v}\``).join(', ')}, mas isso NÃO é resultado: o corte veio antes do fim.` : ''
  return `- ${m.repositorio || 'o projeto'}: sem veredito (cortada no teto de ${m.tetoMin ?? Math.round(m.ms / 60_000)} min, \`${m.comando.slice(-80)}\`): a suíte não terminou, não há verde nem vermelho.${parcial}`
}

type SuiteMedida = NonNullable<Atividade['suitesMedidas']>[number]

/**
 * Rodada 0 dos vendedores (08/11): a medida da plataforma que já vale para `repo` (a mais recente depois da última mudança). Com ela o
 * `concluir_atividade` não roda a suíte de novo — foram três rodadas de 4m36 com o mesmo vermelho que já existia, sem nada mudar no código.
 */
export function suiteJaMedida(a: Pick<Atividade, 'suitesMedidas'>, repo: string, desde: string): SuiteMedida | null {
  // 16/11: a medida cortada no teto não vale como medida (sem veredito) a menos que o Jean tenha aceitado seguir assim; sem isto o cartão do merge a reaproveitaria.
  const depois = (a.suitesMedidas ?? []).filter((s) => s.repositorio === repo && s.em >= desde && (!s.semVeredito || !!s.aceitaPeloJean))
  return depois.length ? (depois[depois.length - 1] as SuiteMedida) : null
}

const normalizarTrecho = (t: string): string =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[“”"'`*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/**
 * A resposta do Jean que aceita o vermelho: uma pergunta respondida DEPOIS da medida (`medidaEm`) cujo texto contém o trecho que a
 * Arquiteta citou (`suite_vermelha_aceita`). `null` = não há — a Arquiteta não aceita o vermelho por conta própria.
 */
export function respostaQueAceitaVermelho(
  perguntas: ReadonlyArray<{ resposta: string; em?: string }> | undefined,
  medidaEm: string,
  trecho: string
): string | null {
  const t = normalizarTrecho(trecho)
  if (t.length < 8) return null
  const achada = [...(perguntas ?? [])].reverse().find((p) => !!p.em && p.em > medidaEm && normalizarTrecho(p.resposta).includes(t))
  return achada ? achada.resposta : null
}

/**
 * As fases de MEDIÇÃO que respondem pela suíte do review: nascidas depois dele (`acrescentadaEm`), com o teste gravado pelo harness.
 * `ok` = fechada ok com o teste saindo 0; `pendente` = ainda vai rodar (pendente/em curso).
 */
export function medicoesDaSuite(a: Pick<Atividade, 'fases' | 'suiteDoReview'>): { ok: number[]; pendentes: number[]; okSemSucesso: number[] } {
  const desde = a.suiteDoReview?.em ?? ''
  const medicoes = a.fases.filter((f) => f.medicao === true && (!f.acrescentadaEm || !desde || f.acrescentadaEm >= desde))
  const ok = medicoes.filter((f) => f.estado === 'ok' && (f.testeDaFase ? f.testeDaFase.codigo === 0 && !f.testeDaFase.semTeste : false)).map((f) => f.numero)
  const okSemSucesso = medicoes.filter((f) => f.estado === 'ok' && !ok.includes(f.numero)).map((f) => f.numero)
  const pendentes = medicoes.filter((f) => f.estado !== 'ok').map((f) => f.numero)
  return { ok, pendentes, okSemSucesso }
}

/**
 * O que impede seguir quando o review disse "Suíte: não rodada" — `null` quando nada impede. `exigir: 'pendente-ou-ok'` (liberar a
 * publicação: a medição pode estar no plano, o techlead a roda antes de publicar) ou `'ok'` (consolidar: a medição já rodou e passou).
 */
/**
 * 14/11 (ponto 2 da avaliação da semana): a suíte que a PLATAFORMA mediu (em paralelo ao review final, ou adiantada na entrega à QA) cobre
 * cada repositório de código com uma medida depois da última fase dele? Na semana de 09/11, 11 fases de medição (só rodar um comando, ~1 h
 * de ciclo cada) nasceram para medir o que a plataforma já tinha medido. Vale verde ou vermelha: o vermelho é da trava do merge.
 */
export function suiteDaPlataformaCobre(a: Pick<Atividade, 'fases' | 'suitesMedidas'>): boolean {
  const deCodigo = a.fases.filter((f) => f.estado === 'ok' && f.tipo !== 'ambiente' && !f.documentacao && !f.medicao && (f.arquivosTocados?.length ?? 0) > 0)
  if (!deCodigo.length || !(a.suitesMedidas ?? []).length) return false
  const repos = [...new Set(deCodigo.map((f) => f.repositorio ?? ''))]
  return repos.every((repo) => {
    const ultima = deCodigo.filter((f) => (f.repositorio ?? '') === repo).map((f) => f.concluidaEmIso ?? '').sort().pop() ?? ''
    return (a.suitesMedidas ?? []).some((m) => (m.repositorio ?? '') === repo && m.em >= ultima)
  })
}

export function suiteDoReviewPendente(
  a: Pick<Atividade, 'fases' | 'suiteDoReview' | 'pendencias'> & Partial<Pick<Atividade, 'tipo' | 'suitesMedidas'>>,
  exigir: 'pendente-ou-ok' | 'ok',
  comandoDaSuite?: string,
  opcoes: { repositorioSemSuite?: boolean; suiteEmSegundoPlano?: boolean } = {}
): string | null {
  if (a.suiteDoReview?.estado !== 'nao-rodada') return null
  // 16/11 (C3): a suíte inteira que o review final deixou rodando em segundo plano AINDA não gravou a medida; sem isto a trava mandaria abrir fase de medição.
  if (opcoes.suiteEmSegundoPlano) return null
  // 17/11 (REIN, atividade real): a suíte do review foi cancelada porque a fase de correção (código) começou, então não há `suitesMedidas` nem
  // segundo plano, e esta trava mandou abrir uma fase de medição que `acrescentar_fase` recusa ("a plataforma mede de novo antes do cartão do
  // merge"). Com a suíte largada pela plataforma junto do review, a medida que vale é a do cartão do merge (`reposComSuiteVelha` a exige e o
  // `concluir_atividade` a mede, esperando): nada a pedir à Arquiteta. A recusa continua para o projeto em que a plataforma NÃO mede em paralelo.
  if (a.suiteDoReview.emParaleloPelaPlataforma) return null
  // 01/11 (REIN, GET /clientes/{cod} no Ctrle): repositório que não declara comando de teste não tem suíte a medir — a fase de medição
  // fecha sem teste gravado e a trava não tinha saída (2 fases inventadas, 4 recusas, um cartão de 6 h).
  if (opcoes.repositorioSemSuite) return null
  // 07/11 (REIN, aceite da 6.2): verificação sem código alterado — o revisor disse "não rodada" porque não havia o que medir, e a trava
  // obrigou uma fase de medição (US$ 0,40, ~5 min) contra a própria SPEC. Vale para verificação e investigação em que nenhuma fase tocou arquivo.
  if (semCodigoAlterado(a)) return null
  // 09/11 (REIN, armadilhas na .IA da Ctrle7Api): o pedido do review final manda NÃO rodar a suíte quando só mudou documentação, e a
  // trava depois exigia a medição mesmo assim — 1350 testes por 5 min (duas vezes, ~17 min com o impasse) para um ARMADILHAS.md.
  if (soDocumentacaoAlterada(a)) return null
  // A saída que o próprio texto abaixo oferece ("registre a pendência, título com 'suíte'") não era honrada: agora é.
  if (pendenciaDaSuite(a)) return null
  if (suiteDaPlataformaCobre({ fases: a.fases, suitesMedidas: a.suitesMedidas ?? [] })) return null
  // 16/11 (rodada 10 da REIN): o revisor diz "não rodada" porque a plataforma mede a suíte em paralelo; a suíte que envelhece depois das
  // correções a plataforma mede de novo antes do cartão do merge (`reposComSuiteVelha`). Pedir fase de medição aqui contradiria a recusa
  // dessa fase em `acrescentar_fase` (as duas fases da rodada 10 foram 17 min sem informação nova).
  if ((a.suitesMedidas ?? []).length > 0) return null
  const m = medicoesDaSuite(a)
  if (m.ok.length) return null
  if (exigir === 'pendente-ou-ok' && m.pendentes.length) return null
  const comando = comandoDaSuite ? `\`${comandoDaSuite}\`` : 'o comando da suíte do repositório tocado (o `comandosDeTeste` da ficha)'
  const semSucesso = m.okSemSucesso.length ? ` A fase de medição ${m.okSemSucesso.join(', ')} fechou ok, mas o teste dela não saiu 0 (ou não rodou): não vale como suíte verde.` : ''
  const pendente = exigir === 'ok' && m.pendentes.length ? ` A fase de medição ${m.pendentes.join(', ')} ainda não fechou: o techlead a roda e julga antes.` : ''
  return (
    `o review final NÃO rodou a suíte (${a.suiteDoReview.texto}; avaliação de 30/10, C1: a P2b foi publicada com 5 testes vermelhos assim).${semSucesso}${pendente} ` +
    `Antes de ${exigir === 'ok' ? 'consolidar' : 'liberar'}: acrescente uma FASE DE MEDIÇÃO — acrescentar_fase com medicao: true, origem review, teste com ${comando} entre crases, instrução "rode só o comando e relate a contagem; não altere arquivo" — ${exigir === 'ok' ? 'o techlead a roda, julga ok e entrega de novo; então consolide' : 'ela é aceita depois da rodada de correção, e o techlead a roda antes de publicar'}. ` +
    'Se a suíte não roda nesta máquina de jeito nenhum, registre a pendência com o motivo (registrar_pendencias, título com "suíte") — isso libera esta trava — e diga em nao_confirmado; não afirme que passou.'
  )
}

/** Verificação ou investigação em que nenhuma fase (fora a de medição) tocou arquivo: não há suíte a medir. */
export function semCodigoAlterado(a: Pick<Atividade, 'fases'> & Partial<Pick<Atividade, 'tipo'>>): boolean {
  if (a.tipo !== 'verificacao' && a.tipo !== 'investigacao') return false
  return !a.fases.some((f) => !f.medicao && (f.arquivosTocados?.length ?? 0) > 0)
}

/** Toda fase (fora a de medição) só tocou documentação, e alguma tocou: nenhum teste muda de resultado, não há suíte a medir. */
export function soDocumentacaoAlterada(a: Pick<Atividade, 'fases'>): boolean {
  const tocados = a.fases.filter((f) => !f.medicao).flatMap((f) => f.arquivosTocados ?? [])
  // O critério de FASE: `.txt` solto (requirements.txt, dado em texto) é código para a suíte.
  return tocados.length > 0 && tocados.every(ehDocumentacaoDeFase)
}

/** A pendência registrada para a suíte que não roda (título com "suíte"/"suite"): é a saída declarada da trava. */
export function pendenciaDaSuite(a: Pick<Atividade, 'pendencias'>): boolean {
  return (a.pendencias ?? []).some((p) => /su[ií]te/i.test(p.titulo ?? ''))
}

export function liberarPublicacao(ctx: ContextoDeAgentes): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  // Avaliação de 30/10 (C1): review sem suíte não libera — a medição precisa estar no plano (o techlead a roda antes de publicar).
  const suite = suiteDoReviewPendente(a, 'pendente-ou-ok', undefined, { repositorioSemSuite: ctx.repositorioSemSuite?.(a) })
  if (suite) return recusa(suite)
  // Achado [bloqueia]/[corrige] do review final sem destino (fase de correção ou pendência) não libera: depois daqui não há segundo
  // review, e o que ficou sem destino seria descoberto só na QA — em homologação, com republicação (o caso da quinta atividade).
  // `registrar_pendencias` e `achados_resolvidos` dão a baixa em `resolvido`; o que ficou sem ela está sem destino.
  const semDestino = (a.achadosDoFinal ?? []).filter((x) => !x.resolvido)
  const correcoesAbertas = a.fases.filter((f) => f.origem === 'review' && f.estado !== 'ok').length
  if (semDestino.length && !correcoesAbertas) {
    return recusa(
      `o review final deixou ${semDestino.length} achado(s) [bloqueia]/[corrige] sem destino — antes de liberar, cada um vira fase de correção (acrescentar_fase, origem review; o techlead a cumpre antes de publicar) ou pendência (registrar_pendencias, só o que está fora do escopo):\n${listaDosAchadosAbertos(semDestino)}`
    )
  }
  const r = ctx.atividades.liberarPublicacao()
  if (!r.ok) return recusa(r.mensagem)
  const avisoDaSuite = a.suiteDoReview?.estado === 'nao-declarada' ? '\n\n⚠ O veredito do review não trouxe a linha "Suíte: …" (não declarada): a liberação seguiu, mas o fechamento não tem prova de que a suíte rodou — se o revisor não a rodou, acrescente uma fase de medição.' : ''
  // 16/11 (rodada 6, item 1): a mensagem diz o próximo passo REAL — a fumaça gravada da mesma árvore vale, e a sessão nova do techlead a conhece.
  const proximo = a.qa?.exigida === true ? `\n\nPróximo passo do techlead: ${proximoPassoDaEntrega(ctx, ctx.atividades.obterAtiva() ?? a)}` : ''
  // 16/11 (rodada 9, item 4): o próximo passo é a ÚLTIMA linha do texto.
  return sucesso(`${r.mensagem}${avisoDaSuite}\n\nA bola passou: a sessão agora é do techlead — não rode mais nada por aqui.${proximo}`)
}

// ---------------------------------------------------------------------------------------------------------------------
// Avaliação de 30/10 (C6, Arquiteta do fechamento): PROVA ANTES DE AFIRMAR. A conclusão da sexta atividade da REIN disse que o md5 da
// `app` estava "conferido" sem prova nenhuma na pasta. A conferência de impressão digital deixa rastro: a fase de ambiente com "igual
// nos dois lados" (BR, `ponte/ambiente.mjs`) ou a prova `provas/publicacao-*` de `publicar_no_ambiente`. Sem rastro, "conferido" não entra.
// ---------------------------------------------------------------------------------------------------------------------

const TERMO_DE_IMPRESSAO = '(?:md5(?:sum)?|impress[ãa]o digital|hash|checksum|sha-?\\d*)'
const AFIRMA_CONFERENCIA = new RegExp(
  `\\b(?:conferi(?:d[oa]s?|mos)?|confirmad[oa]s?|validad[oa]s?|verificad[oa]s?|bate(?:u|m|ndo)?)\\b[^.;\\n]{0,80}\\b${TERMO_DE_IMPRESSAO}\\b|\\b${TERMO_DE_IMPRESSAO}\\b[^.;\\n]{0,80}\\b(?:conferi(?:d[oa]s?|mos)?|confirmad[oa]s?|validad[oa]s?|verificad[oa]s?|bate(?:u|m|ndo)?|igua(?:l|is))\\b`,
  'i'
)
// 29/11/2026: "nenhum md5 foi conferido" (a Arquiteta dizendo que NÃO houve publicação) era lido como afirmação e recusava a conclusão: a negação por
// "nenhum/nenhuma/nada/nem" entra na lista, na mesma frase da conferência.
const NEGA_CONFERENCIA =
  /n[ãa]o\s+(?:foi\s+|foram\s+|est[áa]\s+|ficou\s+)?(?:conferid|confirmad|validad|verificad|bate)|sem\s+(?:conferir|confirmar|validar|conferência)|n[ãa]o\s+conferi|n[ãa]o\s+bate|\b(?:nenhuma?|nada|nem)\b[^.:;!?\n]{0,40}?(?:conferid|confirmad|validad|verificad)/i

/** O trecho que afirma a conferência (sem a negação por perto), ou `null`. */
export function afirmacaoDeConferenciaDeImpressao(texto: string): string | null {
  const m = AFIRMA_CONFERENCIA.exec(texto ?? '')
  if (!m) return null
  const inicio = Math.max(0, m.index - 40)
  const janela = texto.slice(inicio, m.index + m[0].length + 20)
  if (NEGA_CONFERENCIA.test(janela)) return null
  return m[0].trim()
}

/** A atividade tem rastro de conferência de impressão digital? (fase de ambiente "igual nos dois lados" ou `provas/publicacao-*`.) */
export function temProvaDeImpressaoDigital(a: Pick<Atividade, 'pasta' | 'fases'>): boolean {
  if (a.fases.some((f) => f.tipo === 'ambiente' && /igual nos dois lados/i.test(f.evidencia ?? ''))) return true
  try {
    const provas = join(a.pasta, 'provas')
    return existsSync(provas) && readdirSync(provas).some((n) => n.startsWith('publicacao-'))
  } catch {
    return false
  }
}

/** A recusa de `concluir_atividade` quando algum dos textos afirma md5/impressão digital conferida e a atividade não tem a prova; `null` quando passa. */
export function recusaDeConferenciaSemProva(textos: Readonly<Record<string, string | undefined>>, a: Pick<Atividade, 'pasta' | 'fases'>): string | null {
  for (const [campo, texto] of Object.entries(textos)) {
    const trecho = afirmacaoDeConferenciaDeImpressao(texto ?? '')
    if (!trecho) continue
    if (temProvaDeImpressaoDigital(a)) return null
    return (
      `"${campo}" afirma conferência de impressão digital/md5 ("${trecho.slice(0, 120)}") e esta atividade não tem a prova: nenhuma fase de ambiente com "igual nos dois lados" (o envio com impressão digital de enviar_ao_ambiente/publicar_no_ambiente) e nenhuma provas/publicacao-*. ` +
      'Diga "não conferido" (em nao_confirmado) ou rode a conferência antes — publicar_no_ambiente com conferir, ou consultar_ambiente com o md5sum dos dois lados gravado em provas/ — e conclua depois (avaliação de 30/10, C6: a sexta atividade da REIN concluiu com "md5 conferido" sem prova).'
    )
  }
  return null
}

// ---------------------------------------------------------------------------------------------------------------------
// O que revisar_mudanca e concluir_atividade conferem
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A síntese do 2º review final só vale se NENHUMA fase mudou desde o último final. O defeito que isto corrige (PLANO-G29
 * §0.5): a síntese era decidida pela fila do revisor de fundo, que está desligada (REVIEW_POR_FASE = false) — lista vazia, e
 * `[].every(...)` é `true`, então o 2º final da mesma atividade virava "síntese" sem leitura nenhuma, inclusive depois de
 * `reabrir_fase` e de uma fase de correção do próprio review. Aqui a medida é a das FASES, que o `atividade.json` guarda:
 *  - fase acrescentada depois do último final (`acrescentadaEm`);
 *  - fase reaberta depois dele (`reaberturas[].em`), ou o carimbo `reviewFinalInvalidado` que a reabertura grava;
 *  - fase que não está ok (`estado`): trabalho em andamento, o código não é o que o final viu.
 * `tentativa` e `ok` entram por estas: uma fase refeita só existe porque foi reaberta ou acrescentada. (`concluidaEm` é "HH:MM",
 * sem data, e por isso não serve de relógio.)
 */
export function fasesMudaramDesdeOUltimoFinal(
  a: Pick<Atividade, 'fases' | 'ultimoReviewFinalEm' | 'reviewFinalInvalidado'>
): { mudou: boolean; motivo: string } {
  const final = a.ultimoReviewFinalEm
  if (!final) return { mudou: true, motivo: 'ainda não houve review final' }
  if (a.reviewFinalInvalidado)
    return {
      mudou: true,
      motivo: `a fase ${a.reviewFinalInvalidado.fase} foi reaberta ou acrescentada depois do final`
    }
  for (const f of a.fases) {
    if (f.estado !== 'ok')
      return {
        mudou: true,
        motivo: `a fase ${f.numero} ("${f.nome}") está ${f.estado === 'em-curso' ? 'em curso' : 'pendente'}`
      }
    if (f.acrescentadaEm && f.acrescentadaEm > final)
      return {
        mudou: true,
        motivo: `a fase ${f.numero} ("${f.nome}") foi acrescentada depois do último final`
      }
    if (f.reaberturas?.some((r) => r.em > final))
      return {
        mudou: true,
        motivo: `a fase ${f.numero} ("${f.nome}") foi reaberta depois do último final`
      }
  }
  return { mudou: false, motivo: 'nenhuma fase mudou desde o último final' }
}

/** O pedido ao revisor, quando a QA já provou: o `qa.json` resumido e a instrução de não repetir. `''` quando não há QA. */
export function blocoDaQaNoReview(
  qa: {
    rodada: number
    veredito: string
    criterios: Array<{
      id: string
      resultado: string
      prova?: string
      como?: string
      oQueVi?: string
      esperava?: string
      porque?: string
    }>
    notas: Array<{ nivel: string; oQue: string; onde: string }>
  } | null
): string {
  if (!qa) return ''
  const linhas = qa.criterios.map((c) => {
    if (c.resultado === 'passou')
      return `- ${c.id}: passou — ${c.como ?? 'sem descrição'}${c.prova ? ` (prova: \`${c.prova}\`)` : ''}`
    if (c.resultado === 'falhou')
      return `- ${c.id}: FALHOU na rodada — viu "${c.oQueVi ?? '?'}", esperava "${c.esperava ?? '?'}"`
    return `- ${c.id}: não testável pela interface — ${c.porque ?? '(sem motivo)'}`
  })
  return [
    `**A QA já provou** (rodada ${qa.rodada}, veredito ${qa.veredito}; \`qa.json\` e \`QA.md\` na pasta da atividade): não repita a prova de tela nem de API — ela foi feita pela interface, com a prova em \`provas/\`. Julgue o DIFF e o código, e use a lista abaixo para saber o que NÃO precisa conferir de novo.`,
    ...linhas,
    ...(qa.notas.length
      ? [
          '',
          'Notas da QA fora dos critérios:',
          ...qa.notas.map((n) => `- [${n.nivel}] ${n.oQue}${n.onde ? ` (${n.onde})` : ''}`)
        ]
      : [])
  ].join('\n')
}

/** Os achados [bloqueia]/[corrige] da FILA (techlead, QA, review) que ainda não têm destino: o `concluir_atividade` os cobra. */
export function achadosDaFilaSemDestino(
  pasta: string
): Array<{ id: string; nivel: string; oQue: string; onde: string }> {
  return listarAchados(pasta, { soAbertos: true })
    .filter((x) => x.nivel === 'bloqueia' || x.nivel === 'corrige')
    .map((x) => ({ id: x.id, nivel: x.nivel, oQue: x.oQue, onde: x.onde }))
}

/** As pendências para o boletim e o aviso de conclusão (uma linha cada). `''` quando não há nenhuma. */
export function textoDasPendencias(pendencias: readonly Pendencia[]): string {
  if (!pendencias.length) return ''
  return pendencias
    .map(
      (p) =>
        `- ${p.id} [${p.nivel}] ${p.titulo} — ${p.motivo}${p.subAtividade ? ` (atividade registrada: ${p.subAtividade})` : ''}`
    )
    .join('\n')
}

// ---------------------------------------------------------------------------------------------------------------------
// documentar (G.29 melhorias por agente, bloco 1b — decisão 9 do Jean, 27/10 à noite)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Documentação não é de techlead nem de dev: README, `docs/`, `.IA`, ADR nunca geram fase. A base da verdade é do agente de documentação
 * que roda no `concluir_atividade` (`documentacaoDaVerdade.ts`); `documentar` ficou como exceção, para corrigir um documento depois
 * que o Jean devolveu o merge apontando erro nele. Na atividade
 * "Arquivar tarefas" (27/10) a fase 12 "README" ficou presa — a guarda recusou prosa numa fase `so_comentario`, duas triagens e 15
 * minutos depois ninguém fechava — por um problema que uma sessão de documentação resolve em segundos, sem fase. `documentar` é essa
 * sessão: um subagente próprio da Arquiteta, com o envelope só de documentação (`envelope.ts`, `papel: 'documentacao'`), que
 * grava `documentacoes` na atividade em vez de abrir fase. A orquestração (rodar o subagente, medir o diff, somar o custo) é de
 * `arquiteta.ts`, que tem o `rodarExecutor`; aqui moram o esquema, a validação e o pedido.
 */
export const ESQUEMA_DOCUMENTAR = {
  arquivos: z
    .array(z.string())
    .describe(
      `Os documentos a escrever ou corrigir, de 1 a ${TETOS_DA_DOCUMENTACAO.arquivos}, relativos ao repositório. SÓ documentação: .md, .markdown, .txt, .rst, docs/ sem código, .IA/, CLAUDE.md, AGENTS.md.`
    ),
  instrucao: z
    .string()
    .describe(
      `O QUE escrever em cada arquivo e de onde tirar o fato (arquivo:linha), até ${TETOS_DA_DOCUMENTACAO.instrucao} caracteres. O subagente não vê o seu raciocínio.`
    ),
  motivo: z
    .string()
    .describe(`O que o review, o teste ou a decisão mostrou que precisa estar escrito, até ${TETOS_DA_DOCUMENTACAO.motivo} caracteres. Fica em atividade.json (documentacoes).`),
  base: z
    .enum(['verdade', 'conhecimento'])
    .optional()
    .describe('verdade (docs/ fora da .IA, README: só entra com o ok do Jean no merge). "conhecimento" (docs/.IA, CLAUDE.md, AGENTS.md) é RECUSADA aqui: a .IA é do documentador de fundo, depois do merge — escreva o que ele precisa saber em `para_documentar` de concluir_atividade.'),
  repositorio: z.string().optional().describe('Em projeto com vários repositórios: onde os arquivos moram ("projeto" é a pasta-raiz, sem git). Em projeto de uma pasta só, omita.')
}

export type ArgsDeDocumentar = { arquivos: string[]; instrucao: string; motivo: string; base?: BaseDaDocumentacao; repositorio?: string }

/** As recusas reparadoras de `documentar`: os arquivos (só documentação, de 1 a 10, relativos), os tetos de instrução e motivo, a base. */
export function validarDocumentar(
  ctx: Pick<ContextoDeAgentes, 'validarTetos'>,
  args: ArgsDeDocumentar
): { ok: true; base: BaseDaDocumentacao } | { ok: false; texto: string } {
  const arquivos = (args.arquivos ?? []).map((a) => String(a).trim()).filter(Boolean)
  const dosArquivos = problemaDosArquivosDeDocumentacao(arquivos, args.base)
  if (dosArquivos.problema) return { ok: false, texto: dosArquivos.problema }
  // FLUXO-V3 F4 (30/10, docs/FLUXO-V3.md §4): a base de CONHECIMENTO saiu do fechamento. Na quinta atividade da REIN os dois
  // fechamentos gastaram 38 min de Opus escrevendo .IA enquanto o merge esperava; agora a .IA é do documentador de fundo
  // (`ponte/documentador.mjs`), que roda depois do merge a partir do `para-documentar.md` da atividade. Aqui só fica a base
  // da verdade (ADR, docs/produto…), que precisa do ok do Jean no merge. A recusa vale pela base dita E pelo arquivo: um
  // CLAUDE.md no meio de uma chamada "verdade" iria para a sessão do mesmo jeito.
  const daBaseDeConhecimento = arquivos.filter(ehDaBaseDeConhecimento)
  if (dosArquivos.base === 'conhecimento' || daBaseDeConhecimento.length) {
    return {
      ok: false,
      texto:
        `a .IA é do documentador de fundo, depois do merge: escreva o que ele precisa saber em \`para_documentar\` de concluir_atividade` +
        (daBaseDeConhecimento.length ? ` (${daBaseDeConhecimento.map((a) => `\`${a}\``).join(', ')} é da base de conhecimento). ` : '. ') +
        'documentar continua só para a base da VERDADE (ADR, docs/ fora da .IA, README), que passa pelo ok do Jean no merge.'
    }
  }
  const tetos = ctx.validarTetos(
    { instrucao: args.instrucao, motivo: args.motivo },
    {
      instrucao: [
        10,
        TETOS_DA_DOCUMENTACAO.instrucao,
        'curta demais — diga o QUE escrever em cada arquivo e de onde tirar o fato.',
        'a instrução é o QUE escrever e de onde tirar o fato, não uma explicação — corte para o essencial; o porquê vai em "motivo".'
      ],
      motivo: [
        10,
        TETOS_DA_DOCUMENTACAO.motivo,
        'diga o que o review, o teste ou a decisão mostrou que precisa estar escrito — não é "nada" nem uma palavra só.',
        'resuma em uma ou duas frases o que mostrou a necessidade; o detalhe está no REVIEW.md.'
      ]
    }
  )
  if (tetos) return { ok: false, texto: tetos }
  return { ok: true, base: dosArquivos.base }
}

// 29/11/2026: `linhasDoPedidoRecebido` mora em `estado.ts` (a régua da SPEC também a lê); fica reexportada aqui para quem já importava deste módulo.
export { linhasDoPedidoRecebido }

/** O teto do trecho "Documentação" do pedido que vai ao subagente (o pedido inteiro passa de 6 mil caracteres). */
export const TETO_DA_DOCUMENTACAO_DITADA = 2000

/**
 * O trecho "Documentação…" que o Jean escreveu no PEDIDO da atividade (o `# Pedido recebido` do `historico.md`, citado com `> `),
 * ou `null` quando o pedido não tem um.
 *
 * 12/11 (7.6b da REIN): o pedido ditava a frase do PUT ("desde o 576b55f93 o Ctrl-e recusa CPF inválido e nome vazio, mas o CNPJ
 * inválido só gera aviso") e a instrução da Arquiteta ao subagente resumiu e perdeu a frase: o merge levou à base da verdade
 * "o Ctrl-e grava sem conferir o formato (CPF/CNPJ…)", falso desde aquele commit. O trecho vai ao subagente como está.
 * O trecho começa na linha "Documentação…:" (com ou sem negrito) e vai até a próxima linha de rótulo ("Testes:", "Fora desta
 * atividade:"…) ou o fim do pedido.
 */
export function documentacaoDitadaNoPedido(historico: string): string | null {
  const linhas = linhasDoPedidoRecebido(historico)
  const rotulo = (l: string): boolean => /^\s*(?:\*\*)?[A-ZÁÉÍÓÚÂÊÔÃÕÇ][^.:\n*]{0,70}(?:\*\*)?:(?:\*\*)?(\s|$)/.test(l)
  const comeco = linhas.findIndex((l) => /^\s*(?:\*\*)?Documenta[çc][ãa]o\b/i.test(l) && rotulo(l))
  if (comeco < 0) return null
  const trecho: string[] = [linhas[comeco]!]
  for (const l of linhas.slice(comeco + 1)) {
    if (rotulo(l)) break
    trecho.push(l)
  }
  const texto = trecho.join('\n').trim()
  if (!texto) return null
  return texto.length > TETO_DA_DOCUMENTACAO_DITADA ? `${texto.slice(0, TETO_DA_DOCUMENTACAO_DITADA)}…` : texto
}

/** O pedido ao subagente de documentação: o que escrever, onde, o porquê e as regras de casa (padrao-ia). */
export function pedidoDaDocumentacao(args: ArgsDeDocumentar, base: BaseDaDocumentacao, ditado?: string | null): string {
  return [
    '# Documentação pedida pela arquiteta',
    '',
    `**Arquivos (só estes; crie os que não existem):** ${args.arquivos.map((a) => `\`${a.trim()}\``).join(', ')}`,
    `**Base:** ${base === 'verdade' ? 'da verdade (docs/ fora da .IA, README) — só entra com o ok de uma pessoa no merge' : 'de conhecimento (docs/.IA, CLAUDE.md, AGENTS.md)'}`,
    '',
    '## O que escrever',
    '',
    args.instrucao.trim(),
    '',
    '## Por que',
    '',
    args.motivo.trim(),
    '',
    ...(ditado
      ? [
          '## O que o Jean ditou no pedido da atividade',
          '',
          'Onde este trecho fala de um dos arquivos acima, ele vale como está: use a frase dele, sem resumir nem trocar o sentido. Se o código de hoje desmente uma frase, não a escreva e diga no resumo qual e por quê.',
          '',
          ditado.split('\n').map((l) => `> ${l}`).join('\n'),
          ''
        ]
      : []),
    '## Regras',
    '',
    '- Escreva com Write/Edit, só nos arquivos acima. Outro arquivo, código e comando que muda estado (commit, push, instalação) são recusados: o commit é da arquiteta.',
    '- Cada fato num lugar só; nada de diário da atividade, inventário do código nem relatório de review. Comente o PORQUÊ, não o que o código já diz.',
    // 17/11 (REIN): "acrescente a linha" levou o escritor a pôr uma linha solta "Superada em parte por…" sob `Status: aceita`; o envelope recusou (era corpo).
    '- Decisão aceita (ADR existente) não se edita: crie uma nova e, na antiga, TROQUE a linha `Status: aceita` por `Status: superada por <nova>.md` (ou `Status: superada em parte por <nova>.md — <o trecho que caiu>`). Uma linha `Status:` por arquivo; o corpo não muda. Se o envelope recusar, diga no resumo, sem tentar outro caminho.',
    '- Confira cada fato que escrever no código ou nos testes (leitura). O que não conseguir confirmar, não escreva: diga no resumo.',
    // 12/11 (7.7b da REIN): a ADR prometeu "fora do ar é 503, nunca CEP não encontrado", portado do documento antigo; o contrato do
    // provedor (README da api/v1 do Ctrle) dizia que a falha dos Correios também chega como 404. O Jean devolveu o merge.
    '- Integração com sistema externo (integracoes/, ADR de integração): leia ANTES o contrato do provedor — o README ou a documentação da rota que o código chama, inclusive os avisos para quem chama — e não escreva promessa ("sempre", "nunca", "só") que ele não garanta. Texto copiado de um documento antigo que esta atividade substituiu vale como rascunho, não como fato.',
    '- Termine com um resumo curto: arquivo por arquivo, o que escreveu e o que deixou de fora.'
  ].join('\n')
}

// ---------------------------------------------------------------------------------------------------------------------
// FLUXO-V3 F4 (30/10) — o que o fechamento deixa para o documentador de fundo: `observacoes/para-documentar.md`
// ---------------------------------------------------------------------------------------------------------------------

/** O teto de `para_documentar` em `concluir_atividade`: decisões, armadilhas, contratos e comandos novos — não a história. */
export const TETO_PARA_DOCUMENTAR = 3000

/** O nome do arquivo, um lugar só: `concluir_atividade` o grava e `ponte/documentador.mjs` o lê. */
export const ARQUIVO_PARA_DOCUMENTAR = 'para-documentar.md'

/** A seção do `para-documentar.md` com o campo `documentacao` de concluir_atividade. O mesmo texto está em `ponte/documentador.mjs` (`TITULO_DA_NOTA_DA_VERDADE`), que roda solto. */
export const TITULO_DA_NOTA_DA_VERDADE = '## Nota da Arquiteta para a base da verdade'

/**
 * 15/12 (Reforma Tributária): o campo `documentacao` é onde a Arquiteta diz o que vira documento da base da verdade, e ele só ia ao agente de
 * ANTES do merge. No projeto em que a verdade mora dentro da `.IA` (`docs/.IA/verdade/`) esse agente não roda, e a nota não chegava a quem
 * escreve (22619: "Base da verdade do Ctrle. Vale registrar: ..."). "nada — porque X" é a resposta padrão e não é nota: devolve vazio. Pura.
 */
export function notaParaABaseDaVerdade(documentacao: string | undefined): string {
  const t = (documentacao ?? '').trim()
  return !t || /^nada\b/i.test(t) ? '' : t
}

/** Um repositório tocado pela atividade, como o documentador de fundo precisa: onde ele está, em que base commitar, se pode escrever. */
export type RepositorioParaDocumentar = { nome: string; pasta: string; base?: string; somenteLeitura?: boolean; escritaSoEm?: readonly string[] }

/**
 * O texto de `observacoes/para-documentar.md`. A parte MECÂNICA (slug, título, data, repositórios com pasta e base, fases ok com os
 * arquivos tocados) vai num bloco ```json que o documentador lê como dado — mesmo molde da ficha de acessos (`acessos.ts`: markdown
 * para gente, um bloco json para a máquina). As notas da Arquiteta vêm depois, em prosa; sem notas fica dito, e o documentador
 * só tem a lista de arquivos tocados (ele não vê o diff). Pura: quem grava é o handler de `concluir_atividade` (`arquiteta.ts`).
 */
export function textoParaDocumentar(dados: {
  slug: string
  titulo: string
  data: string
  repositorios: readonly RepositorioParaDocumentar[]
  fases: ReadonlyArray<{ numero: number; nome: string; estado: string; repositorio?: string; arquivosTocados?: readonly string[] }>
  notas?: string
  /** O campo `documentacao` de concluir_atividade, já sem o "nada" (`notaParaABaseDaVerdade`). Vai em seção própria, depois das notas. */
  notaDaVerdade?: string
  /**
   * O resultado da leitura do card do Azure no fecho (`agentes/cardDoFecho.ts`; ausente = a leitura nem rodou). Vira o campo `card` do bloco
   * JSON e a seção `## Card do Azure`, ANTES das notas: `notasDoParaDocumentar` (`ponte/documentador.mjs`) pega tudo entre as notas e o JSON, e o
   * card não é nota da Arquiteta.
   */
  card?: EstadoDoCard | null
}): string {
  const fasesOk = dados.fases.filter((f) => f.estado === 'ok').map((f) => ({ numero: f.numero, nome: f.nome, ...(f.repositorio ? { repositorio: f.repositorio } : {}), arquivosTocados: [...(f.arquivosTocados ?? [])] }))
  const mecanico = {
    slug: dados.slug,
    titulo: dados.titulo,
    data: dados.data,
    repositorios: dados.repositorios.map((r) => ({ nome: r.nome, pasta: r.pasta, ...(r.base ? { base: r.base } : {}), ...(r.somenteLeitura ? { somenteLeitura: true } : {}), ...(r.escritaSoEm?.length ? { escritaSoEm: [...r.escritaSoEm] } : {}) })),
    fases: fasesOk,
    ...(dados.card ? { card: cardParaOJson(dados.card) } : {})
  }
  const notas = (dados.notas ?? '').trim()
  return [
    `# Para documentar — ${dados.titulo}`,
    '',
    `Atividade \`${dados.slug}\`, concluída em ${dados.data}. Quem lê isto é o documentador de fundo (\`ponte/documentador.mjs\`), depois do merge: ele atualiza a base de conhecimento (\`docs/.IA\`, \`CLAUDE.md\`) de cada repositório tocado e commita só isso.`,
    '',
    '## Repositórios tocados',
    '',
    ...(dados.repositorios.length
      ? dados.repositorios.map((r) => `- \`${r.nome}\` — pasta \`${r.pasta}\`${r.base ? ` — base \`${r.base}\`` : ' — base desconhecida'}${r.somenteLeitura ? ' — só leitura (nada se documenta nele)' : ''}`)
      : ['- (nenhum repositório com branch ou fase tocando arquivo)']),
    '',
    '## Fases concluídas e o que tocaram',
    '',
    ...(fasesOk.length
      ? fasesOk.map((f) => `- ${f.numero}. ${f.nome}${f.repositorio ? ` (${f.repositorio})` : ''}: ${f.arquivosTocados.length ? f.arquivosTocados.map((x) => `\`${x}\``).join(', ') : '(sem arquivos medidos)'}`)
      : ['- (nenhuma fase ok)']),
    '',
    ...(dados.card ? [secaoDoCard(dados.card)] : []),
    '## Notas da Arquiteta',
    '',
    notas || '(a Arquiteta não deixou notas)',
    '',
    // O documentador de fundo separa esta seção das notas e só a usa no repositório em que a base da verdade é dele (`<.IA>/verdade/`).
    ...((dados.notaDaVerdade ?? '').trim() ? [TITULO_DA_NOTA_DA_VERDADE, '', (dados.notaDaVerdade ?? '').trim(), ''] : []),
    '```json',
    JSON.stringify(mecanico, null, 2),
    '```',
    ''
  ].join('\n')
}

// ---------------------------------------------------------------------------------------------------------------------
// PENDENCIAS-V2 item 16 — o revisor roda só as áreas tocadas do mapa de testes
// ---------------------------------------------------------------------------------------------------------------------

/** Uma área do `mapaDeTestes` do `ambientes.json` que casou com arquivos tocados: o nome, os argumentos (`--filter=Cliente`) e por quê. */
export type AreaDoMapa = { area: string; argumentos: string; porque: string[] }

/** Sem acento, sem caixa, barras normalizadas: o que se compara no casamento área × arquivo (F: `Os` ↔ `app/Services/Os/`). */
const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
const normalizarCaminho = (s: string): string => semAcento(s).replace(/\\/g, '/').replace(/^\.\//, '')

/** Os tokens de CAMINHO de uma área: os argumentos com barra (`src/componentes/os`, `tests/Feature/Cliente`), sem flag e sem o `--` solto. */
function caminhosDaArea(argumentos: string): string[] {
  const tokens = new Set<string>()
  for (const parte of argumentos.split(/\s+/)) {
    const semFlag = parte.replace(/^--?[\w-]+=/, '').replace(/^--?[\w-]*$/, '').replace(/^["']|["']$/g, '')
    if (!semFlag || !/[\\/]/.test(semFlag)) continue
    tokens.add(normalizarCaminho(semFlag).replace(/\/+$/, ''))
  }
  return [...tokens]
}

/** Os tokens de FILTRO de uma área (`--filter=Cliente` → `cliente`, `--testsuite=Arquitetura` → `arquitetura`): casam contra o nome do arquivo e os segmentos. */
function filtrosDaArea(argumentos: string): string[] {
  const tokens = new Set<string>()
  for (const parte of argumentos.split(/\s+/)) {
    const m = /^--?[\w-]+=(.+)$/.exec(parte)
    if (!m) continue
    const valor = semAcento(m[1].replace(/^["']|["']$/g, ''))
    if (valor.length >= 2 && !/[\\/]/.test(valor) && !/^(test|tests|suite|all|unit|feature)$/.test(valor)) tokens.add(valor)
  }
  return [...tokens]
}

/**
 * F (rodada 0 da REIN, 28/10): o `ambientes.json` da REIN TEM `mapaDeTestes` por área (Web `os: -- src/composables/os src/componentes/os`;
 * Api `os: --filter=Os`), e o casamento falhou — a área se chamava `os` (2 letras, abaixo do mínimo de 3 de antes) e o filtro `Os`
 * não tinha caminho, enquanto os arquivos moravam em `app/Services/Os/`. Agora o NOME DA ÁREA casa contra cada SEGMENTO do
 * caminho dos arquivos tocados (sem acento, sem caixa: `os` ↔ `app/Services/Os/`, `src/componentes/os/`), o valor do filtro casa
 * contra os segmentos e o nome do arquivo sem extensão (`cliente` ↔ `ClienteController`), e o caminho do argumento casa por prefixo
 * ou pedaço (`src/telas` ↔ `src/telas/Sobre.vue`). Área que não casa com nada fica de fora. `porque` diz por qual regra cada arquivo casou.
 */
/**
 * 16/11 (rodada 8 da REIN, item 9): os PEDAÇOS do nome do arquivo, sem extensão, em camelCase ou separados por `-`, `_` ou `.` (`OsResource.php` → os, resource;
 * `osDaSemana.php` → os, da, semana; `custos.php` → custos). A área `os` (`--filter=Os`) nunca casava com `OsResource.php`: o nome da área só casava com pasta, e o
 * filtro só com o nome inteiro de 3 letras ou mais.
 */
export function pedacosDoNomeDoArquivo(caminho: string): string[] {
  const base = (caminho.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? '').replace(/\.[^.]+$/, '')
  return base
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s\-_.]+/)
    .map(semAcento)
    .filter(Boolean)
}

export function areasDoMapaParaArquivos(mapa: Readonly<Record<string, string>>, arquivos: readonly string[]): AreaDoMapa[] {
  const normalizados = arquivos.map(normalizarCaminho).filter(Boolean)
  // os pedaços saem do nome ORIGINAL (a caixa é o que separa o camelCase); a chave é o caminho normalizado
  const pedacosPorArquivo = new Map(arquivos.map((a) => [normalizarCaminho(a), pedacosDoNomeDoArquivo(a)] as const))
  const saida: AreaDoMapa[] = []
  for (const [area, argumentos] of Object.entries(mapa)) {
    if (typeof argumentos !== 'string') continue
    const nome = semAcento(area)
    const porque: string[] = []
    const marcar = (arq: string) => {
      if (!porque.includes(arq)) porque.push(arq)
    }
    for (const arq of normalizados) {
      const segmentos = arq.split('/').filter(Boolean)
      const pasta = segmentos.slice(0, -1)
      const nomeDoArquivo = (segmentos.at(-1) ?? '').replace(/\.[^.]+$/, '')
      const pedacos = pedacosPorArquivo.get(arq) ?? []
      // 1) o nome da área contra cada segmento de PASTA ou contra um PEDAÇO do nome do arquivo (16/11, rodada 8, item 9: `OsResource.php` casa com `os`;
      // só por igualdade de pedaço, nunca por substring: `custos.php` não casa).
      if (nome.length >= 2 && (pasta.includes(nome) || pedacos.includes(nome))) marcar(arq)
      // 2) o valor do filtro contra os segmentos e o nome do arquivo sem extensão (`cliente` ↔ `clientecontroller`).
      for (const filtro of filtrosDaArea(argumentos)) {
        if (pasta.includes(filtro) || pedacos.includes(filtro) || (filtro.length >= 3 && nomeDoArquivo.includes(filtro))) marcar(arq)
      }
      // 3) o caminho do argumento, por prefixo ou pedaço.
      for (const caminho of caminhosDaArea(argumentos)) {
        if (arq.startsWith(`${caminho}/`) || arq === caminho || arq.includes(`/${caminho}/`)) marcar(arq)
      }
    }
    if (porque.length) saida.push({ area, argumentos, porque: porque.slice(0, 4) })
  }
  return saida
}

/**
 * O plano pediu a suíte inteira, COM MOTIVO? F (rodada 0): o pedido ao revisor saiu "suíte inteira (o plano pediu: …filtros…)" nos três
 * repositórios porque o escopo citava a expressão de passagem ("a suíte inteira só se…", "sem rodar a suíte inteira"). Agora só conta a
 * frase afirmativa — não precedida de negação ("não", "sem", "nunca", "em vez de", "só quando/se", "nada de") no mesmo trecho — e seguida
 * de um motivo ("porque", "pois", "já que", "motivo", ":" ou "—").
 */
export const planoPedeSuiteInteira = (escopoDeTeste: string | undefined): boolean => {
  const texto = escopoDeTeste ?? ''
  const re = /\bsu[ií]te\s+(?:inteira|completa|toda)\b|\btoda\s+a\s+su[ií]te\b/gi
  for (const m of texto.matchAll(re)) {
    const antes = texto.slice(Math.max(0, m.index! - 40), m.index!)
    const depois = texto.slice(m.index! + m[0].length, m.index! + m[0].length + 80)
    if (/\b(n[aã]o|sem|nunca|nada\s+de|em\s+vez\s+d[aeo]|s[oó]\s+(?:quando|se)|exceto)\b[^.;]*$/i.test(antes)) continue
    if (/^\s*(?:s[oó]\s+(?:quando|se)\b|n[aã]o\b)/i.test(depois)) continue
    if (/\b(porque|pois|j[aá]\s+que|motivo|por\s+causa|uma\s+vez\s+que)\b|^[\s,]*[:—-]/i.test(depois)) return true
  }
  return false
}

/**
 * F: os filtros que o `escopo_de_teste` do plano cita (`--filter=OsPendencia`, `--testsuite=Arquitetura`, caminhos como `src/componentes/os`,
 * arquivos de teste `*.spec.ts`/`*Test.php`). Com `repositorio`, só o trecho do texto que cita o nome dele ("Api: …; Web: …"); se o
 * texto não separa por repositório, todos valem para todos. É o que o revisor roda quando o mapa não casou — em vez da suíte inteira.
 */
export function filtrosDoEscopoDeTeste(escopoDeTeste: string | undefined, repositorio?: string): string[] {
  const texto = (escopoDeTeste ?? '').replace(/[`"']/g, ' ')
  if (!texto.trim()) return []
  let trecho = texto
  if (repositorio) {
    // "Api: --filter=X; Web: src/y" → o pedaço depois de "Api" até o próximo nome de repositório seguido de ":" ou "—".
    const re = new RegExp(`(^|[\\s;.(])${repositorio.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:—-]`, 'i')
    const m = re.exec(texto)
    if (m) {
      const inicio = m.index + m[0].length
      const resto = texto.slice(inicio)
      const fim = /(?:^|[\s;.(])[A-Z][\w-]{1,30}\s*[:—]/.exec(resto)
      trecho = fim ? resto.slice(0, fim.index) : resto
    } else if (/(^|[\s;.(])[A-Z][\w-]{1,30}\s*[:—]/.test(texto)) {
      // O texto separa por repositório e este não é citado: nada dele.
      return []
    }
  }
  const filtros = new Set<string>()
  for (const m of trecho.matchAll(/--?[\w-]+=\S+/g)) filtros.add(m[0].replace(/[.,;:)]+$/, ''))
  for (const m of trecho.matchAll(/(?:^|[\s(,])((?:[\w.-]+\/)+[\w.*-]*)/g)) filtros.add(m[1].replace(/[.,;:)]+$/, ''))
  for (const m of trecho.matchAll(/(?:^|[\s(,])([\w-]+(?:\.spec|\.test|Test)\.[a-z]+)/g)) filtros.add(m[1])
  return [...filtros]
}

/** O escopo de teste cita a suíte inteira de forma afirmativa (sem exigir motivo, ao contrário de `planoPedeSuiteInteira`)? */
export const mencionaSuiteInteira = (escopo: string | undefined): boolean => {
  const texto = escopo ?? ''
  for (const m of texto.matchAll(/\bsu[ií]te\s+(?:inteira|completa|toda)\b|\btoda\s+a\s+su[ií]te\b/gi)) {
    const antes = texto.slice(Math.max(0, m.index! - 40), m.index!)
    if (/\b(n[aã]o|sem|nunca|nada\s+de|em\s+vez\s+d[aeo]|s[oó]\s+(?:quando|se)|exceto)\b[^.;]*$/i.test(antes)) continue
    return true
  }
  return false
}

/**
 * O escopo de teste do plano SEM as frases que pedem a suíte inteira (16/11, rodada 9, item 1): quando a plataforma a mede em paralelo, o
 * revisor não a recebe como ordem; o resto (as áreas, os filtros) segue. Quebra por frase (ponto ou ponto e vírgula seguido de espaço).
 */
export function escopoSemASuiteInteira(escopo: string | undefined): string | undefined {
  if (!escopo) return escopo
  const sobra = escopo.split(/(?<=[.;])\s+/).filter((f) => !mencionaSuiteInteira(f))
  return sobra.join(' ').trim() || undefined
}

export type AreasPorRepositorio = { nome?: string; pasta?: string; areas: AreaDoMapa[]; semMapa: boolean; arquivos: string[] }

/**
 * O parágrafo do pedido ao revisor com o que ele RODA (item 16, refeito em F depois da rodada 0): por repositório, (1) as áreas do mapa
 * que casaram com os arquivos tocados — só elas, com os argumentos no fim do comando de teste; (2) sem área casada, os FILTROS que o
 * `escopo_de_teste` do plano cita (por repositório, se o texto os separa; senão todos); (3) suíte inteira só quando o plano a pediu com
 * motivo (`planoPedeSuiteInteira`), ou quando o repositório não tem mapa E o plano não tem filtro (dito). Cada linha da lista (a que o
 * REVIEW.md grava) diz QUAL REGRA VALEU.
 */
export function pedidoDeTestesPorArea(
  porRepositorio: readonly AreasPorRepositorio[],
  escopoDoPlano: string | undefined,
  /** Nomes dos repositórios (`''` = o projeto) cuja suíte inteira a plataforma já roda e mede em paralelo ao review. */
  suiteEmParalelo: readonly string[] = []
): { paragrafo: string; lista: string[]; rodaAlgo: boolean } {
  const paralelo = new Set(suiteEmParalelo)
  const medePelaPlataforma = (r: AreasPorRepositorio): boolean => paralelo.has(r.nome ?? '')
  const haParalelo = porRepositorio.some(medePelaPlataforma)
  // 16/11 (rodada 9 da REIN, item 1): com a suíte inteira medida pela plataforma, a frase do plano que a pede NÃO vai ao revisor como
  // ordem (ele a rodou por conta própria: 4 suítes em 2 processadores, review de 28 min). O resto do escopo (as áreas) segue.
  const escopoDeTeste = haParalelo ? escopoSemASuiteInteira(escopoDoPlano) : escopoDoPlano
  const planoPediuSuite = haParalelo && (planoPedeSuiteInteira(escopoDoPlano) || mencionaSuiteInteira(escopoDoPlano))
  const suiteInteira = planoPedeSuiteInteira(escopoDoPlano)
  const lista: string[] = []
  const partes: string[] = []
  for (const r of porRepositorio) {
    const prefixo = r.nome ? `${r.nome}: ` : ''
    const rotulo = r.nome ? `**${r.nome}**: ` : ''
    // 16/11 (rodada 10 da REIN, item 4): o repositório cuja suíte inteira a plataforma mede não recebe área do mapa nem filtro do plano:
    // o revisor leu os nove comandos do "O que rodar" e gastou 15 min repetindo o que a plataforma já tinha medido (só `--filter=Os` levou 493 s).
    if (medePelaPlataforma(r)) {
      lista.push(`${prefixo}suíte inteira medida pela plataforma em paralelo [regra: sem área do mapa nem filtro do plano; só o teste pontual de um trecho do diff]`)
      continue
    }
    if (suiteInteira && !medePelaPlataforma(r)) {
      lista.push(`${prefixo}suíte inteira [regra: o plano pediu a suíte inteira com motivo: ${(escopoDoPlano ?? '').slice(0, 120)}]`)
      if (haParalelo) partes.push(`${rotulo}a SUÍTE INTEIRA, porque o plano pediu no escopo de teste`)
      continue
    }
    if (r.areas.length) {
      lista.push(`${prefixo}${r.areas.map((a) => `${a.area} (\`${a.argumentos}\`)`).join(', ')} [regra: mapa de testes, área × arquivos tocados]`)
      partes.push(`${rotulo}${r.areas.map((a) => `área **${a.area}** → \`${a.argumentos}\` (toca ${a.porque.map((p) => `\`${p}\``).join(', ')})`).join('; ')}`)
      continue
    }
    const filtros = filtrosDoEscopoDeTeste(escopoDeTeste, r.nome)
    if (filtros.length) {
      const motivo = r.semMapa ? 'sem mapa de testes no ambientes.json' : `nenhuma área do mapa casou com os arquivos tocados (${r.arquivos.slice(0, 6).join(', ') || 'nenhum arquivo medido'})`
      lista.push(`${prefixo}${filtros.map((f) => `\`${f}\``).join(', ')} [regra: filtros do escopo_de_teste do plano — ${motivo}]`)
      partes.push(`${rotulo}${motivo} — rode SÓ o que o escopo de teste do plano pede: ${filtros.map((f) => `\`${f}\``).join(', ')} (no fim do comando de teste declarado); se o diff pede mais, isso é achado, não motivo para a suíte inteira`)
      continue
    }
    if (r.semMapa) {
      lista.push(`${prefixo}suíte inteira [regra: sem mapa de testes e sem filtro no escopo_de_teste do plano]`)
      partes.push(`${rotulo}sem mapa de testes no ambientes.json e sem filtro no escopo de teste do plano — rode a suíte inteira uma vez (em modo compacto, se o corredor tiver)`)
      continue
    }
    lista.push(`${prefixo}nenhuma área do mapa casou com os arquivos tocados (${r.arquivos.slice(0, 6).join(', ') || 'nenhum arquivo medido'}) e o plano não cita filtro: só o escopo_de_teste [regra: escopo do plano em prosa]`)
    partes.push(`${rotulo}nenhuma área do mapa de testes casa com os arquivos tocados (${r.arquivos.slice(0, 6).map((a) => `\`${a}\``).join(', ') || 'nenhum'}) — rode só o que o escopo de teste do plano pede; se o diff pede mais, isso é achado, não motivo para a suíte inteira`)
  }
  // O aviso vai ANTES do "O que rodar": o revisor lê de cima para baixo, e a ordem de rodar a suíte vinha do foco e do escopo.
  const aviso = haParalelo
    ? `**A suíte inteira JÁ está rodando pela plataforma — NÃO a rode.** Em ${porRepositorio.filter(medePelaPlataforma).map((r) => r.nome || 'o projeto').join(', ')} a plataforma mede a suíte inteira em paralelo a este review${planoPediuSuite ? ' (o plano pede a suíte inteira: a plataforma a está medindo, mesmo que o foco ou o plano a citem)' : ''}; o resultado, com os vermelhos pelo nome e os antigos aceitos à parte, chega à Arquiteta quando ela terminar (na nota do veredito, ou num aviso depois, se o review acabar antes dela; seu veredito não espera por ela). Nesses repositórios não há área do mapa nem filtro do plano a rodar: fica com você só o teste pontual de um trecho do diff de que duvidar (um arquivo, um teste). Na linha "Suíte: …" do fim, escreva "Suíte: não rodada (a plataforma mede a suíte inteira em paralelo)".\n\n`
    : ''
  const rodaAlgo = !(haParalelo && !partes.length)
  const paragrafo = aviso + (!rodaAlgo ? '' : suiteInteira && !haParalelo
    ? `**O que rodar:** a SUÍTE INTEIRA, porque o plano pediu no escopo de teste ("${(escopoDoPlano ?? '').slice(0, 200)}") — uma vez, em modo compacto se o corredor tiver.`
    : `**O que rodar (só isto):** ${partes.join('. ')}. Acrescente os argumentos no FIM do comando de teste declarado (\`--filter=…\`, \`--testsuite=…\`, ou o caminho), uma área por rodada; NÃO rode a suíte inteira onde há área casada ou filtro do plano — o mapa de testes do projeto é o escopo, e o que o escopo de teste do plano pediu explicitamente${escopoDeTeste ? ` ("${escopoDeTeste.slice(0, 200)}")` : ''} entra também.`)
  return { paragrafo: paragrafo.trimEnd(), lista, rodaAlgo }
}

/** O que a verificação da última fase de um repositório rodou (`fases/verificacao-fase-N.depois.json`), sobre a árvore que o review lê. */
export type VerificacaoJaRodada = {
  nome: string
  numero: number
  /** A hora em que o arquivo foi gravado (ISO). */
  em: string
  resultados: ReadonlyArray<{ comando: string; codigo: number; ms?: number; linhas?: readonly string[]; area?: string; estourou?: boolean; pulada?: boolean }>
}

const ANSI_DA_VERIFICACAO = /\u001b\[[0-9;]*[A-Za-z]/g

/** O comando rodou de fato nesta verificação (não foi cortado nem pulado)? Só o que rodou cobre a checagem declarada. */
const rodouDeFato = (r: { estourou?: boolean; pulada?: boolean }): boolean => !r.estourou && !r.pulada

/**
 * 16/11 (rodada 10 da REIN, item 4): as verificações declaradas do repositório que a verificação da última fase NÃO rodou — as que o
 * revisor ainda precisa rodar. Compara pelo comando de dentro do embrulho docker. Sem verificação, vale a lista inteira (o pedido de hoje).
 */
export function verificacoesQueFaltam(declaradas: readonly string[], v: VerificacaoJaRodada | undefined): string[] {
  if (!v) return [...declaradas]
  const rodados = new Set(v.resultados.filter(rodouDeFato).map((r) => comandoDeDentroDoEmbrulho(r.comando).trim()))
  return declaradas.filter((c) => !rodados.has(comandoDeDentroDoEmbrulho(c).trim()))
}

/**
 * O parágrafo do pedido ao revisor com o resultado da verificação que a plataforma já rodou nesta árvore: o comando sem o embrulho
 * docker, o código, o tempo, as últimas linhas da saída e o que foi pulado ou cortado. Vazio sem nenhuma. O revisor lê aqui em vez de
 * rodar de novo (rodada 10: as estáticas rodaram às 12:57:04 e o revisor as repetiu às 13:00).
 */
export function paragrafoDaVerificacaoJaRodada(verificacoes: readonly VerificacaoJaRodada[]): string {
  const validas = verificacoes.filter((v) => v.resultados.length)
  if (!validas.length) return ''
  const corpo = validas.map((v) => {
    const hora = v.em.slice(11, 16)
    const linhas = v.resultados.slice(0, 12).map((r) => {
      const cmd = `\`${comandoDeDentroDoEmbrulho(r.comando).slice(0, 140)}\``
      if (!rodouDeFato(r)) return `  - ${cmd}: não rodou (${(r.linhas ?? []).join(' ').replace(ANSI_DA_VERIFICACAO, '').trim().slice(0, 180) || (r.estourou ? 'cortado no tempo' : 'pulado')})`
      const saida = (r.linhas ?? [])
        .map((l) => l.replace(ANSI_DA_VERIFICACAO, '').trim())
        .filter(Boolean)
        .slice(-(r.codigo === 0 ? 1 : 4))
        .join(' | ')
        .slice(0, r.codigo === 0 ? 160 : 400)
      return `  - ${cmd} → ${r.codigo}${typeof r.ms === 'number' ? ` (${Math.round(r.ms / 1000)} s)` : ''}${saida ? `: ${saida}` : ''}`
    })
    return `- ${v.nome || 'o projeto'}, fase ${v.numero}, às ${hora}Z:\n${linhas.join('\n')}`
  })
  return (
    '**Verificação já rodada pela plataforma nesta mesma árvore** (a da última fase de cada repositório, antes deste review): não rode de novo o que está aqui; ' +
    'fica com você só o teste pontual de um trecho do diff de que duvidar (um arquivo, um teste), e o que ficou como "não rodou" vai em "não consegui verificar" se você não o rodar.\n' +
    corpo.join('\n')
  )
}

/**
 * Q (rodada 0 da REIN): o pedido ao revisor (15 min) não ficou gravado em `prompts/`. Como `gravarPromptDoDev`: o system prompt e o
 * pedido inteiros em `<pasta da atividade>/prompts/revisor-N.md`, N = o próximo livre. Nunca lança: é rastro, não condição do review.
 */
export function gravarPromptDoRevisor(pastaDaAtividade: string, conteudo: { modelo: string; tipo: string; systemPrompt: string; pedido: string }): string | null {
  try {
    const pasta = join(pastaDaAtividade, 'prompts')
    const usados = existsSync(pasta) ? readdirSync(pasta).map((n) => /^revisor-(\d+)\.md$/.exec(n)?.[1]).filter((x): x is string => !!x).map(Number) : []
    const n = (usados.length ? Math.max(...usados) : 0) + 1
    const caminho = join(pasta, `revisor-${n}.md`)
    escreverAtomico(
      caminho,
      `# Revisor — review ${n} (${conteudo.tipo})\n\n- modelo: ${conteudo.modelo}\n- gravado em: ${new Date().toISOString()}\n\n## System prompt\n\n${conteudo.systemPrompt.trim()}\n\n## Pedido\n\n${conteudo.pedido.trim()}\n`
    )
    return caminho
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// PENDENCIAS-V2 item 6 — as verificações da casa (CLAUDE.md) que o diff pede
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O parágrafo do pedido ao revisor com os comandos que o `CLAUDE.md` exige para os tipos de arquivo que a atividade tocou (ex.:
 * `npm run conferir:telas` quando um `.vue` mudou). `''` sem exigência casada. Na REIN de 27/10 o revisor COBROU a `conferir:telas`
 * em vez de rodá-la: aqui ela é dita como verificação dele.
 */
export function paragrafoDasVerificacoesDaCasa(porRepositorio: ReadonlyArray<{ nome?: string; claudeMd: string; arquivos: readonly string[] }>): { paragrafo: string; comandos: string[] } {
  const partes: string[] = []
  const comandos: string[] = []
  for (const r of porRepositorio) {
    const casadas: ExigenciaDoClaudeMd[] = exigenciasQueCasam(exigenciasDoClaudeMd(r.claudeMd), r.arquivos)
    if (!casadas.length) continue
    for (const e of casadas) if (!comandos.includes(e.comando)) comandos.push(e.comando)
    partes.push(`${r.nome ? `${r.nome}: ` : ''}${casadas.map((e) => `\`${e.comando}\` (o CLAUDE.md exige para ${e.alvos.join('/')}: "${e.linha.slice(0, 120)}")`).join('; ')}`)
  }
  if (!partes.length) return { paragrafo: '', comandos: [] }
  return {
    paragrafo: `**Verificações da casa a rodar** (o CLAUDE.md do repositório as exige para o tipo de arquivo que o diff mudou): ${partes.join('. ')}. Rode-as e ponha o resultado no veredito — não as cobre do plano em vez de rodar; se o envelope recusar o comando (ele só aceita o que o ambientes.json declara em comandosDeTeste/comandosDeVerificacao), diga isso em "não consegui verificar".`,
    comandos
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// PENDENCIAS-V2 item 13 — conferir_correcao: a correção do review final conferida pela própria Arquiteta
// ---------------------------------------------------------------------------------------------------------------------

/** Até quanto do diff das fases de correção volta na 1ª chamada; o resto fica em `fases/fase-N.diff`. */
export const TETO_DO_DIFF_DA_CORRECAO = 20_000
export const TETO_DO_CONFERIDO: number = TETOS_DOS_AGENTES.conferidoDaCorrecao

export const ESQUEMA_CONFERIR_CORRECAO = {
  fases: z
    .array(z.number().int().min(1))
    .min(1)
    .describe('As fases de correção do review final (origem review, ou a fase reaberta depois dele), já fechadas ok pelo techlead. É o diff delas que você lê.'),
  conferido: z
    .string()
    .optional()
    .describe(
      `Na 2ª chamada: UMA linha (até ${TETO_DO_CONFERIDO} caracteres) do que você conferiu no diff contra os achados do review e os padrões da fase — o que a correção fez e o que ainda não. Sem este campo a ferramenta só devolve o diff (1ª chamada), não grava nada.`
    ),
  achados_resolvidos: z
    .array(z.string())
    .optional()
    .describe('Os achados [bloqueia]/[corrige] do review final que a correção resolveu: o NÚMERO da lista que concluir_atividade mostra, o "arquivo:linha" do onde ou um trecho do texto. Recebem baixa; o que sobrar vira registrar_pendencias.')
}

export type DependenciasDaConferencia = {
  /** O conteúdo de `fases/fase-N.diff` (o snapshot que `executar_fase` grava), ou `null` quando não existe. */
  lerDiffDaFase: (numero: number) => string | null
}

/**
 * `conferir_correcao` (item 13): no lugar do 2º revisor, a Arquiteta — que planejou e conhece o código — lê o diff das fases de
 * correção. Duas chamadas: a 1ª (sem `conferido`) devolve o diff dessas fases (teto `TETO_DO_DIFF_DA_CORRECAO`) e a verificação
 * mecânica de cada uma; a 2ª (com `conferido`) exige que a verificação não tenha falha NOVA, dá baixa nos achados citados e grava
 * `REVIEW.md` + `atividade.json.conferenciaDaCorrecao` (`registrarConferenciaDaCorrecao`). Recusa fase que não é correção fechada.
 */
export function conferirCorrecao(
  ctx: ContextoDeAgentes,
  args: { fases: number[]; conferido?: string; achados_resolvidos?: string[] },
  deps: DependenciasDaConferencia
): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  if (!a.agente) return recusa('conferir_correcao é da atividade conduzida por agentes (fechamento); na atividade do fluxo antigo a correção é coberta por um novo revisar_mudanca final.')
  if (a.estado !== 'revisao' && a.estado !== 'aguardando-merge') {
    return recusa(`estado atual é "${a.estado}" — a correção se confere no FECHAMENTO (atividade em "revisao"), depois de o techlead fechar as fases de correção e entregar.`)
  }
  const numeros = [...new Set(args.fases)].sort((x, y) => x - y)
  const problema = ctx.atividades.problemaDasFasesDeCorrecao(numeros)
  if (problema) return recusa(`${problema}. Nada foi gravado.`)
  if (a.conferenciaDaCorrecao) {
    const ja = a.conferenciaDaCorrecao
    const faltam = numeros.filter((n) => !ja.fases.includes(n))
    if (!faltam.length) return recusa(`a correção (fases ${ja.fases.join(', ')}) já foi conferida em ${ja.em.slice(11, 16)} UTC: "${ja.conferido.slice(0, 160)}". Uma rodada de correção por review; o que sobrou vira registrar_pendencias ou pergunta ao Jean.`)
  }
  // A verificação mecânica de cada fase (o harness a rodou antes e depois do dev): falha NOVA barra a conferência.
  const verificacoes = numeros.map((n) => {
    const f = a.fases.find((x) => x.numero === n)!
    return { numero: n, nova: f.verificacao?.nova_falha === true, ambiente: f.verificacao?.ensaio_ambiente, resumo: f.verificacao?.resumo ?? 'sem comandosDeVerificacao declarados (nada rodou)' }
  })
  // 20/11: o ensaio de API que não rodou por ambiente fica dito na linha (e no REVIEW.md), mas não é falha nova: a correção não se barra por ele.
  const linhaDaVerificacao = verificacoes.map((v) => `fase ${v.numero}: ${v.resumo}${v.nova ? ' — FALHA NOVA' : ''}${v.ambiente ? ` — ensaio não rodou por ambiente: ${v.ambiente}` : ''}`).join(' · ')
  const conferido = args.conferido?.trim() ?? ''
  if (!conferido) {
    // 1ª chamada: o diff, para ela LER antes de dizer o que conferiu. Nada gravado.
    const blocos: string[] = []
    let total = 0
    for (const n of numeros) {
      const diff = deps.lerDiffDaFase(n)
      if (diff === null) {
        blocos.push(`### Fase ${n}\n\n(sem snapshot fases/fase-${n}.diff: a fase não rodou por executar_fase, ou o snapshot se perdeu — leia o diff com observar_projeto antes de conferir)`)
        continue
      }
      const sobra = TETO_DO_DIFF_DA_CORRECAO - total
      const corpo = diff.length > sobra ? `${diff.slice(0, Math.max(0, sobra))}\n…(cortado no teto de ${TETO_DO_DIFF_DA_CORRECAO} caracteres: o diff inteiro está em fases/fase-${n}.diff)` : diff
      total += Math.min(diff.length, Math.max(0, sobra))
      blocos.push(`### Fase ${n}\n\n\`\`\`diff\n${corpo.trim() || '(diff vazio)'}\n\`\`\``)
    }
    const abertos = ctx.atividades.achadosDoFinalEmAberto(a)
    const avisoDaSuite1 = suiteDoReviewPendente(a, 'ok', undefined, { repositorioSemSuite: ctx.repositorioSemSuite?.(a) })
    return sucesso(
      `Diff das fases de correção ${numeros.join(', ')} (leia contra os achados do review final e os padrões da fase; nada foi gravado):\n\n${blocos.join('\n\n')}\n\n` +
        `**Verificação mecânica:** ${linhaDaVerificacao}.\n\n` +
        (avisoDaSuite1 ? `⚠ **Suíte:** ${avisoDaSuite1}\n\n` : '') +
        // 17/11 (noite): sem achado em aberto (o julgar_fase já marcou os de comentário como resolvidos), a Arquiteta apontou um mesmo assim e foi recusada.
        `**Achados do review final em aberto** (aponte em achados_resolvidos os que a correção resolveu):\n${listaDosAchadosAbertos(abertos) || '(nenhum: os que estas fases fecharam já estão marcados como resolvidos — mande achados_resolvidos vazio)'}\n\n` +
        `Chame conferir_correcao de novo com as mesmas fases, "conferido" (uma linha, até ${TETO_DO_CONFERIDO} caracteres: o que a correção fez e o que não) e achados_resolvidos. Isso grava a conferência no REVIEW.md e libera concluir_atividade.`
    )
  }
  const tetos = ctx.validarTetos(
    { conferido },
    { conferido: [10, TETO_DO_CONFERIDO, 'diga o que você conferiu no diff — não é "ok" nem uma palavra só.', 'uma linha: o que a correção fez e o que não; o detalhe está no diff.'] }
  )
  if (tetos) return recusa(tetos)
  const comFalhaNova = verificacoes.filter((v) => v.nova)
  if (comFalhaNova.length) {
    return recusa(
      `a verificação mecânica das fases ${comFalhaNova.map((v) => v.numero).join(', ')} tem falha NOVA (${comFalhaNova.map((v) => v.resumo).join(' · ')}): a correção não se confere com o projeto quebrado. Saídas: (1) o techlead reexecuta a fase de correção (executar_fase da mesma fase) e a fecha de novo com julgar_fase — acrescentar_fase origem review não cabe, é uma rodada por review; (2) se a falha não é da correção e não dá para consertar, perguntar_ao_jean com o comando e o motivo. Registrar pendência NÃO libera esta conferência (a fase segue com falha nova). Ensaio de API que não rodou por ambiente não entra aqui. Nada foi gravado.`
    )
  }
  const r = ctx.atividades.registrarConferenciaDaCorrecao({ fases: numeros, conferido, achadosResolvidos: args.achados_resolvidos ?? [], verificacao: linhaDaVerificacao })
  if (!r.ok) return recusa(r.mensagem)
  const abertosDepois = ctx.atividades.achadosDoFinalEmAberto()
  ctx.emitir({ event: 'conferencia-da-correcao', fases: numeros, resolvidos: r.resolvidos.length, abertos: abertosDepois.length })
  // Avaliação de 30/10 (C1): a conferência não roda a suíte; com "Suíte: não rodada" o consolidar fica preso até a fase de medição — dito aqui.
  const avisoDaSuite2 = suiteDoReviewPendente(a, 'ok', undefined, { repositorioSemSuite: ctx.repositorioSemSuite?.(a) })
  return sucesso(
    `${r.mensagem}. A marca "o review final não viu a correção" caiu: a correção está coberta por você. ` +
      (avisoDaSuite2 ? `⚠ Suíte: ${avisoDaSuite2} ` : '') +
      (abertosDepois.length
        ? `Ainda em aberto ${abertosDepois.length} achado(s) do final — dê destino (registrar_pendencias, ou achados_resolvidos em concluir_atividade):\n${listaDosAchadosAbertos(abertosDepois)}`
        : 'Nenhum achado do review final em aberto: siga para documentar, consolidar e concluir_atividade.')
  )
}

/**
 * O bloco do cartão do merge com a documentação que a Arquiteta escreveu por `documentar` (sem fase). O que é da base da verdade já
 * aparece à parte pela lista do `git diff` do cartão (o commit de `consolidar` leva os arquivos); aqui o Jean vê QUEM escreveu o quê e
 * por quê — sem isto, uma documentação sem fase não deixaria rastro nenhum no cartão. `''` quando não houve nenhuma.
 */
export function blocoDaDocumentacaoNoCartao(
  feitas: ReadonlyArray<{ id: string; base: 'verdade' | 'conhecimento'; arquivos: string[]; mudados?: string[]; motivo: string; origem?: 'agente' }>
): string {
  if (!feitas.length) return ''
  // 15/11 (rodada 2 da REIN, item 4b): a escrita do agente de documentação da base da verdade tem título próprio; o `documentar` da Arquiteta mantém o de sempre.
  // 17/11 (REIN): lista o que foi ESCRITO (`mudados`), não o que foi pedido: o item decidido e não escrito (a marca de superada recusada) aparecia
  // aqui como feito. O que ficou de fora vem à parte, com destaque (`blocoDoAvisoDaDocumentacaoDaVerdade`).
  const linha = (d: (typeof feitas)[number]) => `- ${d.id} (${d.base === 'verdade' ? 'base da verdade' : 'base de conhecimento'}): ${(d.mudados?.length ? d.mudados : d.arquivos).map((x) => `\`${x}\``).join(', ')} — ${d.motivo}`
  const doAgente = feitas.filter((d) => d.origem === 'agente')
  const daArquiteta = feitas.filter((d) => d.origem !== 'agente')
  return (
    (daArquiteta.length ? `\n\n**Documentação escrita pela arquiteta (documentar):**\n${daArquiteta.map(linha).join('\n')}` : '') +
    (doAgente.length ? `\n\n**Documentação escrita pelo agente de documentação (base da verdade):**\n${doAgente.map(linha).join('\n')}` : '')
  )
}

/** Até onde o `para_documentar` aparece no cartão do merge; o inteiro vai ao documentador de fundo. */
export const TETO_PARA_DOCUMENTAR_NO_CARTAO = 1500

/**
 * 14/11 (ponto 3 da avaliação da semana, mudança 2): o que a Arquiteta deixou para o documentador de fundo (`para_documentar`) aparece
 * no cartão do merge. Na atividade do acento (13/11) o chat recomendou devolver por "falta a armadilha da .IA" — estava no
 * `para_documentar`, que o cartão não mostrava, e o Jean devolveu por um alarme falso. Sempre presente: sem notas, a linha diz isso.
 */
export function blocoParaDocumentarNoCartao(notas: string | undefined): string {
  const t = (notas ?? '').trim()
  if (!t) return '\n\n**Para a documentação de fundo** (.IA e CLAUDE.md, depois do merge): sem notas da Arquiteta. O documentador não vê o diff, só a lista de arquivos tocados, e sem nota quase sempre não documenta nada.'
  const corpo = t.length > TETO_PARA_DOCUMENTAR_NO_CARTAO ? `${t.slice(0, TETO_PARA_DOCUMENTAR_NO_CARTAO).trimEnd()}… _(cortado; o inteiro vai ao documentador)_` : t
  return `\n\n**Para a documentação de fundo** (o documentador grava na .IA e no CLAUDE.md DEPOIS do merge, num commit próprio; não está nos commits acima):\n${corpo}`
}


// ---------------------------------------------------------------------------------------------------------------------
// concluir_atividade: `recados_ao_chat` e `licoes_da_plataforma`
// ---------------------------------------------------------------------------------------------------------------------

/**
 * 21/11: numa atividade que era a poda da base, quem tirou 35 itens da `.IA` por serem de máquina, de ambiente ou de massa de teste foi uma
 * FASE de documentação, e a Arquiteta não tinha por onde entregar o recado: os textos ficaram em `provas/<repo>-podas.md`, o
 * `recado-ao-projeto` saiu com `recado: 0` e o dono teve de pedir ao chat, à mão, que lesse os arquivos. Estes dois campos entregam o
 * recado e a lição pelos mesmos arquivos que o documentador de fundo já usa (`observacoes/recado-ao-chat.md` e a fila de lições da régua).
 */
export const TETOS_DOS_RECADOS_DA_CONCLUSAO = { itens: 12, caracteres: 400 }

export type ItemDeRecadoDaConclusao = { tipo: 'texto'; texto: string } | { tipo: 'arquivo'; relativo: string }

/** Sem espaço e com barra (ou só um nome com extensão): é caminho de arquivo, não frase. */
function pareceCaminho(item: string): boolean {
  return /^\S+$/.test(item) && (item.includes('/') || /^[^/]+\.[A-Za-z0-9]{1,8}$/.test(item))
}

/** Recusa na hora, dizendo qual item e por quê; caminho tem de existir como arquivo DENTRO da pasta da atividade. Pura além de ler o disco. */
export function validarRecadosDaConclusao(campo: string, itens: string[] | undefined, pastaDaAtividade: string): { ok: true; itens: ItemDeRecadoDaConclusao[] } | { ok: false; texto: string } {
  if (!itens?.length) return { ok: true, itens: [] }
  const { itens: maxItens, caracteres } = TETOS_DOS_RECADOS_DA_CONCLUSAO
  if (itens.length > maxItens) return { ok: false, texto: `${campo}: ${itens.length} itens; o teto é ${maxItens}. Lista grande vai num arquivo em provas/ da atividade, e o item é o caminho dele.` }
  const saida: ItemDeRecadoDaConclusao[] = []
  for (const [i, bruto] of itens.entries()) {
    const item = String(bruto ?? '').trim()
    if (!item) return { ok: false, texto: `${campo}: o item ${i + 1} está vazio.` }
    if (!pareceCaminho(item)) {
      if (item.length > caracteres) return { ok: false, texto: `${campo}: o item ${i + 1} tem ${item.length} caracteres; o teto é ${caracteres}. Texto longo vai num arquivo em provas/ da atividade, e o item é o caminho dele.` }
      saida.push({ tipo: 'texto', texto: item.replace(/\s+/g, ' ') })
      continue
    }
    const absoluto = resolve(pastaDaAtividade, item)
    let relativo = relative(pastaDaAtividade, absoluto)
    if (relativo.startsWith('..') || isAbsolute(relativo)) return { ok: false, texto: `${campo}: "${item}" está fora da pasta da atividade; só vale arquivo de dentro dela (provas/…).` }
    let ehArquivo = false
    try {
      ehArquivo = statSync(absoluto).isFile()
      // Link simbólico que escapa da pasta também é "fora".
      const real = relative(realpathSync(pastaDaAtividade), realpathSync(absoluto))
      if (real.startsWith('..') || isAbsolute(real)) return { ok: false, texto: `${campo}: "${item}" aponta para fora da pasta da atividade.` }
    } catch {
      ehArquivo = false
    }
    if (!ehArquivo) return { ok: false, texto: `${campo}: "${item}" não existe como arquivo na pasta da atividade. Escreva o arquivo antes de chamar concluir_atividade (ou ponha o texto no item, até ${caracteres} caracteres).` }
    relativo = relativo.replace(/\\/g, '/')
    saida.push({ tipo: 'arquivo', relativo })
  }
  return { ok: true, itens: saida }
}

/** A linha do item na fila: o texto, ou o aviso para ler o arquivo no lugar onde ele vai estar DEPOIS da conclusão (o backlog). */
export function linhaDoRecadoDaConclusao(item: ItemDeRecadoDaConclusao, pastaNoBacklog: string, secao: 'recados' | 'lições'): string {
  return item.tipo === 'texto' ? item.texto : `A atividade deixou ${secao} em \`${join(pastaNoBacklog, item.relativo)}\` (seção de ${secao}): leia e guarde na sua memória o que ainda servir.`
}

const ROTULO_DO_RECADO_DA_CONCLUSAO = 'atividade (Arquiteta)'

/**
 * Grava os itens em `observacoes/recado-ao-chat.md` da pasta VIVA da atividade (a pasta vai ao backlog inteira; o `recado-ao-projeto` lê de lá).
 * Uma seção só, com marcador: concluir_atividade pode ser chamado de novo depois de uma recusa ou do gate do merge, e a seção é refeita, não duplicada.
 * Devolve `true` quando a seção é nova (quem chama emite o evento `recado-ao-chat` uma vez). Lança em erro de disco: quem chama avisa.
 */
export function gravarRecadosDaConclusao(pastaViva: string, pastaNoBacklog: string, itens: ItemDeRecadoDaConclusao[]): boolean {
  if (!itens.length) return false
  mkdirSync(join(pastaViva, 'observacoes'), { recursive: true })
  const caminho = join(pastaViva, 'observacoes', 'recado-ao-chat.md')
  const marcador = `<!-- recado: ${ROTULO_DO_RECADO_DA_CONCLUSAO} -->`
  const secao = `\n### ${ROTULO_DO_RECADO_DA_CONCLUSAO}\n\n${marcador}\n\n${itens.map((i) => `- ${linhaDoRecadoDaConclusao(i, pastaNoBacklog, 'recados')}`).join('\n')}\n`
  let atual = existsSync(caminho) ? readFileSync(caminho, 'utf8') : ''
  const nova = !atual.includes(marcador)
  if (!nova) {
    // Refaz a seção: do título dela até o próximo `### ` (ou o fim).
    const ini = atual.lastIndexOf(`### ${ROTULO_DO_RECADO_DA_CONCLUSAO}`, atual.indexOf(marcador))
    const resto = atual.indexOf('\n### ', atual.indexOf(marcador))
    atual = atual.slice(0, Math.max(0, ini)).replace(/\n+$/, '\n') + (resto >= 0 ? atual.slice(resto) : '')
  }
  writeFileSync(caminho, atual + secao, 'utf8')
  return nova
}

/**
 * Grava as lições da plataforma na MESMA fila do `## Lições para a Mikoshi` do documentador de fundo (`ponte/documentador.mjs`, `gravarLicoes`):
 * `<home>/regua/licoes/<apelido>.md`, uma linha `- AAAA-MM-DD · slug · repositório: texto`, sem repetir a linha do mesmo dia. Em rodada de teste
 * a fila de verdade não é tocada: a linha fica em `observacoes/licoes-ensaio.md` da atividade, como no documentador. Lança em erro de disco.
 */
export function gravarLicoesDaConclusao(args: { home: string; apelido: string; slug: string; pastaViva: string; pastaNoBacklog: string; teste: boolean; itens: ItemDeRecadoDaConclusao[]; agora?: Date; executor?: boolean }): void {
  if (!args.itens.length) return
  // Sob executor (a ponte roda DENTRO da instância da atividade) `<home>/regua` morre com a instância: a lição fica em
  // `observacoes/licoes.md` da pasta da atividade, que o executor devolve, e o pós-fechamento a leva à fila da régua (o mesmo arquivo e
  // o mesmo formato de linha do documentador, que dedupa pela linha inteira). O ensaio vem antes, como no documentador.
  const naPastaDaAtividade = args.teste || args.executor === true
  const pasta = naPastaDaAtividade ? join(args.pastaViva, 'observacoes') : join(args.home, 'regua', 'licoes')
  const arquivo = join(pasta, args.teste ? 'licoes-ensaio.md' : args.executor === true ? 'licoes.md' : `${args.apelido.replace(/[^\p{L}\p{N}_.-]+/gu, '-').replace(/^-+|-+$/g, '') || 'geral'}.md`)
  mkdirSync(pasta, { recursive: true })
  const d = args.agora ?? new Date()
  const dois = (n: number): string => String(n).padStart(2, '0')
  const hoje = `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`
  const atual = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : ''
  const novas = args.itens.map((i) => `- ${hoje} · ${args.slug} · fechamento: ${linhaDoRecadoDaConclusao(i, args.pastaNoBacklog, 'lições')}`).filter((l) => !atual.includes(l))
  if (novas.length) appendFileSync(arquivo, `${atual && !atual.endsWith('\n') ? '\n' : ''}${novas.join('\n')}\n`, 'utf8')
}

/** O schema dos dois campos (sem `.max()`: o teto é checado no handler, com mensagem que diz o item — G.25 §12). */
export const ESQUEMA_RECADOS_DA_CONCLUSAO = {
  recados_ao_chat: z
    .array(z.string())
    .optional()
    .describe(`Até ${TETOS_DOS_RECADOS_DA_CONCLUSAO.itens} itens de até ${TETOS_DOS_RECADOS_DA_CONCLUSAO.caracteres} caracteres, ou caminhos de arquivo da pasta da atividade ("provas/…") quando a lista é grande. Fato de ambiente ou de massa de teste, ou o que saiu da base por não ser armadilha de código, que o chat do projeto precisa guardar.`),
  licoes_da_plataforma: z
    .array(z.string())
    .optional()
    .describe(`Mesma forma de recados_ao_chat, para lição sobre o processo ou as ferramentas da plataforma (vai para a fila de lições da Mikoshi).`)
}
