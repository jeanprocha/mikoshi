// O card do Azure no fim da atividade (21/12, decisão do dono): toda atividade é de um card. Em `concluir_atividade`, antes da documentação, a
// plataforma lê o card na hora (a web monta o retrato `.md`) e o agente de documentação o usa para decidir o que documentar. Se a leitura
// falhar, a atividade fica TRAVADA esperando o dono (um cartão): nada é documentado sem o card, a não ser que ele mande seguir sem.
//
// O resultado fica em `observacoes/card-leitura.json` da atividade. É esse arquivo que `gravarParaDocumentar` e o pedido da base da verdade
// leem: assim o resultado chega aos dois sem passar por assinatura nenhuma, e uma segunda chamada de `concluir_atividade` (depois de uma recusa
// mais adiante) não pergunta de novo ao dono o que ele já decidiu.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { cardDaAtividade, type Atividade } from '../atividades'
import { acrescentarPendencias, lerPendencias } from './estado'

export const ARQUIVO_DA_LEITURA_DO_CARD = 'card-leitura.json'
export const TITULO_DA_PENDENCIA_SEM_CARD = 'Documentação feita sem o card do Azure'
export const ROTULO_TENTAR_DE_NOVO = 'Tentar de novo'
export const ROTULO_SEGUIR_SEM_O_CARD = 'Seguir sem o card'
/** Quantas vezes a leitura é repetida quando a web diz que ela foi incompleta por um motivo passageiro. */
export const TENTATIVAS_DA_LEITURA = 3
const ESPERA_ENTRE_TENTATIVAS_MS = 2000
/**
 * Quantas vezes a mesma chamada de `concluir_atividade` lê e pergunta de novo. Sem teto, um cartão respondido por máquina (cancelamento, a
 * ponte caindo) viraria laço: leitura no Azure e cartão novo sem parar. Passou disso, a ferramenta devolve a recusa e a atividade segue aberta.
 */
export const RODADAS_DE_PERGUNTA = 5

/** O que a rota `POST /api/projetos/<apelido>/tasks-azure/cards/<id>/ler` da web devolve, já separado em sucesso e recusa. */
export type LeituraDoCard =
  | {
      ok: true
      card: number
      titulo: string
      lidoEm: string
      /** Caminho absoluto do retrato `.md` (as imagens do card ficam ao lado, e o retrato as lista). */
      arquivo: string
      comentarios: number
      comentariosDeOutros: number
      anexos: { lidos: number; naoLidos: Array<{ nome: string; motivo: string }> }
      leitura: 'completa' | 'incompleta'
    }
  | { ok: false; codigo: string; mensagem: string }

/** O estado gravado: o card foi lido, ou não há card (e por quê). */
export type EstadoDoCard =
  | {
      situacao: 'lido'
      numero: number
      titulo: string
      lidoEm: string
      arquivo: string
      /** Relativo à pasta da atividade (ela vai ao backlog ao concluir): a cópia do retrato na hora de documentar. `null` quando não deu para copiar. */
      copia: string | null
      comentarios: number
      comentariosDeOutros: number
      anexos: { lidos: number; naoLidos: Array<{ nome: string; motivo: string }> }
      leitura: 'completa' | 'incompleta'
    }
  | {
      situacao: 'ausente'
      numero?: number
      motivo: string
      /** O dono mandou seguir sem o card depois de a leitura falhar. */
      seguiuSemCard?: boolean
    }

export function caminhoDaLeituraDoCard(pastaDaAtividade: string): string {
  return join(pastaDaAtividade, 'observacoes', ARQUIVO_DA_LEITURA_DO_CARD)
}

/** O estado gravado, ou `null` (sem arquivo, ilegível ou de forma errada). */
export function lerEstadoDoCard(pastaDaAtividade: string): EstadoDoCard | null {
  try {
    const arquivo = caminhoDaLeituraDoCard(pastaDaAtividade)
    if (!existsSync(arquivo)) return null
    const o = JSON.parse(readFileSync(arquivo, 'utf8')) as EstadoDoCard
    if (o?.situacao === 'lido' && typeof o.numero === 'number' && typeof o.arquivo === 'string') return o
    if (o?.situacao === 'ausente' && typeof o.motivo === 'string') return o
    return null
  } catch {
    return null
  }
}

function gravarEstadoDoCard(pastaDaAtividade: string, e: EstadoDoCard): void {
  mkdirSync(join(pastaDaAtividade, 'observacoes'), { recursive: true })
  writeFileSync(caminhoDaLeituraDoCard(pastaDaAtividade), `${JSON.stringify(e, null, 2)}\n`, 'utf8')
}

/** O campo `card` do bloco JSON de `para-documentar.md`: o que o documentador lê como dado. Pura. */
export function cardParaOJson(e: EstadoDoCard): Record<string, unknown> {
  if (e.situacao === 'ausente') return { ausente: e.motivo, ...(e.seguiuSemCard ? { semCardPorEscolha: true } : {}) }
  return { numero: e.numero, titulo: e.titulo, lidoEm: e.lidoEm, arquivo: e.arquivo, copia: e.copia, comentarios: e.comentarios, comentariosDeOutros: e.comentariosDeOutros, anexos: e.anexos, leitura: e.leitura }
}

/**
 * A seção legível `## Card do Azure` de `para-documentar.md`. Fica ANTES de `## Notas da Arquiteta` de propósito: o documentador separa as
 * notas pelo que vem entre esse título e o bloco json, e o card não é nota dela. Pura.
 */
export function secaoDoCard(e: EstadoDoCard): string {
  if (e.situacao === 'ausente') {
    return ['## Card do Azure', '', e.seguiuSemCard ? `Sem card: o dono mandou seguir sem ele (${e.motivo}). As decisões que o time escreveu no card NÃO foram lidas.` : `Sem card: ${e.motivo}.`, ''].join('\n')
  }
  const naoLidos = e.anexos.naoLidos.length ? `; sem ler: ${e.anexos.naoLidos.map((x) => `${x.nome} (${x.motivo})`).join(', ')}` : ''
  return [
    '## Card do Azure',
    '',
    `Card ${e.numero}: ${e.titulo}. Lido em ${e.lidoEm} (leitura ${e.leitura}).`,
    `- Retrato (leia inteiro; as imagens listadas nele ficam ao lado): \`${e.arquivo}\`${e.copia ? ` — cópia do que o card dizia na hora: \`${e.copia}\` (na pasta da atividade)` : ''}`,
    `- Comentários: ${e.comentarios}, ${e.comentariosDeOutros} de outras pessoas. Anexos lidos: ${e.anexos.lidos}${naoLidos}.`,
    ''
  ].join('\n')
}

export type DependenciasDoCardNoFecho = {
  apelido: string
  pasta: string
  atividade: Pick<Atividade, 'card' | 'titulo'>
  /** Ausente (testes, simulação): o passo só registra que a leitura não está disponível. Na VPS é a web local; na instância, o canal do ambiente (`lerCardPelaVps`). */
  lerCard?: (apelido: string, card: number) => Promise<LeituraDoCard>
  /** O canal de pergunta que o fecho já usa (`opts.perguntar`). */
  perguntar: (p: { tipo: 'pergunta'; natureza: 'pergunta'; rotulo: string; texto: string; frase: string; opcoes: Array<{ rotulo: string; porque: string }> }) => Promise<{ texto: string }>
  registrar: (titulo: string, texto: string) => void
  /** Troca só a suíte: a pequena espera entre as tentativas da leitura passageira. */
  esperar?: (ms: number) => Promise<void>
  lerArquivo?: (caminho: string) => string
}

/** O resultado do passo: `linha` vai à resposta da ferramenta; `mensagem` (só quando `ok` é falso) é uma recusa que mantém a atividade aberta. */
export type ResultadoDoCardNoFecho = { ok: true; linha: string } | { ok: false; mensagem: string }

/** Recusa que NÃO é falha: o projeto não usa o Azure (a atividade segue sem card). */
const SEM_AZURE = new Set(['azure-desconectado', 'sem-itens'])

function textoDoCartao(card: number, motivo: string): string {
  return `Não consegui ler o card ${card} no Azure: ${motivo.trim().replace(/\s+/g, ' ').slice(0, 300)}. A documentação desta atividade depende dele: sem o card, o agente de documentação não vê o que o time decidiu ali. Posso tentar de novo ou seguir sem o card (a documentação sai sem ele e a atividade ganha uma pendência dizendo isso).`
}

/**
 * O passo do card em `concluir_atividade`. Nunca lança: erro inesperado vira a mesma pergunta ao dono; se nem perguntar der, devolve uma recusa
 * (a atividade continua aberta e travada, que é o que a decisão do dono manda: nada é documentado sem o card).
 */
export async function passoDoCardNoFecho(d: DependenciasDoCardNoFecho): Promise<ResultadoDoCardNoFecho> {
  try {
    return await passoInterno(d)
  } catch (err) {
    return { ok: false, mensagem: `Não consegui ler o card do Azure nem perguntar ao Jean (${String((err as Error)?.message ?? err).slice(0, 300)}). A atividade continua aberta: chame concluir_atividade de novo.` }
  }
}

async function passoInterno(d: DependenciasDoCardNoFecho): Promise<ResultadoDoCardNoFecho> {
  const achado = cardDaAtividade(d.atividade)
  const sem = (motivo: string, extra: Partial<Extract<EstadoDoCard, { situacao: 'ausente' }>> = {}): ResultadoDoCardNoFecho => {
    gravarEstadoDoCard(d.pasta, { situacao: 'ausente', motivo, ...(achado ? { numero: achado.card } : {}), ...extra })
    d.registrar('Card do Azure', `Seguiu sem card: ${motivo}.`)
    return { ok: true, linha: `\n\n**Card do Azure:** ${motivo}.` }
  }
  if (!achado) return sem('sem card do Azure nesta atividade')
  if (!d.lerCard) return sem('a leitura do card não está disponível nesta pista')
  // O dono já mandou seguir sem este card numa chamada anterior de `concluir_atividade`: não pergunta de novo.
  const antes = lerEstadoDoCard(d.pasta)
  if (antes?.situacao === 'ausente' && antes.seguiuSemCard && antes.numero === achado.card) return { ok: true, linha: `\n\n**Card do Azure:** seguiu sem o card ${achado.card}, por ordem do Jean.` }

  const esperar = d.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const lerComTentativas = async (): Promise<LeituraDoCard> => {
    let ultima: LeituraDoCard = { ok: false, codigo: 'erro', mensagem: 'a leitura não rodou' }
    for (let i = 1; i <= TENTATIVAS_DA_LEITURA; i++) {
      try {
        ultima = await d.lerCard!(d.apelido, achado.card)
      } catch (err) {
        return { ok: false, codigo: 'erro', mensagem: String((err as Error)?.message ?? err) }
      }
      if (ultima.ok || ultima.codigo !== 'leitura-incompleta-transitoria') return ultima
      if (i < TENTATIVAS_DA_LEITURA) await esperar(ESPERA_ENTRE_TENTATIVAS_MS)
    }
    return ultima
  }

  for (let rodada = 1; ; rodada++) {
    const r = await lerComTentativas()
    if (r.ok) return aproveitar(d, r)
    if (SEM_AZURE.has(r.codigo)) return sem(`o projeto não usa o Azure (${r.codigo}); a atividade segue sem card`)
    // Número tirado do TÍTULO que o Azure não conhece é só um número no título; o que a conversa passou no campo `card` tem de existir.
    if (r.codigo === 'card-desconhecido' && achado.origem === 'titulo') return sem(`o ${achado.card} do título não é um card do Azure deste projeto (${r.mensagem.trim().slice(0, 200)})`)
    const resposta = await d.perguntar({
      tipo: 'pergunta',
      natureza: 'pergunta',
      rotulo: 'Pergunta · card do Azure',
      // Sem `recomendacao` de propósito: pergunta com recomendação segue sozinha em 15 minutos, e esta tem de esperar o dono.
      texto: textoDoCartao(achado.card, r.mensagem || r.codigo),
      frase: `Não consegui ler o card ${achado.card} do Azure. Tento de novo ou sigo sem ele?`,
      opcoes: [
        { rotulo: ROTULO_TENTAR_DE_NOVO, porque: 'Leio o card outra vez agora.' },
        { rotulo: ROTULO_SEGUIR_SEM_O_CARD, porque: `A documentação sai sem o card ${achado.card} e a atividade ganha uma pendência dizendo isso.` }
      ]
    })
    if (/seguir\s+sem/i.test(resposta.texto)) return seguirSemOCard(d, achado.card, r.mensagem || r.codigo)
    if (rodada >= RODADAS_DE_PERGUNTA) {
      const motivo = (r.mensagem || r.codigo).trim().replace(/\s+/g, ' ').slice(0, 300)
      d.registrar('Card do Azure', `A leitura do card ${achado.card} falhou em ${RODADAS_DE_PERGUNTA} rodadas (${motivo}); a atividade continua aberta.`)
      return { ok: false, mensagem: `Não consegui ler o card ${achado.card} do Azure em ${RODADAS_DE_PERGUNTA} rodadas (${motivo}). A atividade continua aberta e nada é documentado sem o card: diga o motivo ao Jean e chame concluir_atividade de novo quando ele avisar que a leitura voltou.` }
    }
  }
}

function aproveitar(d: DependenciasDoCardNoFecho, r: Extract<LeituraDoCard, { ok: true }>): ResultadoDoCardNoFecho {
  // A cópia é o rastro do que o card dizia na hora de documentar (o retrato da web é refeito a cada leitura). Falha ao copiar não derruba a leitura.
  let copia: string | null = null
  try {
    const nome = `card-${r.card}.md`
    mkdirSync(join(d.pasta, 'observacoes'), { recursive: true })
    writeFileSync(join(d.pasta, 'observacoes', nome), (d.lerArquivo ?? ((c) => readFileSync(c, 'utf8')))(r.arquivo), 'utf8')
    copia = `observacoes/${nome}`
  } catch {
    copia = null
  }
  const estado: EstadoDoCard = { situacao: 'lido', numero: r.card, titulo: r.titulo, lidoEm: r.lidoEm, arquivo: r.arquivo, copia, comentarios: r.comentarios, comentariosDeOutros: r.comentariosDeOutros, anexos: r.anexos, leitura: r.leitura }
  gravarEstadoDoCard(d.pasta, estado)
  const resumo = `card ${r.card} lido (${r.comentarios} comentário(s), ${r.comentariosDeOutros} de outros; ${r.anexos.lidos} anexo(s) lido(s)${r.anexos.naoLidos.length ? `, ${r.anexos.naoLidos.length} sem ler` : ''}; leitura ${r.leitura})`
  d.registrar('Card do Azure', `${resumo}${copia ? `; cópia em ${copia}` : '; sem cópia do retrato'}.`)
  return { ok: true, linha: `\n\n**Card do Azure:** ${resumo}; o agente de documentação o lê direto.` }
}

function seguirSemOCard(d: DependenciasDoCardNoFecho, card: number, motivo: string): ResultadoDoCardNoFecho {
  gravarEstadoDoCard(d.pasta, { situacao: 'ausente', numero: card, motivo: `não consegui ler o card ${card}: ${motivo.trim().slice(0, 200)}`, seguiuSemCard: true })
  const pendencias = lerPendencias(d.pasta)
  if (!(pendencias.ok && pendencias.valor.some((p) => p.titulo.startsWith(TITULO_DA_PENDENCIA_SEM_CARD)))) {
    acrescentarPendencias(d.pasta, [{ titulo: `${TITULO_DA_PENDENCIA_SEM_CARD} ${card}`, motivo: `A leitura do card ${card} falhou (${motivo.trim().slice(0, 200)}) e o Jean mandou seguir sem ele: a documentação desta atividade foi feita sem o que o time escreveu no card. Conferir o card e documentar à mão o que faltar.`, nivel: 'corrige' }])
  }
  d.registrar('Card do Azure', `Seguiu sem o card ${card} por ordem do Jean (${motivo.trim().slice(0, 200)}); pendência registrada.`)
  return { ok: true, linha: `\n\n**Card do Azure:** ⚠ não consegui ler o card ${card}; seguiu sem ele por ordem do Jean (pendência registrada).` }
}
