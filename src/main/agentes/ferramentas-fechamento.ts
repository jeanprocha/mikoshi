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
import { z } from 'zod'
import type { Atividade, AtividadeService } from '../atividades'
import {
  acrescentarPendencias,
  lerPendencias,
  ligarPendenciaASubAtividade,
  listarAchados,
  marcarDestinoDoAchado,
  NIVEIS_DE_ACHADO,
  type Pendencia
} from './estado'
import { TETOS_DOS_AGENTES } from './descricoes'
import { problemaDosArquivosDeDocumentacao, TETOS_DA_DOCUMENTACAO, type BaseDaDocumentacao } from './documentacao'
import type { ContextoDeAgentes, Resposta } from './ferramentas-techlead'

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

/** Resolve uma referência a achado do review final (número da lista, trecho do texto ou arquivo:linha) — a mesma regra de `achados_resolvidos`. */
function indiceDoAchadoDoFinal(
  abertos: ReturnType<AtividadeService['achadosDoFinalEmAberto']>,
  ref: string
): number {
  const r = ref.trim()
  if (/^\d+$/.test(r)) return Number(r) - 1
  return abertos.findIndex(
    (x) =>
      r.length >= 6 &&
      (x.texto.toLowerCase().includes(r.toLowerCase()) || `${x.arquivo}:${x.linha}`.includes(r))
  )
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
      const j = indiceDoAchadoDoFinal(abertosDoFinal, ref)
      if (j < 0 || j >= abertosDoFinal.length || levados.has(j)) {
        const lista = abertosDoFinal
          .map(
            (x, n) =>
              `${n + 1}. ${x.arquivo ? `${x.arquivo}${x.linha ? `:${x.linha}` : ''} — ` : ''}${x.texto.slice(0, 160)}`
          )
          .join('\n')
        return recusa(
          `pendencias[${i}].do_final: "${ref}" não aponta um achado do review final em aberto (ou aponta um que outra pendência já leva). Em aberto:\n${lista || '(nenhum)'}`
        )
      }
      levados.add(j)
      idx.push(j)
    }
    indicesPorPendencia.push(idx)
  }

  const gravadas = acrescentarPendencias(
    a.pasta,
    args.pendencias.map((p) => ({
      titulo: p.titulo,
      motivo: p.motivo,
      achados: p.achados ?? [],
      nivel: p.nivel
    }))
  )
  if (!gravadas.ok) return recusa(gravadas.erro)
  const novas = gravadas.valor

  // Atividades registradas, uma por pendência com `registrar: true`. `registrarSubAtividade` zera os achados do review final
  // (ele os "encaminhou" todos): por isso a lista que sobra é regravada depois, só com os que NENHUMA pendência levou.
  const restantes = abertosDoFinal.filter((_x, j) => !levados.has(j))
  const sugerido = deps.partirDeSugerido()
  const linhas: string[] = []
  const registradas: string[] = []
  const falhas: string[] = []
  for (const [i, p] of args.pendencias.entries()) {
    const id = novas[i].id
    let destino = 'só anotada'
    if (p.registrar) {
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
  ctx.emitir({ event: 'pendencias-registradas', quantas: novas.length, registradas })
  return sucesso(
    `${novas.length} pendência(s) em pendencias.json:\n${linhas.join('\n')}` +
      (levados.size
        ? `\n\nBaixa em ${levados.size} achado(s) do review final${restantes.length ? `; ainda em aberto: ${restantes.length} (concluir_atividade os cobra — dê destino a eles também)` : ' — o concluir_atividade não recusa mais por eles'}.`
        : '') +
      (falhas.length ? `\n\n⚠ ${falhas.join(' | ')}` : '') +
      '\n\nO boletim da conclusão lista estas pendências. Próximo: consolidar/documentar e concluir_atividade.'
  )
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
 * Documentação é exclusiva da Arquiteta: README, `docs/`, `.IA`, ADR nunca geram fase para techlead e dev. Na atividade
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
    .describe('verdade (docs/ fora da .IA, README: só entra com o ok do Jean no merge) | conhecimento (docs/.IA, CLAUDE.md, AGENTS.md). Sai dos arquivos quando omitida.'),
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

/** O pedido ao subagente de documentação: o que escrever, onde, o porquê e as regras de casa (padrao-ia). */
export function pedidoDaDocumentacao(args: ArgsDeDocumentar, base: BaseDaDocumentacao): string {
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
    '## Regras',
    '',
    '- Escreva com Write/Edit, só nos arquivos acima. Outro arquivo, código e comando que muda estado (commit, push, instalação) são recusados: o commit é da arquiteta.',
    '- Cada fato num lugar só; nada de diário da atividade, inventário do código nem relatório de review. Comente o PORQUÊ, não o que o código já diz.',
    '- Decisão aceita (ADR existente) não se edita: crie uma nova e, na antiga, só acrescente a linha `Status: superada por …`.',
    '- Confira cada fato que escrever no código ou nos testes (leitura). O que não conseguir confirmar, não escreva: diga no resumo.',
    '- Termine com um resumo curto: arquivo por arquivo, o que escreveu e o que deixou de fora.'
  ].join('\n')
}

/**
 * O bloco do cartão do merge com a documentação que a Arquiteta escreveu por `documentar` (sem fase). O que é da base da verdade já
 * aparece à parte pela lista do `git diff` do cartão (o commit de `consolidar` leva os arquivos); aqui o Jean vê QUEM escreveu o quê e
 * por quê — sem isto, uma documentação sem fase não deixaria rastro nenhum no cartão. `''` quando não houve nenhuma.
 */
export function blocoDaDocumentacaoNoCartao(
  feitas: ReadonlyArray<{ id: string; base: 'verdade' | 'conhecimento'; arquivos: string[]; motivo: string }>
): string {
  if (!feitas.length) return ''
  return `\n\n**Documentação escrita pela arquiteta (documentar):**\n${feitas
    .map((d) => `- ${d.id} (${d.base === 'verdade' ? 'base da verdade' : 'base de conhecimento'}): ${d.arquivos.map((x) => `\`${x}\``).join(', ')} — ${d.motivo}`)
    .join('\n')}`
}
