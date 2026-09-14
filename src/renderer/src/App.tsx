import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  Anexo,
  CategoriaDeAssuntos,
  ConversaResumo,
  ItemDeHistorico,
  ItemDoAssunto,
  ToolRequest
} from '../../shared/types'
import { categoriaDoDocumento, iconeDaCategoria } from '../../shared/documentos'
import { categoriaDoAnexo, formatarTamanho, validarAnexos } from '../../shared/anexos'
import type { MikoshiRuntime } from './ilha/useMikoshiRuntime'
import { useTransporte } from './transporte/useTransporte'
import ToolCard from './components/ToolCard'
import CartaoDecisao, { type ItemDecisao } from './components/CartaoDecisao'
import Markdown from './components/Markdown'
import BarraAssuntos from './components/BarraAssuntos'
import { usePerguntasAbertas } from './ilha/perguntas/usePerguntasAbertas'
import { useGatesDoPlano } from './ilha/plano/useGatesDoPlano'
import { ContextoFocoChat, type AlvoFocoChat } from './ilha/perguntas/contextoFocoChat'
import {
  IconeAjustes,
  IconeAnexar,
  IconeCheck,
  IconeCopiar,
  IconeFechar,
  IconeMicrofone,
  IconeParar,
  IconeResponder,
  IconeSom
} from './components/Icones'
import { trechoParaResposta } from './components/acoesDaFala'
import { completar, sugestoes, type Comando } from './components/comandos'
import MenuDeComandos from './components/MenuDeComandos'
import {
  IconeConversas,
  IconeMais,
  IconeMenu,
  IconeSeta,
  IconeSino,
  IconeTerminal,
  IconeVps
} from './components/IconesConversas'
import { IconePorTipo } from './ilha/documentos/IconesDocumento'
import { nomeAcao, nomeCurto } from './components/nomesFerramentas'
import { usePalcoRedimensionavel } from './ilha/palco/usePalcoRedimensionavel'
import AlcaRedimensionar from './ilha/palco/AlcaRedimensionar'
import type { FaixaAoVivo } from './ilha/faixaAoVivo'
import FaixaAoVivoView from './components/FaixaAoVivo'

/** Quantas conversas abertas nesta sessão do app cabem na fileira de abas (item 7, G.13). */
const ABAS_MAX = 6

/** Cap defensivo: sessões de voz longas nunca disparam 'nova-conversa'. */
const ITENS_MAX = 400

/** Mesma união de `modelo-trocado` (shared/types.ts) — local para o renderer não importar `roteador.ts` (arquivo do main). */
type Esforco = 'low' | 'medium' | 'high' | null

type ChatItem =
  | {
      id: number
      kind: 'user'
      text: string
      porVoz?: boolean
      /** `null` só numa conversa retomada (item 7) cuja transcrição não tinha o timestamp — melhor esforço, nunca inventado. */
      em: number | null
      /**
       * G.13 §10: as fichas do balão. `miniatura` (data URL) só existe
       * quando enviado NESTA sessão e é imagem — o histórico retomado
       * (`converterItensDeHistorico`) só tem nome/mime, "a ficha só de
       * nome" que a §10 pede.
       */
      anexos?: Array<{ nome: string; mime: string; miniatura?: string }>
      /**
       * G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — o Jean clicou
       * "responder" numa fala dela antes de mandar esta: `trecho` é o que a
       * citação `↳ «trecho»` mostra acima do texto. Vem de `respostaPendente`
       * no envio ao vivo, ou de `ItemDeHistorico.respostaA` numa conversa
       * retomada (`converterItensDeHistorico`, abaixo).
       */
      respostaA?: { trecho: string }
    }
  | {
      id: number
      kind: 'assistant'
      text: string
      done: boolean
      modelo: string | null
      esforco: Esforco
      /** Nome curto de cada ferramenta usada no turno, na ordem das chamadas — o rodapé (item 4) agrupa em etiquetas via `nomesFerramentas.ts`. */
      ferramentas: string[]
      duracaoMs?: number
      /** G.13 item 5: quando o item nasceu — dá o "hoje 23:41"/"ontem 21:10" do rodapé. `null`, ver o comentário de `kind: 'user'`. */
      em: number | null
    }
  | {
      id: number
      kind: 'arquiteta'
      /**
       * G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — o bloco ARQUITETA:
       * `consultaId` é o `id` do evento `consulta-arquiteta` (chave de
       * dedupe para achar este item de novo quando `pensando` vira
       * `respondeu`/`erro` — nunca o `ChatItem.id`, que é só desta tela).
       * Nasce em `pensando` (`text` vazio, "a arquiteta está olhando…" é
       * desenhado direto no render, não guardado aqui) logo depois da
       * bolha do Jean com o `/arquiteta …`; nunca entra na transcrição
       * retomada (`converterItensDeHistorico`) — reabrir a conversa não a
       * traz de volta, aceito na rodada (docs/G20-AJUSTES-DE-INTERFACE.md
       * §4).
       */
      consultaId: string
      /** G.20 §7 (docs/G20-AJUSTES-DE-INTERFACE.md §7): `null` é o MODO GERAL — o pin sai só "ARQUITETA", sem " · apelido". */
      apelido: string | null
      pergunta: string
      estado: 'pensando' | 'respondeu' | 'erro'
      text: string
      em: number | null
    }
  | {
      id: number
      kind: 'tool'
      request: ToolRequest
      state: 'pending' | 'approved' | 'denied'
      em: number
    }
  | { id: number; kind: 'note'; text: string; error?: boolean; em: number | null }
  /**
   * G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): o cartão de decisão —
   * `chave` (`pergunta:<apelido>:<id>` ou `gate:<apelido>`) é a chave de
   * dedupe usada pelos dois `useEffect`s que hidratam esta lista a partir
   * de `usePerguntasAbertas`/`useGatesDoPlano` (ver mais abaixo); o resto
   * dos campos é `ItemDecisao` (`components/CartaoDecisao.tsx`).
   */
  | ({ id: number; kind: 'decisao'; chave: string; em: number } & ItemDecisao)

let nextId = 1

/** 2100 → "2,1s" — vírgula decimal, não ponto (G.11 §3, o pin da resposta). */
function formatDuracao(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace('.', ',')}s`
}

/** hh:mm com zero à esquerda — usado pelas notas discretas (G.13 item 5). `null` (item 7: conversa retomada sem timestamp) devolve string vazia. */
function hora(em: number | null): string {
  if (em == null) return ''
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * "hoje 23:41" / "ontem 21:10" / "10/09 21:10" — o dia e hora embaixo do
 * balão do Jean (item 3) e no rodapé da fala dela (item 4). Compara pelo
 * calendário local, não por 24h corridas: 23h59 de ontem para 00h01 de hoje
 * já é "ontem"/"hoje", não "há 2 minutos". `null`, ver o comentário de `hora`.
 */
function formatarDiaHora(em: number | null): string {
  if (em == null) return ''
  const d = new Date(em)
  const agora = new Date()
  const mesmoDia = (a: Date, b: Date): boolean =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  if (mesmoDia(d, agora)) return `hoje ${hora(em)}`
  const ontem = new Date(agora)
  ontem.setDate(ontem.getDate() - 1)
  if (mesmoDia(d, ontem)) return `ontem ${hora(em)}`
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hora(em)}`
}

/**
 * "há 2 min" / "há 3 h" / "hoje 21:10" (24h+) — a segunda linha de cada
 * conversa na lista (item 7): perto o bastante para contar em minutos/horas,
 * longe o bastante para virar a mesma leitura dia+hora do resto do chat.
 */
/** `PerguntaAberta.em`/`GateDoPlano.em` (ISO, opcional) → epoch ms — sem data válida, "agora" (nunca inventa uma hora passada). */
function emNumerico(em?: string): number {
  if (!em) return Date.now()
  const t = Date.parse(em)
  return Number.isNaN(t) ? Date.now() : t
}

function haQuanto(em: number): string {
  const diffMin = Math.floor((Date.now() - em) / 60_000)
  if (diffMin < 1) return 'agora'
  if (diffMin < 60) return `há ${diffMin} min`
  const diffH = Math.floor(diffMin / 60)
  if (diffH < 24) return `há ${diffH} h`
  return formatarDiaHora(em)
}

/**
 * `ItemDeHistorico[]` (o que `conversas.ts` converteu da transcrição real,
 * item 7) → `ChatItem[]` (a forma que este componente já sabe desenhar).
 * `ferramentas` do item `mikoshi` já chega em nome curto — mesma convenção
 * de `ferramentasTurnoRef` ao vivo (ver `nomeCurtoDeFerramenta` em
 * `src/main/conversas.ts`) — por isso passa direto para `etiquetasFerramentas`.
 */
function converterItensDeHistorico(itens: ItemDeHistorico[]): ChatItem[] {
  return itens.map((item) => {
    switch (item.tipo) {
      case 'jean':
        return {
          id: nextId++,
          kind: 'user',
          text: item.texto,
          porVoz: item.porVoz,
          em: item.em,
          // G.13 §10: histórico retomado — só nome/mime, nunca miniatura (o conteúdo não volta do histórico).
          ...(item.anexos && item.anexos.length > 0 ? { anexos: item.anexos } : {}),
          // G.20 §3: a citação sobrevive à retomada — o marcador já saiu do
          // texto do lado do main (`conversas.ts`), `respostaA` é só o que resta.
          ...(item.respostaA ? { respostaA: item.respostaA } : {})
        }
      case 'mikoshi':
        return {
          id: nextId++,
          kind: 'assistant',
          text: item.texto,
          done: true,
          modelo: null,
          esforco: null,
          ferramentas: item.ferramentas,
          em: item.em
        }
      case 'nota':
        return { id: nextId++, kind: 'note', text: item.texto, em: item.em }
    }
  })
}

/**
 * "pesquisou no Google · leu a atividade (4×)" vira duas etiquetas
 * separadas, não uma frase só — uma por ferramenta distinta usada no turno,
 * na ordem em que apareceu primeiro, com contagem quando repetiu (item 4).
 * `ToolSearch` nunca aparece: `nomeAcao` devolve `null` para ela.
 */
function etiquetasFerramentas(ferramentas: string[]): string[] {
  const ordem: string[] = []
  const contagem = new Map<string, number>()
  for (const f of ferramentas) {
    if (!contagem.has(f)) ordem.push(f)
    contagem.set(f, (contagem.get(f) ?? 0) + 1)
  }
  const etiquetas: string[] = []
  for (const chave of ordem) {
    const nome = nomeAcao(chave, contagem.get(chave) ?? 1)
    if (nome) etiquetas.push(nome)
  }
  return etiquetas
}

type Props = {
  /**
   * Ausente na mesa (docs/G9-CABINE.md §4 9.5): microfone, escuta contínua e
   * captura do PC são exclusivos do Electron (useMikoshiRuntime.ts fala com
   * `navigator.mediaDevices`, que não existe do lado de fora). Desde o G.13
   * (docs/G13-PALCO-NO-USO-REAL.md, item 1) os controles de voz saíram do
   * cabeçalho para o card O AGORA do trilho; desde o G.14 onda 3
   * (docs/G14-REVISAO-DO-FRONTEND.md §2 item 7) O AGORA virou CONFIGURAÇÃO e
   * "falar" voltou ao cabeçalho como ícone fantasma — é por isso que
   * `runtime` volta a ser lido diretamente aqui (o `Medidor` do rodapé já
   * precisava dele). O resto do chat (histórico, envio, ferramentas) é o
   * MESMO código para os dois hospedeiros, e é essa reutilização que faz a
   * 9.5 não duplicar `App.tsx`.
   */
  runtime?: MikoshiRuntime
  /** false: o componente segue montado (o áudio não pode parar), só não desenha nada. */
  visivel: boolean
  /**
   * G.11 (docs/G11-LINHA-DE-PASSOS.md §3): a Ilha passa `true` — o cartão de
   * confirmação mora no painel PENDÊNCIAS do trilho, não no fluxo do chat.
   * A mesa não passa nada: sem trilho lá, o `ToolCard` continua inline, como
   * sempre foi (docs/G9-CABINE.md §4 9.5).
   */
  pendenciasForaDoChat?: boolean
  /**
   * G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 1;
   * docs/G14-AUDITORIA.md §11): a faixa "ao vivo" do cabeçalho — LED na cor
   * do status, "há mm:ss", a frase da fase em curso (ou o rótulo de status)
   * e o pin ferramenta·modelo·esforço. O que `PainelAgora.tsx` desenhava
   * dentro da aba O AGORA da dock; agora é lido de relance sem clique
   * nenhum, ao lado do wordmark MIKOSHI. A Ilha monta com
   * `faixaAoVivo.ts#montarFaixaAoVivo` (vitrine/status/relógio, que só ela
   * tem os hooks para calcular); a mesa monta a MESMA função com os próprios
   * `useVitrine`/`useStatusLinha`/`useRelogioDeFase` (`Mesa.tsx`) — os dois
   * lados leem a MESMA fórmula, nunca duas contas separadas (§0.3.2).
   * Ausente: a faixa não desenha nada (não deveria acontecer nos dois
   * hospedeiros de verdade, mas o componente não trava sem ela).
   */
  agora?: FaixaAoVivo
  /**
   * G.14 onda 3: fechar vira ícone fantasma no cabeçalho (achado §11a — "some
   * o botão duplicado", o de dentro da antiga PainelAgora). Só a Ilha passa
   * (`fecharPalco`, Ilha.tsx) — a mesa é uma página persistente, sem "fechar"
   * que faça sentido (sair da mesa é fechar a aba do navegador).
   */
  onFechar?: () => void
  /**
   * O conteúdo das abas avisos/configuração da dock lateral — pronto, vindo
   * de fora. A Ilha monta `Configuracao`/`PainelAvisos` (precisam de
   * `runtime` e dos hooks da ilha, que este componente não tem) e passa
   * aqui; a mesa não passa nada, e sem a prop só o ícone "conversas" aparece
   * no cabeçalho — a dock nunca fica com uma aba sem conteúdo nenhum atrás
   * dela.
   */
  dock?: {
    /** G.14 onda 3: era `agora` (O AGORA) — a aba virou CONFIGURAÇÃO (`Configuracao.tsx`), ícone engrenagem mantido. */
    configuracao?: React.ReactNode
    avisos?: {
      conteudo: React.ReactNode
      /** O `em` de cada aviso da vitrine — só o necessário para o selo de não lidos (comparado a `vistoAte`, estado local deste componente). */
      ems: number[]
    }
    /**
     * G.13 item 3 (docs/G13-PALCO-NO-USO-REAL.md §7): a quarta aba da dock —
     * o navegador de arquivos da VPS (`ExploradorVps`), à mão com ou sem
     * atividade selecionada. Só a Ilha passa (canais só-locais, ver
     * `transporte/tipo.ts`); a mesa não, e sem a prop o ícone nem aparece —
     * mesma regra de `agora`/`avisos`.
     */
    vps?: React.ReactNode
    /**
     * G.13 §7 fase B (docs/G13-PALCO-NO-USO-REAL.md): a quinta aba da dock —
     * o terminal embutido (`PainelTerminal`, local + VPS, cada um um
     * pseudo-terminal de verdade). Mesma regra de `vps`: só a Ilha passa
     * (canais só-locais), a mesa nunca vê o ícone.
     */
    terminal?: React.ReactNode
  }
  /**
   * G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): "DOCUMENTO vira lista; o
   * documento abre numa aba do chat". O ESTADO (quais abas, qual está
   * ativa) mora na Ilha — ela é quem sabe montar o visualizador certo
   * (precisa dos canais só-locais da VPS) — e desce aqui como prop, no
   * mesmo molde de `dock` acima. A mesa não passa nada: sem a prop, nenhuma
   * aba de documento aparece e o chat funciona exatamente como sempre.
   */
  documentos?: {
    abertos: Array<{ caminho: string; nome: string }>
    /** O caminho do documento com a aba ativa — `null` quando o chat está em foco. */
    ativo: string | null
    onFocar: (caminho: string) => void
    /** Fechar a aba ativa volta para a conversa (a Ilha zera `ativo` quando o caminho fechado era o ativo). */
    onFechar: (caminho: string) => void
    /** Clicar numa aba de conversa (ou abrir/começar uma) volta ao chat — chamado daqui, nunca decidido pela Ilha sozinha. */
    onVoltarConversa: () => void
    /** O visualizador do documento ativo, já montado (`VisualizadorDocumento`) — `null` quando `ativo` é `null`, mas aí este componente nem olha para cá. */
    conteudo: React.ReactNode
  }
  /**
   * G.24 §3.G (docs/G24-ANALISE-DE-USO-E-UX.md, "falar com a atividade que
   * está rodando"): a atividade selecionada no
   * card FASES (a Ilha deriva de `useContextoDaDock`, `origem: 'viva'` —
   * mesma fonte 1 do `dock` acima) QUANDO ela está EXECUTANDO
   * (`ResumoAtividade.estado === 'executando'`) — habilita o botão "recado"
   * do rodapé. `null`/ausente: sem seleção, seleção do backlog, ou
   * selecionada mas não executando (spec, aguardando-ok, concluída...) — o
   * gesto some. Só a Ilha passa; a mesa não tem card FASES nem contexto de
   * dock, então não passa nada, como `dock`/`documentos` acima.
   */
  atividadeExecutando?: { apelido: string } | null
}

/**
 * O painel de chat — reaproveitado tanto pela ilha (docs/G7.7-OVERLAY.md,
 * `runtime` presente, transporte IPC) quanto pela mesa (docs/G9-CABINE.md §4
 * 9.5, sem `runtime`, transporte WebSocket via `useTransporte()`). Quando
 * `visivel` é false continua montado (retorna null), porque só o áudio
 * (runtime, num hook à parte) precisa sobreviver ao chat fechado — o
 * histórico da conversa pode perfeitamente ser recriado ao reabrir, mas o
 * INSTANTE de reabrir com a tela em branco pareceria um bug.
 */
function App({
  runtime,
  visivel,
  pendenciasForaDoChat,
  agora,
  onFechar,
  dock,
  documentos,
  atividadeExecutando
}: Props): React.JSX.Element | null {
  const transporte = useTransporte()
  const [items, setItems] = useState<ChatItem[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [activity, setActivity] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  // G.13 §10 (docs/G13-PALCO-NO-USO-REAL.md §10): a fila de anexos pendentes
  // — a chave fantasma e o `onPaste` do campo alimentam o mesmo estado; o
  // Enviar lê `anexosPendentes` junto do texto, e limpa os dois juntos.
  const [anexosPendentes, setAnexosPendentes] = useState<Anexo[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const errosDeAnexo = validarAnexos(anexosPendentes)
  const haAnexoInvalido = errosDeAnexo.some((e) => e !== null)
  /**
   * G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — "responder": qual fala
   * dela o Jean marcou para responder, ficha acima do campo (mesma
   * linguagem de `anexosPendentes`, uma só por vez — clicar "responder" de
   * novo troca o alvo, nunca empilha). `id` é o `ChatItem.id` (não sai no
   * pedido, só decide qual balão dela mostra o botão já apertado — hoje sem
   * indicação própria, deixado para uma rodada futura); `trecho` é o que
   * viaja em `respostaA` e o que a ficha/citação mostram.
   */
  const [respostaPendente, setRespostaPendente] = useState<{ id: number; trecho: string } | null>(
    null
  )
  /**
   * G.24 §3.G — "recado": a ficha "para a Arquiteta do <apelido>" nasce
   * DESLIGADA de propósito (a decisão do Jean no doc) — um clique no botão
   * "recado" do rodapé liga, Esc ou o × desliga. Enquanto ligada, Enviar
   * muda de canal inteiro (ver `send()`, abaixo): não é chat, é o canal de
   * recado (`transporte.recadoTrabalho`), sem passar pela Mikoshi.
   */
  const [recadoAtivo, setRecadoAtivo] = useState(false)
  // A seleção do card FASES muda (ou some) por baixo do campo — a ficha
  // não pode continuar apontando para um alvo que não é mais o selecionado
  // nem "executando" (ex.: a fase fechou enquanto o Jean digitava).
  useEffect(() => {
    setRecadoAtivo(false)
  }, [atividadeExecutando?.apelido])
  /** G.20 §3 — "copiar, formatado": qual balão dela mostra o check por 1,5s depois do clique. */
  const [copiadoId, setCopiadoId] = useState<number | null>(null)
  /** G.20 §3 — "ouvir": qual balão dela está sendo lido agora (`case 'leitura'` no `onEvent`, abaixo). Só um por vez — o main já garante isso do lado dele. */
  const [leituraId, setLeituraId] = useState<number | null>(null)
  // --- G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): o menu de comandos
  // de barra (`/arquiteta`) — `apelidos` vem do evento `projetos` (pedido
  // no mount, junto de `listarConversas`), `menuComandosAberto`/
  // `comandoAtivo` são o estado do popover (`MenuDeComandos.tsx` não tem
  // estado próprio, só desenha). `textareaRef`: o Ctrl+Espaço
  // (`atalho-ctrl-espaco`) e a escolha de um item precisam focar o campo
  // de volta sem um `id`/seletor — a mesma referência direta que
  // `documentosRef`/`abaDockRef` usam para escapar de fechadura obsoleta
  // dentro do assinante de `onEvent` (deps `[]`, montado uma vez só). ---
  const [apelidos, setApelidos] = useState<string[]>([])
  const [menuComandosAberto, setMenuComandosAberto] = useState(false)
  const [comandoAtivo, setComandoAtivo] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const draftRef = useRef(draft)
  useEffect(() => {
    draftRef.current = draft
  }, [draft])
  /** A sugestão atual — recalculada a cada render (função pura e barata, sem `useMemo`: não há nada caro aqui). `null` fecha o popover. */
  const sugestaoComando = sugestoes(draft, apelidos)
  /**
   * Troca o rascunho E decide o menu no MESMO gesto — "abre sozinho quando
   * `sugestoes(...)` não é `null` (cada onChange)" do jeito mais direto:
   * dentro do próprio evento que mudou o texto, não um `useEffect`
   * observando `draft` (que disparava `setState` de dentro de um efeito só
   * para espelhar um cálculo que já cabe aqui — o Lint de Regras dos Hooks
   * reprova isso, e com razão: um efeito é para sincronizar com algo de
   * FORA do React, não para repetir um cálculo puro). Usada pelo `onChange`
   * do campo E por `escolherComando` (abaixo) — completar também troca o
   * rascunho e precisa da mesma decisão (ex.: completar o comando abre o
   * nível apelido na hora, sem esperar outra tecla).
   */
  function definirRascunho(novo: string): void {
    // G.22: a lista de apelidos só era pedida no mount — projeto registrado
    // com o app aberto (ctrle2, 2026-09-13) não aparecia no menu até
    // reiniciar. Repede ao DIGITAR a barra inicial: um pedido por abertura do
    // menu, e a resposta chega antes da segunda tecla.
    if (novo === '/' && !draftRef.current.startsWith('/')) transporte.listarProjetos()
    setDraft(novo)
    if (sugestoes(novo, apelidos) && novo.startsWith('/')) {
      setMenuComandosAberto(true)
      setComandoAtivo(0)
    } else {
      setMenuComandosAberto(false)
    }
  }
  /** Clique OU Enter/Tab do campo escolhendo um item — nunca envia. */
  function escolherComando(item: Comando | string): void {
    definirRascunho(completar(draft, item))
    textareaRef.current?.focus()
  }
  /**
   * G.20 §4.2 (docs/G20-AJUSTES-DE-INTERFACE.md §4.2) — achado de
   * 2026-09-13: o `case 'atalho-ctrl-espaco'` do assinante de `onEvent`
   * (deps `[]`, mais abaixo) só ENFILEIRA um pedido aqui — cada
   * Ctrl+Espaço soma 1. Antes, o `case` tentava focar/decidir na hora, mas
   * o evento chega no MESMO lote IPC que o `abrir-chat` que torna `visivel`
   * true: nesse instante o React ainda não re-renderizou, `textareaRef.
   * current` era `null` e o pedido se perdia (o palco abria e mais nada).
   * `pedidoAtendidoRef` guarda o último pedido já tratado pelo `useEffect`
   * abaixo — evita atender o mesmo número duas vezes quando `visivel`
   * muda de novo sem um Ctrl+Espaço novo.
   */
  const [pedidoDeComandos, setPedidoDeComandos] = useState(0)
  const pedidoAtendidoRef = useRef(0)
  useEffect(() => {
    if (pedidoAtendidoRef.current === pedidoDeComandos) return
    const campo = textareaRef.current
    if (!campo) {
      // Palco ainda invisível (ou, já visível, a aba de documento tomou o
      // lugar do campo — `visivel` na guarda evita voltar da aba de
      // documento sozinho enquanto o palco nem apareceu) — não marca como
      // atendido: quando `visivel` (ou `documentos?.ativo`) mudar, o
      // efeito roda de novo e tenta outra vez. Sem isso, um Ctrl+Espaço
      // com o palco fechado abria o palco e não fazia mais nada (achado de
      // 2026-09-13, defeito #1).
      if (visivel && documentos?.ativo) documentosRef.current?.onVoltarConversa()
      return
    }
    pedidoAtendidoRef.current = pedidoDeComandos
    campo.focus()
    if (draftRef.current === '') {
      // `definirRascunho` (não `setDraft` direto) porque é ela quem decide
      // abrir o menu — o comentário antigo citava um `useEffect` de
      // `[draft, apelidos]` que já não existe; sem chamar `definirRascunho`
      // aqui, o `/` aparecia no campo e o menu ficava fechado (achado de
      // 2026-09-13, defeito #2).
      definirRascunho('/')
    } else if (draftRef.current.startsWith('/')) {
      setMenuComandosAberto(true)
      setComandoAtivo(0)
    }
    // Só reage ao NÚMERO do pedido, à visibilidade do palco e à aba de
    // documento — nunca ao `draft` (lido de `draftRef`, de propósito: um
    // efeito que rerodasse a cada tecla digitada seria bug, não recurso) e
    // nunca à identidade de `definirRascunho`, recriada a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoDeComandos, visivel, documentos?.ativo])
  // G.13 §7 fase B: a largura da dock precisa ser medida em px, não em % —
  // `.mk-dock-lateral` é o próprio elemento cuja largura está animando
  // (0 → alvo) via `transition: width`, então uma % nele (ou no filho
  // `.mk-dock-lateral-inner`) giraria atrás de um alvo que muda quadro a
  // quadro. Medindo o card (estável — só a dock se move) e aplicando o pixel
  // já calculado, a transição funciona exatamente como a das outras abas
  // (mesma propriedade, 160ms). G.14 onda 2, achado #51/#52
  // (docs/G14-AUDITORIA.md): a largura em si não é mais fixa — vem de
  // `usePalcoRedimensionavel` (a mesma dupla clamp/persistir que `Ilha.tsx`
  // usa para esquerda/trilho/cabine, uma instância PRÓPRIA aqui porque o
  // `App` também roda na mesa, sem a Ilha por perto).
  const cardRef = useRef<HTMLDivElement>(null)
  const [larguraCard, setLarguraCard] = useState(0)
  const palcoDock = usePalcoRedimensionavel()

  // --- G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): os cartões de decisão
  // no chat — perguntas e gates do plano da Arquiteta. Instâncias PRÓPRIAS
  // de `usePerguntasAbertas`/`useGatesDoPlano` (sem Context: o território
  // deste agente em `Ilha.tsx`/`Mesa.tsx` é só a faixa "ao vivo", §D — ver o
  // comentário de `usePerguntasAbertas.ts`). Ilha e mesa montam `App` uma
  // vez cada, então isto não duplica pedido nenhum além do que já seria um
  // por hospedeiro — os dois lados escutam o MESMO evento do main. ---
  const perguntasAbertas = usePerguntasAbertas()
  const gatesDoPlano = useGatesDoPlano()
  /** As `chave`s (dedupe) já viradas item na última passada de cada efeito — não é histórico completo: um gate reaberto para o MESMO apelido depois de decidido vira um cartão NOVO (ver os dois efeitos abaixo). */
  const perguntasVistasRef = useRef<Set<string>>(new Set())
  const gatesVistosRef = useRef<Set<string>>(new Set())
  /** Onde cada cartão de decisão está no DOM agora — `focarNoChat` rola/destaca por aqui quando a aba AVISOS manda "abrir". */
  const decisaoRefs = useRef<Map<number, HTMLDivElement>>(new Map())
  const [destacadoId, setDestacadoId] = useState<number | null>(null)

  useEffect(() => {
    const atuais = new Set(perguntasAbertas.perguntas.map((p) => `pergunta:${p.apelido}:${p.id}`))
    const novas = perguntasAbertas.perguntas.filter(
      (p) => !perguntasVistasRef.current.has(`pergunta:${p.apelido}:${p.id}`)
    )
    if (novas.length > 0) {
      setItems((prev) => [
        ...prev,
        ...novas.map((p) => ({
          id: nextId++,
          kind: 'decisao' as const,
          tipo: 'pergunta' as const,
          chave: `pergunta:${p.apelido}:${p.id}`,
          apelido: p.apelido,
          dados: p,
          aberta: true,
          em: emNumerico(p.em)
        }))
      ])
    }
    // Sumiu da lista sem que ESTE cartão tivesse mandado a resposta — o
    // Jean respondeu por voz; `CartaoDecisao` decide a frase, aqui só
    // desliga `aberta`.
    setItems((prev) =>
      prev.map((item) =>
        item.kind === 'decisao' &&
        item.tipo === 'pergunta' &&
        item.aberta &&
        !atuais.has(item.chave)
          ? { ...item, aberta: false }
          : item
      )
    )
    perguntasVistasRef.current = atuais
  }, [perguntasAbertas.perguntas])

  useEffect(() => {
    const atuais = new Set(gatesDoPlano.gates.map((g) => `gate:${g.apelido}`))
    const novos = gatesDoPlano.gates.filter((g) => !gatesVistosRef.current.has(`gate:${g.apelido}`))
    if (novos.length > 0) {
      setItems((prev) => [
        ...prev,
        ...novos.map((g) => ({
          id: nextId++,
          kind: 'decisao' as const,
          tipo: 'gate-plano' as const,
          chave: `gate:${g.apelido}`,
          apelido: g.apelido,
          dados: g,
          aberta: true,
          em: emNumerico(g.em)
        }))
      ])
    }
    setItems((prev) =>
      prev.map((item) =>
        item.kind === 'decisao' &&
        item.tipo === 'gate-plano' &&
        item.aberta &&
        !atuais.has(item.chave)
          ? { ...item, aberta: false }
          : item
      )
    )
    gatesVistosRef.current = atuais
  }, [gatesDoPlano.gates])

  /**
   * G.17 §A — a chave `abrir` de um aviso (`PainelAvisos.tsx`, via
   * `ContextoFocoChat`) chega aqui: fecha a dock sempre, e para
   * pergunta/gate rola até o cartão certo e o destaca por 1s. `concluida`
   * não tem para onde rolar por este agente (a LINHA DO TEMPO é território
   * combinado de `Ilha.tsx`/`Mesa.tsx`, só a faixa "ao vivo" aqui) — o
   * fechar a dock já é o fallback descrito em `contextoFocoChat.ts`.
   */
  // `useCallback` (não uma função solta): é o valor de um Context.Provider
  // logo abaixo (`ContextoFocoChat`) — sem isto, o linter do React Compiler
  // (`react-hooks/purity`) não consegue provar que o `Date.now()` de dentro
  // de `definirAbaDock` (chamado daqui) nunca roda DURANTE o render, só em
  // resposta a um clique (o mesmo `definirAbaDock` já é chamado por outros
  // handlers/efeitos sem essa reclamação — só a referência crua virando
  // `value` de um Provider é que confundia a análise estática).
  const focarNoChat = useCallback(
    (alvo: AlvoFocoChat): void => {
      definirAbaDock(null)
      if (alvo.tipo === 'concluida') return
      const prefixo =
        alvo.tipo === 'pergunta' ? `pergunta:${alvo.apelido}:` : `gate:${alvo.apelido}`
      // O mais recente primeiro: se já havia uma decidida e outra abriu
      // depois para o MESMO apelido, é a nova que importa.
      const item = [...items]
        .reverse()
        .find((i) => i.kind === 'decisao' && i.chave.startsWith(prefixo))
      if (!item) return
      decisaoRefs.current.get(item.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setDestacadoId(item.id)
      setTimeout(() => setDestacadoId((atual) => (atual === item.id ? null : atual)), 1000)
    },
    [items]
  )

  // --- Assuntos (G.19, docs/G19-ASSUNTOS.md §3.1) — a barra à esquerda do
  // chat. `recolhida` persiste em chave PRÓPRIA (`mikoshi.palco.tamanhos` é
  // de outra rodada em andamento na mesma janela de trabalho); padrão
  // `false` (falha de leitura — privado ou corrompido — cai no mesmo
  // padrão, nunca trava o primeiro render). ---
  const [assuntos, setAssuntos] = useState<{
    categorias: CategoriaDeAssuntos[]
    recentes: ItemDoAssunto[]
  }>({ categorias: [], recentes: [] })
  const [assuntosRecolhida, setAssuntosRecolhida] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mikoshi.assuntos.recolhida') === 'true'
    } catch {
      return false
    }
  })
  function alternarAssuntosRecolhida(): void {
    setAssuntosRecolhida((atual) => {
      const proximo = !atual
      try {
        localStorage.setItem('mikoshi.assuntos.recolhida', String(proximo))
      } catch {
        // privado/corrompido — o estado em memória desta sessão continua valendo, só não sobrevive a um reload.
      }
      return proximo
    })
  }
  const assuntoEmFoco = assuntos.recentes.find((i) => i.foco)

  // --- Conversas (G.13 item 7, docs/G13-PALCO-NO-USO-REAL.md §Onda 3) ---
  const [conversas, setConversas] = useState<ConversaResumo[]>([])
  const [conversaAtiva, setConversaAtiva] = useState<string | null>(null)
  /** As conversas abertas nesta sessão do app — a ativa entra sozinha (evento `conversas`); o Jean acrescenta mais pela lista. Teto de `ABAS_MAX`: a mais antiga cai fora quando uma nova nasce. */
  const [abasAbertas, setAbasAbertas] = useState<string[]>([])

  // --- A dock lateral: conversas/avisos/o agora, cada uma uma aba. Fechada
  // por padrão; selecionar a aba já aberta fecha de novo (o pedido do Jean:
  // "se não tem nenhuma selecionada, ela se fecha"). ---
  const [abaDock, setAbaDock] = useState<
    'conversas' | 'avisos' | 'configuracao' | 'vps' | 'terminal' | null
  >(null)
  /** O instante até onde os avisos já foram vistos — o selo do sino conta só o que chegou depois disso. */
  const [vistoAte, setVistoAte] = useState(0)
  const emsAvisos = dock?.avisos?.ems ?? []
  // Com a aba avisos aberta o selo fica sempre em 0 — é como um aviso que
  // chega nesse instante "já nasce visto" sem precisar de nenhum efeito
  // reagindo à lista. `vistoAte` só entra quando ela fecha (`definirAbaDock`
  // abaixo), e cobre o que chegou enquanto ela esteve aberta.
  const avisosNaoLidos = abaDock === 'avisos' ? 0 : emsAvisos.filter((em) => em > vistoAte).length

  // Espelha `abaDock` num ref (mesmo motivo de `modeloRef`/`esforcoRef` mais
  // abaixo): o assinante de eventos monta uma vez só (deps `[]`) e precisa
  // saber, no instante em que uma conversa abre, se a dock estava na aba
  // avisos SEM ler um `abaDock` velho de fechadura (stale closure).
  const abaDockRef = useRef<'conversas' | 'avisos' | 'configuracao' | 'vps' | 'terminal' | null>(
    null
  )

  function definirAbaDock(
    aba: 'conversas' | 'avisos' | 'configuracao' | 'vps' | 'terminal' | null
  ): void {
    if (abaDockRef.current === 'avisos' && aba !== 'avisos') setVistoAte(Date.now())
    abaDockRef.current = aba
    setAbaDock(aba)
  }

  function alternarAbaDock(
    aba: 'conversas' | 'avisos' | 'configuracao' | 'vps' | 'terminal'
  ): void {
    definirAbaDock(abaDockRef.current === aba ? null : aba)
  }

  // Refs (não state): lidos DENTRO do handler de eventos, registrado uma vez
  // só no mount (deps `[]`) — um `useState` lido direto ali leria sempre o
  // valor do primeiro render (stale closure). O pin de cada resposta (G.11
  // §3) precisa do modelo/esforço NO INSTANTE em que ela respondeu, não do
  // mais recente — por isso nem viram `useState`: nenhum chip global precisa
  // re-renderizar quando mudam, só o balão que nasce depois.
  const modeloRef = useRef<string | null>(null)
  const esforcoRef = useRef<Esforco>(null)
  const ferramentasTurnoRef = useRef<string[]>([])
  // G.13 §8: mesmo motivo de `abaDockRef` — o assinante de `onEvent` monta
  // uma vez só (deps `[]`) e precisa chamar `onVoltarConversa` da prop ATUAL
  // ao trocar de conversa, sem ler uma `documentos` velha de fechadura.
  const documentosRef = useRef(documentos)
  useEffect(() => {
    documentosRef.current = documentos
  }, [documentos])

  useEffect(() => {
    const unsubscribe = transporte.onEvent((evt) => {
      // Lidos AGORA, na chegada do evento — nunca dentro de um updater do
      // setItems: o React roda o updater depois, e um `turno-iniciado` que
      // chegasse antes zerava as ferramentas do turno (G.13, achado na
      // captura: rodapé das falas sem etiqueta nenhuma).
      const ferramentasNoEvento = [...ferramentasTurnoRef.current]
      const modeloNoEvento = modeloRef.current
      const esforcoNoEvento = esforcoRef.current
      switch (evt.kind) {
        case 'session-init':
          modeloRef.current = evt.model
          break

        case 'modelo-trocado':
          // O pin de cada resposta precisa refletir quem respondeu de fato:
          // sem isso, uma resposta ruim viraria mistério — o Jean não
          // saberia se ela errou ou se o roteador escolheu um modelo fraco
          // demais. Só o `ref`: nenhum chip global precisa re-renderizar por
          // isso — cada balão lê o par modelo·esforço no instante em que
          // nasce (ver `text-delta` abaixo).
          modeloRef.current = evt.modelo
          esforcoRef.current = evt.esforco
          break

        case 'turno-iniciado':
          ferramentasTurnoRef.current = []
          break

        case 'voz-transcrito':
          if (evt.texto) {
            setItems((prev) => [
              ...prev,
              { id: nextId++, kind: 'user', text: evt.texto, porVoz: true, em: Date.now() }
            ])
            setBusy(true)
          } else {
            // Sem repetir o aviso: várias tentativas seguidas viravam uma
            // parede de "não entendi" no meio da conversa.
            setItems((prev) => {
              const ultimo = prev[prev.length - 1]
              if (ultimo?.kind === 'note' && ultimo.text.startsWith('não entendi')) return prev
              return [
                ...prev,
                { id: nextId++, kind: 'note', text: 'não entendi — tente de novo', em: Date.now() }
              ]
            })
          }
          break

        case 'nota':
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'note', text: evt.texto, em: Date.now() }
          ])
          break

        // G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — o alto-falante de
        // uma fala dela: 'lendo' acende o ícone "parar" (ciano) NAQUELE
        // balão, 'fim' apaga — mas só se for o MESMO id (uma leitura nova
        // já reemitiu 'lendo' com o id dela antes de qualquer 'fim' da
        // anterior chegar, então um 'fim' atrasado nunca apaga a leitura
        // certa por engano).
        case 'leitura':
          setLeituraId((atual) => {
            if (evt.estado === 'lendo') return Number(evt.id)
            return atual === Number(evt.id) ? null : atual
          })
          break

        // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — resposta a
        // `listarProjetos()` (pedida no mount, abaixo): os apelidos que
        // alimentam o segundo nível do menu de `/`.
        case 'projetos':
          setApelidos(evt.apelidos)
          break

        // G.20 §4 — uma consulta `/arquiteta`: 'pensando' nasce um item
        // NOVO logo depois da bolha do Jean (a ordem de chegada garante
        // isso — o evento só sai depois que o main já processou o
        // `chat:send`); 'respondeu'/'erro' acham o mesmo item pelo
        // `consultaId` (o `id` do evento, nunca o `ChatItem.id` — este é
        // só desta tela) e atualizam no lugar, sem mexer na posição.
        case 'consulta-arquiteta':
          setItems((prev) => {
            if (evt.estado === 'pensando') {
              return [
                ...prev,
                {
                  id: nextId++,
                  kind: 'arquiteta',
                  consultaId: evt.id,
                  apelido: evt.apelido,
                  pergunta: evt.pergunta,
                  estado: 'pensando',
                  text: '',
                  em: Date.now()
                }
              ]
            }
            return prev.map((item) =>
              item.kind === 'arquiteta' && item.consultaId === evt.id
                ? { ...item, estado: evt.estado, text: evt.texto ?? '' }
                : item
            )
          })
          break

        // G.20 §4.2 (docs/G20-AJUSTES-DE-INTERFACE.md §4.2) — correção de
        // 2026-09-13: o atalho global Ctrl+Espaço só ENFILEIRA o pedido
        // aqui (`setPedidoDeComandos`); quem foca o campo e decide o que
        // fazer com o rascunho é o `useEffect` de `pedidoDeComandos`, perto
        // de `escolherComando` acima — ele roda DEPOIS do React
        // re-renderizar, com `textareaRef`/`visivel` já atualizados. Fazer
        // isso direto AQUI (como antes) falhava: este assinante de
        // `onEvent` monta uma vez só (deps `[]`), e o evento
        // `atalho-ctrl-espaco` chega no MESMO lote IPC que o `abrir-chat`
        // que torna `visivel` true — nesse instante `textareaRef.current`
        // ainda era `null` e o pedido se perdia.
        case 'atalho-ctrl-espaco':
          setPedidoDeComandos((n) => n + 1)
          break

        case 'panico':
          // Ctrl+Alt+P: cala a fala (voz-silenciar chega junto, tratado no
          // runtime), cancela qualquer gravação e destrava a UI na hora.
          setBusy(false)
          setActivity(null)
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'note', text: 'pânico — tudo interrompido', em: Date.now() }
          ])
          break

        case 'nova-conversa':
          setItems([])
          setBusy(false)
          setActivity(null)
          setRespostaPendente(null)
          setLeituraId(null)
          // G.13 §8: nova conversa também volta do documento para o chat —
          // não faria sentido nascer uma conversa vazia atrás de uma aba de
          // documento ainda aberta.
          documentosRef.current?.onVoltarConversa()
          break

        case 'assuntos':
          setAssuntos({ categorias: evt.categorias, recentes: evt.recentes })
          break

        case 'conversas':
          setConversas(evt.lista)
          setConversaAtiva(evt.ativa)
          if (evt.ativa) {
            const ativa = evt.ativa
            setAbasAbertas((prev) => {
              if (prev.includes(ativa)) return prev
              const proxima = [...prev, ativa]
              // A mais antiga (não a ativa, que acabou de entrar) cai fora —
              // "fechar a aba só tira da barra, não apaga nada" vale aqui
              // também: a conversa continua existindo, só sai da fileira.
              return proxima.length > ABAS_MAX ? proxima.slice(proxima.length - ABAS_MAX) : proxima
            })
          }
          break

        case 'conversa-aberta':
          setItems(converterItensDeHistorico(evt.itens).slice(-ITENS_MAX))
          setBusy(false)
          setActivity(null)
          setRespostaPendente(null)
          setLeituraId(null)
          definirAbaDock(null)
          // G.13 §8: trocar de conversa volta para o chat — mesma regra do
          // clique numa aba de conversa (§8: "clicar numa aba de conversa
          // volta ao chat"), coberta aqui também para a retomada por voz e
          // pela lista da dock, não só pelo clique direto na aba.
          documentosRef.current?.onVoltarConversa()
          break

        case 'assumir-pronto':
          // G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12): abre a dock na
          // aba TERMINAL — `PainelTerminal` (assinatura própria do MESMO
          // evento, `useAssumirPedido.ts`) é quem seleciona a opção `vps`
          // e manda o comando de retomar. Com erro (sem sessão conhecida,
          // ou projeto não registrado), não abre nada — a regra do §12.
          if (!evt.erro) definirAbaDock('terminal')
          break

        case 'backup-feito':
          setItems((prev) => [
            ...prev,
            {
              id: nextId++,
              kind: 'note',
              text: `cópia guardada de ${evt.arquivos.map((a) => a.split(/[\\/]/).pop()).join(', ')}`,
              em: Date.now()
            }
          ])
          break

        case 'text-delta':
          setActivity(null)
          setItems((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant' && !last.done) {
              return [...prev.slice(0, -1), { ...last, text: last.text + evt.text }]
            }
            return [
              ...prev,
              {
                id: nextId++,
                kind: 'assistant',
                text: evt.text,
                done: false,
                modelo: modeloNoEvento,
                esforco: esforcoNoEvento,
                ferramentas: ferramentasNoEvento,
                em: Date.now()
              }
            ]
          })
          break

        case 'block-done':
          setItems((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant' && !last.done) {
              return [...prev.slice(0, -1), { ...last, done: true }]
            }
            return prev
          })
          break

        case 'tool-start':
          setActivity(evt.toolName)
          ferramentasTurnoRef.current = [...ferramentasTurnoRef.current, nomeCurto(evt.toolName)]
          setItems((prev) => {
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant' && !last.done) {
              return [...prev.slice(0, -1), { ...last, done: true }]
            }
            return prev
          })
          break

        case 'tool-request':
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'tool', request: evt.request, state: 'pending', em: Date.now() }
          ])
          break

        case 'tool-resolved':
          setItems((prev) =>
            prev.map((item) =>
              item.kind === 'tool' && item.request.id === evt.id && item.state === 'pending'
                ? { ...item, state: evt.approved ? 'approved' : 'denied' }
                : item
            )
          )
          break

        case 'turn-done':
          setBusy(false)
          setActivity(null)
          setItems((prev) => {
            let next = prev
            const last = prev[prev.length - 1]
            if (last && last.kind === 'assistant') {
              // O turno inteiro fechou: a lista de ferramentas usadas pode
              // ter crescido depois que este balão nasceu (mais de uma
              // ferramenta no mesmo turno) — grava a lista completa aqui,
              // junto da duração, em vez do instantâneo da criação.
              next = [
                ...prev.slice(0, -1),
                {
                  ...last,
                  done: true,
                  ferramentas: ferramentasNoEvento,
                  duracaoMs: evt.durationMs
                }
              ]
            }
            if (evt.errorText) {
              next = [
                ...next,
                {
                  id: nextId++,
                  kind: 'note',
                  text: evt.isError ? `Turno encerrado: ${evt.errorText}` : 'interrompido',
                  error: evt.isError,
                  em: Date.now()
                }
              ]
            }
            // Sem "nova conversa" (voz solta, sessão longa), items cresce sem
            // limite. Corta aqui, no limite natural de um turno concluído.
            if (next.length > ITENS_MAX) next = next.slice(next.length - ITENS_MAX)
            return next
          })
          break

        case 'error':
          setBusy(false)
          setActivity(null)
          setItems((prev) => [
            ...prev,
            { id: nextId++, kind: 'note', text: evt.message, error: true, em: Date.now() }
          ])
          break
      }
    })
    return unsubscribe
  }, [])

  // G.13 item 7: pede o cadastro de conversas ao montar — sem isto a
  // fileira de abas e a lista ficavam vazias até o Jean abrir a lista à
  // toa (o evento 'conversas' só chega sozinho depois de nova-conversa/um
  // session_id novo, não no boot do painel).
  useEffect(() => {
    transporte.listarConversas()
    // G.19 (docs/G19-ASSUNTOS.md §2.5): mesmo motivo de `listarConversas`
    // acima — sem isto a barra ficava vazia até o Jean abrir/fechar um
    // assunto pela conversa (o evento `assuntos` só chega sozinho depois de
    // uma mudança, não no boot do painel).
    transporte.listarAssuntos()
    // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): mesmo motivo — sem
    // isto o segundo nível do menu de `/` (os apelidos) ficava vazio até
    // algo mais pedir a lista de projetos por outro caminho, o que hoje não
    // acontece.
    transporte.listarProjetos()
  }, [])

  useEffect(() => {
    // G.13 §8: `documentos?.ativo` entra nas deps para o "voltar para a
    // conversa" (fechar/trocar de aba de documento) recolocar a rolagem no
    // fim — sem isto o chat reaparecia parado onde a rolagem tinha ficado
    // da última vez que esteve visível, em vez de na última mensagem.
    if (visivel && !documentos?.ativo) bottomRef.current?.scrollIntoView()
  }, [items, activity, visivel, documentos?.ativo])

  // Mede o card para a largura da aba TERMINAL (ver o comentário de
  // `larguraCard` acima) — ResizeObserver, não uma medição única: o palco
  // pode reabrir numa resolução de tela diferente.
  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const largura = entries[0]?.contentRect.width
      if (largura) setLarguraCard(largura)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  /** `File` → `Anexo` (G.13 §10): lê em base64 no renderer (`FileReader`) — o main nunca vê um `<input type=file>`. */
  function lerArquivoComoAnexo(arquivo: File): Promise<Anexo> {
    return new Promise((resolve, reject) => {
      const leitor = new FileReader()
      leitor.onload = () => {
        const resultado = leitor.result
        if (typeof resultado !== 'string') {
          reject(new Error('leitura falhou'))
          return
        }
        // "data:image/png;base64,AAAA..." → só a parte depois da vírgula.
        const virgula = resultado.indexOf(',')
        resolve({
          nome: arquivo.name,
          mime: arquivo.type || 'application/octet-stream',
          tamanho: arquivo.size,
          base64: virgula >= 0 ? resultado.slice(virgula + 1) : resultado
        })
      }
      leitor.onerror = () => reject(leitor.error ?? new Error('leitura falhou'))
      leitor.readAsDataURL(arquivo)
    })
  }

  /** A chave clipe e o `onPaste` do campo caem aqui — lê tudo em paralelo e acrescenta à fila (nunca substitui). */
  async function adicionarAosAnexosPendentes(arquivos: FileList | File[]): Promise<void> {
    const lista = Array.from(arquivos)
    if (lista.length === 0) return
    const lidos = await Promise.all(lista.map(lerArquivoComoAnexo))
    setAnexosPendentes((prev) => [...prev, ...lidos])
  }

  function removerAnexoPendente(indice: number): void {
    setAnexosPendentes((prev) => prev.filter((_, i) => i !== indice))
  }

  /** Um print colado no campo vira anexo — texto colado continua colando normalmente (G.13 §10). */
  function onColarNoCampo(e: React.ClipboardEvent<HTMLTextAreaElement>): void {
    const itensClipboard = e.clipboardData?.items
    if (!itensClipboard) return
    const imagens: File[] = []
    for (const item of itensClipboard) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const arquivo = item.getAsFile()
        if (arquivo) imagens.push(arquivo)
      }
    }
    if (imagens.length === 0) return // sem imagem no que foi colado: deixa o paste de texto de sempre acontecer
    e.preventDefault()
    const agora = new Date()
    const pad = (n: number): string => String(n).padStart(2, '0')
    const carimbo = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}-${pad(agora.getHours())}${pad(agora.getMinutes())}${pad(agora.getSeconds())}`
    const renomeados = imagens.map(
      (img, i) =>
        new File([img], `print-${carimbo}${i > 0 ? `-${i + 1}` : ''}.png`, { type: img.type })
    )
    void adicionarAosAnexosPendentes(renomeados)
  }

  function send(): void {
    const text = draft.trim()

    // G.24 §3.G: com a ficha "recado" ligada, Enviar não abre balão de chat
    // nenhum — o texto vai direto pelo canal de recado
    // (`transporte.recadoTrabalho`, item 4 de docs/PONTOS-FRACOS-ARQUITETA.md),
    // sem turno da Mikoshi, sem anexo, sem citação. `busy` não entra na
    // conta: o recado é um canal PARALELO ao turno do chat, não compete com
    // ele — é exatamente o meio-termo que faltava entre esperar a vez e
    // interromper.
    if (recadoAtivo && atividadeExecutando) {
      if (!text) return
      const apelido = atividadeExecutando.apelido
      transporte.recadoTrabalho(apelido, text)
      setItems((prev) => [
        ...prev,
        {
          id: nextId++,
          kind: 'note',
          text: `↳ recado para a Arquiteta do ${apelido}`,
          em: Date.now()
        }
      ])
      setDraft('')
      setRecadoAtivo(false)
      return
    }

    const temAnexo = anexosPendentes.length > 0
    if ((!text && !temAnexo) || busy || haAnexoInvalido) return
    const fichas = temAnexo
      ? anexosPendentes.map((a) => ({
          nome: a.nome,
          mime: a.mime,
          // Miniatura só para imagem — o resto da ficha do balão é ícone + nome (ver o render abaixo).
          ...(categoriaDoAnexo(a.mime, a.nome) === 'imagem'
            ? { miniatura: `data:${a.mime};base64,${a.base64}` }
            : {})
        }))
      : undefined
    // G.20 §3: `respostaA` viaja no MESMO instante — a ficha some junto dos
    // anexos, e o balão que nasce aqui já carrega a citação (não espera o
    // evento voltar do main).
    const respostaA = respostaPendente ? { trecho: respostaPendente.trecho } : undefined
    setItems((prev) => [
      ...prev,
      {
        id: nextId++,
        kind: 'user',
        text,
        em: Date.now(),
        ...(fichas ? { anexos: fichas } : {}),
        ...(respostaA ? { respostaA } : {})
      }
    ])
    setDraft('')
    setAnexosPendentes([])
    setRespostaPendente(null)
    // G.20 §6 (docs/G20-AJUSTES-DE-INTERFACE.md §6): um comando de barra (`/arquiteta …`)
    // NÃO abre turno da Mikoshi — o main responde pelo bloco ARQUITETA (com o
    // próprio estado) ou por uma `nota`, e nunca manda `turn-done`. Ligar `busy`
    // aqui deixava Enviar bloqueado e "interromper" visível para sempre (achado
    // do Jean no primeiro uso real, 2026-09-12).
    setBusy(!text.startsWith('/'))
    // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4): o menu de comandos
    // fecha ao enviar — `setDraft('')` já dispararia isso sozinho pelo
    // `useEffect` de `[draft, apelidos]`, mas explícito aqui é mais direto
    // de ler do que confiar num efeito derivado para o CASO comum (Enviar
    // limpando o campo).
    setMenuComandosAberto(false)

    transporte.send(text, temAnexo ? anexosPendentes : undefined, respostaA)
  }

  function respondTool(id: string, approved: boolean): void {
    transporte.respondTool(id, approved)
  }

  /**
   * G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — "copiar, formatado":
   * dois sabores de uma vez no clipboard (`text/html` = o próprio HTML
   * renderizado do bloco, `text/plain` = o markdown original) para colar
   * rico num editor e cru num campo de texto valer igual. `blocoEl` é o
   * `.mk-fala-wrapper` de onde o clique partiu (`e.currentTarget.closest(...)`
   * no render abaixo) — sem um `ref` por item, o próprio evento já aponta
   * para o par bloco+linha certo; o botão "copiar" mora na linha DE BAIXO
   * (G.20 §5.2), fora do `.mk-fala-bloco`, por isso sobe até o wrapper que
   * envolve os dois antes de procurar o `.mk-fala` lá dentro.
   */
  async function copiarFala(id: number, texto: string, blocoEl: HTMLElement | null): Promise<void> {
    try {
      const falaEl = blocoEl?.querySelector('.mk-fala')
      if (!falaEl) throw new Error('sem .mk-fala no bloco')
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([`<div>${falaEl.innerHTML}</div>`], { type: 'text/html' }),
          'text/plain': new Blob([texto], { type: 'text/plain' })
        })
      ])
    } catch {
      // ClipboardItem ausente, ou a escrita falhou (permissão, formato) —
      // cai no texto cru, o mesmo caminho de sempre.
      await navigator.clipboard.writeText(texto).catch(() => {})
    }
    setCopiadoId(id)
    setTimeout(() => setCopiadoId((atual) => (atual === id ? null : atual)), 1500)
  }

  /** G.20 §3 — "responder": guarda o trecho (função pura em `acoesDaFala.ts`) — a ficha acima do campo e a citação no balão do Jean leem daqui. */
  function marcarResponder(id: number, texto: string): void {
    setRespostaPendente({ id, trecho: trechoParaResposta(texto) })
  }

  /** G.20 §3 — "ouvir": alterna entre pedir a leitura e cortar a que já está rodando NESTE balão — `case 'leitura'` no `onEvent` (acima) é quem de fato liga/desliga `leituraId`. */
  function alternarLeitura(id: number, texto: string): void {
    if (leituraId === id) {
      transporte.pararLeitura?.()
    } else {
      transporte.lerEmVozAlta?.(String(id), texto)
    }
  }

  if (!visivel) return null

  const haPendencia = items.some((i) => i.kind === 'tool' && i.state === 'pending')
  // G.14 onda 2, achado #51/#52 (docs/G14-AUDITORIA.md;
  // docs/G14-REVISAO-DO-FRONTEND.md §2 item 2): a dock nunca passa de 70%
  // do card (o teto de `palcoDock.tamanhos.dock` sozinho, 280-900 em
  // `tamanhos.ts`, não sabe do card — o card pode ser mais estreito que
  // 900px). 900 de sobra enquanto `larguraCard` ainda não foi medido
  // (primeiro render) — maior que o teto de 900 do próprio campo, então não
  // aperta nada.
  const larguraDockMaxima = larguraCard > 0 ? Math.round(larguraCard * 0.7) : 900
  const larguraDockPersistida = Math.min(palcoDock.tamanhos.dock, larguraDockMaxima)
  // A aba TERMINAL continua com um PISO próprio por cima disso — `min(720px,
  // 58%)` do card já era o mínimo confortável para o xterm; agora ele só
  // ENTRA em jogo se for maior que o que o Jean arrastou (`Math.max`), nunca
  // menor — "a largura passa a ser `max(persistida, mínimo do terminal)`".
  const minimoTerminal = Math.max(340, Math.min(720, larguraCard * 0.58 || 720))
  const larguraDockTerminal = Math.max(larguraDockPersistida, minimoTerminal)
  const larguraDockAlvo = abaDock === 'terminal' ? larguraDockTerminal : larguraDockPersistida

  return (
    // G.17 §A: `PainelAvisos` (via `dock.avisos.conteudo`) nasce em
    // `Ilha.tsx` mas só entra na árvore aqui dentro (o mesmo truque de
    // `ContextoAbrirDocumento`/`ContextoPlano`) — o Provider mora neste
    // componente porque só ele sabe rolar/destacar o próprio chat (ver
    // `contextoFocoChat.ts`).
    <ContextoFocoChat.Provider value={focarNoChat}>
      <div
        ref={cardRef}
        className="mk-painel mikoshi-materializar flex h-full w-full flex-col overflow-hidden"
      >
        {/* G.14 onda 3 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 1/2): a
          identidade (MIKOSHI) e o estado que este painel ainda avisa sozinho
          (pendência), a faixa "ao vivo" (LED de status + há mm:ss + frase +
          pin — o que a aba O AGORA desenhava, agora sempre visível), e à
          direita a fileira de abas — conversas abertas, "+" (nova conversa),
          os ícones da dock (conversas/avisos/configuração/vps/terminal) e,
          por fim, falar/fechar como ícones fantasma. */}
        <header
          className="flex items-center gap-3 px-5 py-3"
          style={{ borderBottom: '1px solid var(--mk-painel-borda)' }}
        >
          <div className="flex items-center gap-2" style={{ flex: 'none' }}>
            {/* G.14 onda 3, achado #37-41: o wordmark volta ao degrau serigrafia
              (10px, `.mk-serigrafia`) — o `fontSize: '12px'` inline vencia a
              classe e destoava da escala. */}
            <h1 className="mk-serigrafia" style={{ opacity: 1, color: 'var(--mk-ciano)' }}>
              MIKOSHI
            </h1>
            <span
              className={`mk-led ${haPendencia ? 'mk-led-laranja' : ''}`}
              title={haPendencia ? 'há um pedido esperando sua confirmação' : 'sem pendências'}
            />
          </div>

          {/* G.14 onda 3, item 1: a faixa "ao vivo" — compacta, uma linha,
            trunca (nunca empurra as abas para fora). `title` repete a frase
            inteira para quando ela for truncada. G.14 §7
            (docs/G14-REVISAO-DO-FRONTEND.md §7): o "há mm:ss" tem relógio
            PRÓPRIO dentro de `FaixaAoVivoView` — este componente (`App`)
            nunca re-renderiza por causa do tick, só quando `agora` de fato
            muda (fase nova, status novo). */}
          {agora && (
            <FaixaAoVivoView
              dados={agora}
              assuntoFoco={
                assuntoEmFoco
                  ? `${assuntoEmFoco.categoria.toUpperCase()} · ${assuntoEmFoco.titulo}`
                  : undefined
              }
            />
          )}
          <div className="flex flex-1 items-center justify-end gap-2 overflow-hidden">
            <div className="flex items-center gap-1 overflow-x-auto">
              {abasAbertas.map((sessionId) => {
                const conversa = conversas.find((c) => c.sessionId === sessionId)
                const titulo = conversa?.titulo ?? 'conversa'
                const ativa = sessionId === conversaAtiva
                return (
                  <div
                    key={sessionId}
                    className={`mk-aba ${ativa && !documentos?.ativo ? 'mk-aba-ativa' : ''}`}
                    title={titulo}
                  >
                    <button
                      className="mk-aba-titulo"
                      // G.13 §8: clicar na aba da conversa JÁ ativa, com um
                      // documento aberto por cima, volta para o chat — não
                      // pede a mesma sessão de novo, só troca o que está à
                      // mostra. Numa conversa diferente, o pedido de sempre
                      // (o retorno ao chat acontece no evento `conversa-aberta`).
                      onClick={() =>
                        ativa ? documentos?.onVoltarConversa() : transporte.abrirConversa(sessionId)
                      }
                    >
                      {titulo}
                    </button>
                    <button
                      className="mk-aba-fechar"
                      onClick={() =>
                        setAbasAbertas((prev) => prev.filter((id) => id !== sessionId))
                      }
                      title="fechar aba (a conversa continua existindo)"
                    >
                      <IconeFechar width={9} height={9} />
                    </button>
                  </div>
                )
              })}

              {documentos && documentos.abertos.length > 0 && abasAbertas.length > 0 && (
                <span className="mk-abas-separador" />
              )}

              {/* G.13 §8: as abas de documento — ícone da categoria, nome
                truncado, `title` com o caminho inteiro e "×". A ativa troca
                a área das mensagens pelo visualizador (ver mais abaixo). */}
              {documentos?.abertos.map((doc) => {
                const ativa = doc.caminho === documentos.ativo
                const tipoIcone = iconeDaCategoria(categoriaDoDocumento(doc.nome))
                return (
                  <div
                    key={doc.caminho}
                    className={`mk-aba ${ativa ? 'mk-aba-ativa' : ''}`}
                    title={doc.caminho}
                  >
                    <button
                      className="mk-aba-titulo mk-aba-titulo-documento"
                      onClick={() => documentos.onFocar(doc.caminho)}
                      disabled={ativa}
                    >
                      <IconePorTipo tipo={tipoIcone} className="mk-aba-documento-icone" />
                      <span className="mk-aba-documento-nome">{doc.nome}</span>
                    </button>
                    <button
                      className="mk-aba-fechar"
                      onClick={() => documentos.onFechar(doc.caminho)}
                      title="fechar aba de documento"
                    >
                      <IconeFechar width={9} height={9} />
                    </button>
                  </div>
                )
              })}
            </div>
            <button
              onClick={() => transporte.novaConversa()}
              className="mk-chave mk-chave-fantasma flex items-center"
              style={{ padding: '6px' }}
              title="nova conversa"
            >
              <IconeMais />
            </button>
            {/* G.14 onda 1, achado #31: a aba ativa da dock mudava só a cor do
              ícone — a linha de baixo faz o mesmo fundo Tecla que
              `.mk-chave-fantasma:hover` já usa, só que fixo enquanto a aba
              está aberta (estilo inline vence a classe, mesma propriedade). */}
            <button
              onClick={() => alternarAbaDock('conversas')}
              className="mk-chave mk-chave-fantasma flex items-center"
              style={{
                padding: '6px',
                color: abaDock === 'conversas' ? 'var(--mk-ciano)' : undefined,
                background: abaDock === 'conversas' ? 'var(--mk-tecla)' : undefined
              }}
              title="conversas"
            >
              <IconeConversas />
            </button>
            {dock?.avisos && (
              <button
                onClick={() => alternarAbaDock('avisos')}
                className="mk-chave mk-chave-fantasma relative flex items-center"
                style={{
                  padding: '6px',
                  color: abaDock === 'avisos' ? 'var(--mk-ciano)' : undefined,
                  background: abaDock === 'avisos' ? 'var(--mk-tecla)' : undefined
                }}
                title="avisos"
              >
                <IconeSino />
                {avisosNaoLidos > 0 && (
                  <span className="mk-selo-aviso">
                    {avisosNaoLidos > 9 ? '9+' : avisosNaoLidos}
                  </span>
                )}
              </button>
            )}
            {dock?.vps && (
              <button
                onClick={() => alternarAbaDock('vps')}
                className="mk-chave mk-chave-fantasma flex items-center"
                style={{
                  padding: '6px',
                  color: abaDock === 'vps' ? 'var(--mk-ciano)' : undefined,
                  background: abaDock === 'vps' ? 'var(--mk-tecla)' : undefined
                }}
                title="vps"
              >
                <IconeVps />
              </button>
            )}
            {dock?.terminal && (
              <button
                onClick={() => alternarAbaDock('terminal')}
                className="mk-chave mk-chave-fantasma flex items-center"
                style={{
                  padding: '6px',
                  color: abaDock === 'terminal' ? 'var(--mk-ciano)' : undefined,
                  background: abaDock === 'terminal' ? 'var(--mk-tecla)' : undefined
                }}
                title="terminal"
              >
                <IconeTerminal />
              </button>
            )}
            {dock?.configuracao && (
              <button
                onClick={() => alternarAbaDock('configuracao')}
                className="mk-chave mk-chave-fantasma flex items-center"
                style={{
                  padding: '6px',
                  color: abaDock === 'configuracao' ? 'var(--mk-ciano)' : undefined,
                  background: abaDock === 'configuracao' ? 'var(--mk-tecla)' : undefined
                }}
                title="configuração"
              >
                <IconeAjustes />
              </button>
            )}
            {/* G.20 §2 (docs/G20-AJUSTES-DE-INTERFACE.md §2): fechar deixa de
              ser uma aba fantasma igual às outras — vão maior e borda de
              chave normal, porque é um botão à parte, não uma opção da dock.
              O microfone (push-to-talk) saiu daqui e foi para o rodapé do
              chat, entre o medidor e o clipe de anexar (`onFechar` ausente
              na mesa — página persistente, sem "fechar"). */}
            {onFechar && (
              <button
                onClick={onFechar}
                className="mk-chave flex items-center"
                style={{ padding: '6px', marginLeft: '8px' }}
                title="Fechar a Mikoshi (Esc)"
              >
                <IconeFechar />
              </button>
            )}
          </div>
        </header>

        <div className="flex flex-1 overflow-hidden">
          {/* G.19 (docs/G19-ASSUNTOS.md §3.1): só na ILHA — a mesa (`Mesa.tsx`)
            monta `<App visivel agora={...} />` sem `runtime` (sem
            microfone/escuta no navegador), e é essa mesma ausência que este
            componente já usa em vários lugares do cabeçalho (linha 1100+)
            para saber "isto é a ilha". Reaproveitada aqui em vez de uma prop
            nova: a Ilha (`ilha/Ilha.tsx`) é território de outra rodada
            (G.18) nesta janela de trabalho. */}
          {runtime && (
            <BarraAssuntos
              categorias={assuntos.categorias}
              recentes={assuntos.recentes}
              recolhida={assuntosRecolhida}
              onAlternarRecolhida={alternarAssuntosRecolhida}
              onAbrir={(id) => transporte.abrirAssunto(id)}
              onFechar={(id) => transporte.fecharAssunto(id)}
              onCriar={(categoria, titulo) => transporte.criarAssunto(categoria, titulo)}
              onRenomear={(id, titulo) => transporte.renomearAssunto(id, titulo)}
              onMover={(id, categoria) => transporte.moverAssunto(id, categoria)}
              onCriarCategoria={(categoria, titulo) => transporte.criarAssunto(categoria, titulo)}
              haQuanto={haQuanto}
            />
          )}
          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* G.13 §8: com uma aba de documento ativa, o visualizador toma o
              lugar INTEIRO da coluna do chat — mensagens e rodapé de
              entrada somem juntos (§8: "a área das mensagens E o rodapé de
              entrada dão lugar ao visualizador"); a dock continua do lado
              de fora deste `div`, intocada. O histórico (`items`) mora no
              state deste componente, não no DOM do `main` — trocar para o
              visualizador e voltar não perde nada da conversa, só a posição
              da rolagem (o `useEffect` de `bottomRef` já recoloca no fim). */}
            {documentos?.ativo ? (
              documentos.conteudo
            ) : (
              <>
                <main className="flex-1 overflow-y-auto px-5 py-4">
                  <div className="mx-auto flex max-w-3xl flex-col gap-4">
                    {items.length === 0 && (
                      <p className="mk-pin mt-16 text-center" style={{ fontSize: '13px' }}>
                        diga &quot;Mikoshi&quot; ou escreva aqui
                      </p>
                    )}

                    {items.map((item) => {
                      switch (item.kind) {
                        case 'user':
                          // Item 3 (G.13): o balão dele, com dia e hora embaixo,
                          // discreto e alinhado à direita como o próprio balão.
                          return (
                            <div
                              key={item.id}
                              className="mikoshi-materializar flex flex-col items-end gap-1"
                            >
                              <div className="mk-balao flex flex-col gap-1.5 whitespace-pre-wrap">
                                {/* G.20 §3: a citação da fala dela que este balão respondeu — uma linha acima do texto, discreta, nunca disputa com ele. */}
                                {item.respostaA && (
                                  <p className="mk-resposta-citacao">↳ «{item.respostaA.trecho}»</p>
                                )}
                                {item.text && (
                                  <div className="flex items-start gap-1.5">
                                    {item.porVoz && (
                                      <span style={{ opacity: 0.6, marginTop: '2px' }}>
                                        <IconeMicrofone />
                                      </span>
                                    )}
                                    <span>{item.text}</span>
                                  </div>
                                )}
                                {/* G.13 §10: as fichas dos anexos — miniatura quando veio com uma
                              (enviado nesta sessão, imagem), ícone da categoria quando não. */}
                                {item.anexos && item.anexos.length > 0 && (
                                  <div className="mk-anexos-balao">
                                    {item.anexos.map((anexo, i) => (
                                      <div key={i} className="mk-anexo-balao-item">
                                        {anexo.miniatura ? (
                                          <img
                                            src={anexo.miniatura}
                                            alt=""
                                            className="mk-anexo-balao-miniatura"
                                          />
                                        ) : (
                                          <IconePorTipo
                                            tipo={iconeDaCategoria(
                                              categoriaDoDocumento(anexo.nome)
                                            )}
                                          />
                                        )}
                                        <span className="mk-pin" style={{ fontSize: '11px' }}>
                                          {anexo.nome}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                              {item.em != null && (
                                <span className="mk-pin" style={{ fontSize: '11px' }}>
                                  {formatarDiaHora(item.em)}
                                </span>
                              )}
                            </div>
                          )
                        case 'assistant': {
                          // Item 4 (G.13): bloco próprio (fundo Cartão, raio de
                          // Painel), não um balão com rabicho — a coluna de 132px do
                          // G.11 (turno/modelo/ferramentas/duração à esquerda) saiu;
                          // a mesma leitura de máquina agora é um rodapé de uma linha
                          // só, embaixo da prosa. G.20 §3
                          // (docs/G20-AJUSTES-DE-INTERFACE.md §3): dia/hora SAIU do
                          // rodapé — vira um `mk-pin` fora do bloco, abaixo dele
                          // (espelho do que o balão do Jean já faz à direita); o
                          // rodapé interno fica só com modelo · etiquetas · duração.
                          const etiquetas = etiquetasFerramentas(item.ferramentas)
                          const rodape = [item.modelo?.replace(/^claude-/, '')]
                            .filter((v): v is string => !!v)
                            .concat(etiquetas)
                          return (
                            <div
                              key={item.id}
                              className="mikoshi-materializar mk-fala-wrapper flex flex-col items-start gap-1"
                            >
                              <div className="mk-fala-bloco">
                                <div className="mk-fala">
                                  <Markdown text={item.text} />
                                  {!item.done && (
                                    <span
                                      className="animate-pulse"
                                      style={{ color: 'var(--mk-ciano)' }}
                                    >
                                      ▍
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="mk-pin mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1"
                                  style={{ fontSize: '11px' }}
                                >
                                  {rodape.map((parte, i) => (
                                    <span key={i}>
                                      {i > 0 && <span style={{ opacity: 0.5 }}>· </span>}
                                      {parte}
                                    </span>
                                  ))}
                                  {item.duracaoMs != null && (
                                    <span style={{ opacity: 0.6 }}>
                                      {rodape.length > 0 && (
                                        <span style={{ opacity: 0.5 }}>· </span>
                                      )}
                                      {formatDuracao(item.duracaoMs)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {/* G.20 §5.2: a linha de baixo do bloco — ações
                              (só com a fala pronta, `item.done`) à ESQUERDA
                              do `dia hora`. A linha existe sempre que há
                              hora ou ações a mostrar; os ícones nascem em
                              opacidade 0 e só aparecem no hover/foco do
                              wrapper acima (`.mk-fala-wrapper`). */}
                              {(item.done || item.em != null) && (
                                <div className="mk-fala-linha">
                                  {item.done && (
                                    <div className="mk-fala-acoes">
                                      <button
                                        onClick={(e) =>
                                          void copiarFala(
                                            item.id,
                                            item.text,
                                            e.currentTarget.closest<HTMLElement>('.mk-fala-wrapper')
                                          )
                                        }
                                        className="mk-chave mk-chave-fantasma flex items-center"
                                        style={{ padding: '5px' }}
                                        title={
                                          copiadoId === item.id ? 'copiado' : 'copiar, formatado'
                                        }
                                      >
                                        {copiadoId === item.id ? <IconeCheck /> : <IconeCopiar />}
                                      </button>
                                      <button
                                        onClick={() => marcarResponder(item.id, item.text)}
                                        className="mk-chave mk-chave-fantasma flex items-center"
                                        style={{ padding: '5px' }}
                                        title="responder"
                                      >
                                        <IconeResponder />
                                      </button>
                                      {/* Ausente na mesa (`transporte.lerEmVozAlta` só existe na ilha, ver types.ts) — ela não tem voz. */}
                                      {transporte.lerEmVozAlta && (
                                        <button
                                          onClick={() => alternarLeitura(item.id, item.text)}
                                          className="mk-chave mk-chave-fantasma flex items-center"
                                          style={{
                                            padding: '5px',
                                            color:
                                              leituraId === item.id ? 'var(--mk-ciano)' : undefined
                                          }}
                                          title={
                                            leituraId === item.id
                                              ? 'parar a leitura'
                                              : 'ouvir em voz alta'
                                          }
                                        >
                                          {leituraId === item.id ? <IconeParar /> : <IconeSom />}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                  {item.em != null && (
                                    <span className="mk-pin" style={{ fontSize: '11px' }}>
                                      {formatarDiaHora(item.em)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        }
                        // G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4) — o
                        // bloco ARQUITETA: o MESMO `.mk-fala-bloco` da fala
                        // dela, com o filete `.mk-fala-arquiteta` (Ciano de
                        // Sinal à esquerda) e o pin do rodapé trocado por
                        // "ARQUITETA · <apelido>" em vez de modelo/
                        // ferramentas/duração — ela não usou nenhuma dessas
                        // (é a Arquiteta respondendo, não um turno da
                        // Mikoshi). A barra de ações (§5.2, fora do bloco,
                        // na linha da hora) é a MESMA — só aparece com
                        // `estado === 'respondeu'` (nunca pensando, nunca
                        // erro: não há o que copiar/responder/ouvir ainda).
                        case 'arquiteta': {
                          const pronto = item.estado === 'respondeu'
                          return (
                            <div
                              key={item.id}
                              className="mikoshi-materializar mk-fala-wrapper flex flex-col items-start gap-1"
                            >
                              <div className="mk-fala-bloco mk-fala-arquiteta">
                                <div className="mk-fala">
                                  {item.estado === 'pensando' && (
                                    <span className="mk-arquiteta-pensando animate-pulse">
                                      a arquiteta está olhando…
                                    </span>
                                  )}
                                  {item.estado === 'respondeu' && <Markdown text={item.text} />}
                                  {item.estado === 'erro' && (
                                    <p className="mk-arquiteta-erro">{item.text}</p>
                                  )}
                                </div>
                                <div className="mk-pin mt-2" style={{ fontSize: '11px' }}>
                                  {item.apelido ? `ARQUITETA · ${item.apelido}` : 'ARQUITETA'}
                                </div>
                              </div>
                              {/* G.20 §5.2: a MESMA linha de baixo do bloco da
                              Mikoshi, acima — ações (só `pronto`, i.e.
                              `estado === 'respondeu'`) à ESQUERDA do `dia
                              hora`. */}
                              {(pronto || item.em != null) && (
                                <div className="mk-fala-linha">
                                  {pronto && (
                                    <div className="mk-fala-acoes">
                                      <button
                                        onClick={(e) =>
                                          void copiarFala(
                                            item.id,
                                            item.text,
                                            e.currentTarget.closest<HTMLElement>('.mk-fala-wrapper')
                                          )
                                        }
                                        className="mk-chave mk-chave-fantasma flex items-center"
                                        style={{ padding: '5px' }}
                                        title={
                                          copiadoId === item.id ? 'copiado' : 'copiar, formatado'
                                        }
                                      >
                                        {copiadoId === item.id ? <IconeCheck /> : <IconeCopiar />}
                                      </button>
                                      <button
                                        onClick={() => marcarResponder(item.id, item.text)}
                                        className="mk-chave mk-chave-fantasma flex items-center"
                                        style={{ padding: '5px' }}
                                        title="responder"
                                      >
                                        <IconeResponder />
                                      </button>
                                      {/* Ausente na mesa, mesmo motivo do bloco da Mikoshi acima. */}
                                      {transporte.lerEmVozAlta && (
                                        <button
                                          onClick={() => alternarLeitura(item.id, item.text)}
                                          className="mk-chave mk-chave-fantasma flex items-center"
                                          style={{
                                            padding: '5px',
                                            color:
                                              leituraId === item.id ? 'var(--mk-ciano)' : undefined
                                          }}
                                          title={
                                            leituraId === item.id
                                              ? 'parar a leitura'
                                              : 'ouvir em voz alta'
                                          }
                                        >
                                          {leituraId === item.id ? <IconeParar /> : <IconeSom />}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                  {item.em != null && (
                                    <span className="mk-pin" style={{ fontSize: '11px' }}>
                                      {formatarDiaHora(item.em)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        }
                        case 'tool':
                          if (pendenciasForaDoChat) {
                            const rotulo =
                              item.state === 'pending'
                                ? 'pediu a sua confirmação · em PENDÊNCIAS, à direita'
                                : item.state === 'approved'
                                  ? '✓ permitido'
                                  : '✗ negado'
                            // G.14 onda 1, achado #69: "✗ negado" unificado em
                            // Branco de Serigrafia — o MESMO tom do selo
                            // equivalente no ToolCard (achado #22 media esse
                            // marcador em Cinza Ocioso, 2,03:1 sobre o painel;
                            // reprova, e "negado" não é leitura de segunda
                            // ordem, é o desfecho da linha).
                            const cor =
                              item.state === 'pending'
                                ? 'var(--mk-laranja)'
                                : item.state === 'approved'
                                  ? 'var(--mk-verde)'
                                  : 'var(--mk-branco-serigrafia)'
                            const opacidadeCor = item.state === 'denied' ? 0.8 : 1
                            return (
                              <div
                                key={item.id}
                                className="mikoshi-materializar flex items-center gap-2.5"
                              >
                                <span
                                  className={`mk-led ${item.state === 'pending' ? 'mk-led-laranja' : item.state === 'approved' ? 'mk-led-verde' : ''}`}
                                />
                                {/* G.14 onda 3, achado #37-41: mk-pin já é o degrau Pin (11px) — o `fontSize: '12px'` inline destoava da escala. */}
                                <span
                                  className="mk-pin"
                                  style={{ color: cor, opacity: opacidadeCor }}
                                >
                                  {rotulo}
                                </span>
                              </div>
                            )
                          }
                          return (
                            <div key={item.id} className="mikoshi-materializar">
                              <ToolCard
                                request={item.request}
                                state={item.state}
                                onRespond={respondTool}
                              />
                            </div>
                          )
                        case 'note':
                          // Item 5 (G.13): linha discreta e centralizada, agora também com a hora.
                          return (
                            <p
                              key={item.id}
                              className="mk-pin mikoshi-materializar text-center"
                              style={{ color: item.error ? 'var(--mk-vermelho)' : undefined }}
                            >
                              {item.em != null && (
                                <span style={{ opacity: 0.6 }}>{hora(item.em)} · </span>
                              )}
                              {item.text}
                            </p>
                          )
                        case 'decisao':
                          // G.17 §A: nasce onde a pergunta/gate chegou, não é
                          // sticky — só a `ref` para `focarNoChat` (acima)
                          // achar este nó quando a aba AVISOS mandar "abrir".
                          return (
                            <div
                              key={item.id}
                              ref={(el) => {
                                if (el) decisaoRefs.current.set(item.id, el)
                                else decisaoRefs.current.delete(item.id)
                              }}
                              className="mikoshi-materializar"
                            >
                              <CartaoDecisao item={item} destacado={item.id === destacadoId} />
                            </div>
                          )
                      }
                    })}

                    {busy && activity && (
                      <p className="mk-pin animate-pulse">usando {nomeCurto(activity)}…</p>
                    )}
                    {busy && !activity && items[items.length - 1]?.kind === 'user' && (
                      <p className="mk-pin animate-pulse">pensando…</p>
                    )}
                    <div ref={bottomRef} />
                  </div>
                </main>

                <footer
                  className="px-5 py-3"
                  style={{ borderTop: '1px solid var(--mk-painel-borda)' }}
                >
                  {/* A chave interromper fica ACIMA do campo, nunca no lugar do Enviar:
            com os dois no mesmo ponto, um duplo clique no envio interrompia o
            próprio turno. */}
                  {busy && (
                    <div className="mx-auto mb-2 flex max-w-3xl justify-center">
                      <button
                        onClick={() => transporte.interrupt()}
                        className="mk-chave mk-chave-perigo flex items-center gap-1.5"
                        title="Interrompe o turno em andamento — o que ela já fez fica, o resto para agora"
                      >
                        <IconeParar />
                        interromper
                      </button>
                    </div>
                  )}
                  {/* G.13 §10: a fila de anexos pendentes — fichas acima do campo,
                miniatura para imagem, ícone+nome para o resto, tamanho em
                pin, "×" para tirar. Ficha inválida (teto passado, ou além do
                décimo lugar) mostra o motivo e bloqueia o Enviar. G.20 §3
                (docs/G20-AJUSTES-DE-INTERFACE.md §3): a ficha "respondendo"
                mora na MESMA fileira, sempre primeiro — mesma linguagem de
                ficha, mesmo "×" para tirar. G.24 §3.G: a ficha "recado" é o
                MESMO molde de "respondendo" (mesmas classes CSS,
                `mk-resposta-pendente`/`mk-resposta-pendente-texto`), na
                mesma fileira, antes dela — enquanto ligada, Enviar é sobre
                a atividade, não sobre a conversa. */}
                  {(anexosPendentes.length > 0 || respostaPendente || recadoAtivo) && (
                    <div className="mx-auto mb-2 max-w-3xl">
                      <div className="mk-anexos-pendentes">
                        {recadoAtivo && atividadeExecutando && (
                          <div
                            className="mk-resposta-pendente"
                            title="o texto vai direto para a Arquiteta desta atividade, sem passar pela Mikoshi"
                          >
                            <span className="mk-resposta-pendente-texto">
                              📩 para a Arquiteta do {atividadeExecutando.apelido}
                            </span>
                            <button
                              onClick={() => setRecadoAtivo(false)}
                              className="mk-ficha-anexo-remover"
                              title="tirar"
                            >
                              <IconeFechar width={9} height={9} />
                            </button>
                          </div>
                        )}
                        {respostaPendente && (
                          <div className="mk-resposta-pendente" title={respostaPendente.trecho}>
                            <span className="mk-resposta-pendente-texto">
                              ↩ respondendo: «{respostaPendente.trecho}»
                            </span>
                            <button
                              onClick={() => setRespostaPendente(null)}
                              className="mk-ficha-anexo-remover"
                              title="tirar"
                            >
                              <IconeFechar width={9} height={9} />
                            </button>
                          </div>
                        )}
                        {anexosPendentes.map((anexo, i) => {
                          const erro = errosDeAnexo[i]
                          const ehImagem = categoriaDoAnexo(anexo.mime, anexo.nome) === 'imagem'
                          return (
                            <div
                              key={i}
                              className={`mk-ficha-anexo ${erro ? 'mk-ficha-anexo-invalida' : ''}`}
                              title={erro ?? anexo.nome}
                            >
                              {ehImagem ? (
                                <img
                                  src={`data:${anexo.mime};base64,${anexo.base64}`}
                                  alt=""
                                  className="mk-ficha-anexo-miniatura"
                                />
                              ) : (
                                <span className="mk-ficha-anexo-icone">
                                  <IconePorTipo
                                    tipo={iconeDaCategoria(categoriaDoDocumento(anexo.nome))}
                                  />
                                </span>
                              )}
                              <span className="mk-ficha-anexo-info">
                                <span className="mk-ficha-anexo-nome">{anexo.nome}</span>
                                <span className="mk-pin" style={{ fontSize: '11px' }}>
                                  {erro ? (
                                    <span className="mk-ficha-anexo-erro">{erro}</span>
                                  ) : (
                                    formatarTamanho(anexo.tamanho)
                                  )}
                                </span>
                              </span>
                              <button
                                onClick={() => removerAnexoPendente(i)}
                                className="mk-ficha-anexo-remover"
                                title="tirar"
                              >
                                <IconeFechar width={9} height={9} />
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  <div
                    className={`mx-auto flex max-w-3xl gap-3 ${
                      draft.split('\n').length <= 1 ? 'items-center' : 'items-end'
                    }`}
                  >
                    {/* G.20 §5.1 (docs/G20-AJUSTES-DE-INTERFACE.md §5.1):
                      microfone, clipe e medidor eram alinhados pela base
                      (`items-end`) mesmo com o campo de UMA linha — a
                      fileira ficava torta porque cada elemento tinha uma
                      altura diferente da caixa de texto. Com o campo de uma
                      linha (`rows === 1`) o alinhamento vira `items-center`;
                      a partir de duas linhas o campo cresce sozinho e volta
                      à base, como antes. */}
                    {runtime && <Medidor nivel={runtime.nivel} ativo={runtime.gravando} />}
                    {/* G.20 §2 (docs/G20-AJUSTES-DE-INTERFACE.md §2): o
                      microfone (push-to-talk) saiu do cabeçalho e mora aqui,
                      entre o medidor e o clipe de anexar — mesmo botão
                      fantasma, mesmo `onClick`/`title`, ciano enquanto grava.
                      Só na ilha (`runtime` presente); a mesa não tem
                      microfone, como antes. G.20 §5.1: padding idêntico
                      (10px) ao do clipe de anexar logo abaixo — os dois eram
                      6px/10px, tamanhos diferentes na mesma fileira. */}
                    {runtime && (
                      <button
                        onClick={() => void runtime.alternarGravacao()}
                        className="mk-chave mk-chave-fantasma mk-rodape-icone"
                        style={{
                          color: runtime.gravando ? 'var(--mk-ciano)' : undefined
                        }}
                        // G.20 §4 (decisão do Jean,
                        // docs/G20-AJUSTES-DE-INTERFACE.md §4): Ctrl+Espaço
                        // saiu do título — o atalho global agora depende da
                        // preferência `atalhoCtrlEspaco` (CONFIGURAÇÃO,
                        // subseção ESCUTA) e pode não ser mais push-to-talk
                        // nenhum; este botão continua fazendo a MESMA coisa
                        // de sempre (só o clique, sem atalho fixo no texto).
                        title="Falar — push-to-talk"
                      >
                        <IconeMicrofone />
                      </button>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      hidden
                      onChange={(e) => {
                        if (e.target.files) void adicionarAosAnexosPendentes(e.target.files)
                        e.target.value = ''
                      }}
                    />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="mk-chave mk-chave-fantasma mk-rodape-icone"
                      title="anexar"
                    >
                      <IconeAnexar />
                    </button>
                    {/* G.24 §3.G: o gesto que faltava — o canal de recado
                      (item 4 de docs/PONTOS-FRACOS-ARQUITETA.md) existe desde
                      sempre e nunca foi usado em 5 dias porque não havia
                      botão nenhum na tela. Só aparece com uma atividade
                      selecionada no card FASES E executando (`atividadeExecutando`,
                      derivada na Ilha); desligado por padrão — clicar liga a
                      ficha acima do campo (ver a fileira de fichas), clicar
                      de novo (ou Esc, ou o × da ficha) desliga. */}
                    {atividadeExecutando && (
                      <button
                        onClick={() => setRecadoAtivo((v) => !v)}
                        className="mk-chave mk-chave-fantasma flex items-center"
                        style={
                          recadoAtivo
                            ? { color: 'var(--mk-ciano)', borderColor: 'var(--mk-tecla-borda)' }
                            : undefined
                        }
                        title={`recado para a Arquiteta do ${atividadeExecutando.apelido} — fala com a atividade em curso sem cortar o turno, sem passar pela Mikoshi`}
                      >
                        recado
                      </button>
                    )}
                    {/* G.20 §4 (docs/G20-AJUSTES-DE-INTERFACE.md §4):
                      `position: relative` só para o popover do menu de
                      comandos ancorar (`bottom: 100%`) acima do campo, sem
                      empurrar o resto da fileira do rodapé. */}
                    <div className="relative flex-1">
                      <textarea
                        ref={textareaRef}
                        value={draft}
                        onChange={(e) => definirRascunho(e.target.value)}
                        onKeyDown={(e) => {
                          // G.20 §4: o menu de comandos tem prioridade sobre
                          // tudo mais no campo enquanto está aberto — ordem
                          // pedida pelo Jean: menu aberto → trata a tecla
                          // dele (nunca chega ao Enter que envia nem ao Esc
                          // que limpa a ficha "respondendo" no MESMO toque);
                          // senão, o comportamento de sempre (abaixo).
                          if (menuComandosAberto && sugestaoComando) {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault()
                              setComandoAtivo((i) => (i + 1) % sugestaoComando.itens.length)
                              return
                            }
                            if (e.key === 'ArrowUp') {
                              e.preventDefault()
                              setComandoAtivo(
                                (i) =>
                                  (i - 1 + sugestaoComando.itens.length) %
                                  sugestaoComando.itens.length
                              )
                              return
                            }
                            if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault()
                              const item = sugestaoComando.itens[comandoAtivo]
                              if (item !== undefined) escolherComando(item)
                              return
                            }
                            if (e.key === 'Escape') {
                              e.preventDefault()
                              e.stopPropagation()
                              setMenuComandosAberto(false)
                              return
                            }
                            // Qualquer outra tecla (digitar, Backspace…) segue
                            // para o campo — o rascunho muda, o `useEffect` de
                            // `[draft, apelidos]` recalcula a sugestão sozinho.
                          }

                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            send()
                          }
                          // G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3): Esc no
                          // campo limpa a ficha "respondendo" primeiro —
                          // `stopPropagation` corta o mesmo toque de tecla ANTES
                          // de chegar num Esc global que feche o palco (se algum
                          // dia houver um ouvindo em `document`, fora deste
                          // componente — o campo em si nunca tratava Esc antes
                          // disto, não há comportamento antigo para preservar
                          // aqui). Sem ficha pendente, o Esc segue livre.
                          // G.24 §3.G: mesma regra — Esc desliga a ficha "recado"
                          // primeiro que qualquer Esc global que possa existir
                          // acima. As duas fichas não competem (é raríssimo as
                          // duas ligadas ao mesmo tempo); quando acontece, um
                          // Esc por vez, "respondendo" primeiro — mesma ordem
                          // em que elas nascem na fileira acima do campo.
                          if (e.key === 'Escape' && (respostaPendente || recadoAtivo)) {
                            e.preventDefault()
                            e.stopPropagation()
                            if (respostaPendente) setRespostaPendente(null)
                            else setRecadoAtivo(false)
                          }
                        }}
                        onPaste={onColarNoCampo}
                        // G.20 §4: perder o foco fecha o menu — um pequeno
                        // atraso para o `onMouseDown` (não `onClick`, ver
                        // MenuDeComandos.tsx) do item clicado terminar de
                        // processar antes; como o `onMouseDown` do item já
                        // faz `preventDefault` (o foco nunca sai do campo num
                        // clique nele), este blur normalmente só dispara por
                        // um motivo de verdade (Tab para fora, clique em
                        // outro lugar da tela) — o atraso é só cinto e
                        // suspensório.
                        onBlur={() => {
                          window.setTimeout(() => setMenuComandosAberto(false), 150)
                        }}
                        rows={Math.min(4, draft.split('\n').length)}
                        placeholder="fale, ou escreva aqui"
                        className="mk-campo mk-rodape-campo w-full resize-none"
                      />
                      {menuComandosAberto && sugestaoComando && (
                        <MenuDeComandos
                          sugestao={sugestaoComando}
                          ativo={comandoAtivo}
                          onEscolher={escolherComando}
                          onFechar={() => setMenuComandosAberto(false)}
                        />
                      )}
                    </div>
                    <button
                      onClick={send}
                      disabled={
                        (!draft.trim() && anexosPendentes.length === 0) || busy || haAnexoInvalido
                      }
                      className="mk-chave mk-chave-acao mk-rodape-enviar"
                      title="Enviar a mensagem (Enter)"
                    >
                      Enviar
                    </button>
                  </div>
                </footer>
              </>
            )}
          </div>

          {/* A dock lateral (o pedido do Jean): conversas/avisos/o agora, cada
          uma uma aba — padrão fechada (`abaDock` null), a largura anima
          entre 0 e o tamanho aberto (ilha.css/main.css: `.mk-dock-lateral`).
          Abre DENTRO do card, ao lado da coluna do chat (que encolhe,
          `min-w-0` acima) — nunca por cima dela. Sempre montada (não só
          quando `abaDock` existe) para a transição de largura ter algo para
          animar ao fechar; o conteúdo em si só é montado com uma aba
          selecionada. G.14 onda 2, achado #52: a largura ABERTA não é mais
          o 340px fixo da classe — `larguraDockAlvo` (persistida, com o teto
          de 70% do card e o piso extra da aba TERMINAL, ambos calculados
          acima) — por isso o `style` inline entra sempre que a dock está
          aberta agora, não só na aba terminal. */}
          <aside
            className={`mk-dock-lateral ${abaDock ? 'mk-dock-lateral-aberta' : ''}`}
            style={abaDock ? { width: larguraDockAlvo } : undefined}
          >
            {/* (iv) achado #51/#52: a borda esquerda da dock — arrastar para a
              esquerda alarga (mesmo sentido do trilho, que também fica à
              direita do que redimensiona). Só existe com a dock aberta:
              fechada, a dock mede 0px e não há o que segurar. */}
            {abaDock && (
              <AlcaRedimensionar
                eixo="x"
                rotulo="a dock do chat"
                campo="dock"
                sinal={-1}
                obterBase={() => larguraDockAlvo}
                aoArrastar={(campo, valorBrutoPx) =>
                  palcoDock.aoArrastar(campo, Math.min(valorBrutoPx, larguraDockMaxima))
                }
                aoSoltar={palcoDock.aoSoltar}
                aoRedefinir={palcoDock.aoRedefinir}
                arrastando={palcoDock.arrastando === 'dock'}
                className="ilha-alca-dock"
              />
            )}
            <div
              className="mk-dock-lateral-inner"
              style={abaDock ? { width: larguraDockAlvo } : undefined}
            >
              {abaDock && (
                <>
                  <div className="mk-dock-lateral-cabecalho">
                    <span className="mk-serigrafia" style={{ opacity: 1 }}>
                      {ROTULO_DOCK[abaDock]}
                    </span>
                  </div>
                  <div className="mk-dock-lateral-corpo">
                    {abaDock === 'conversas' && (
                      <ListaDeConversas
                        conversas={conversas}
                        ativa={conversaAtiva}
                        onAbrir={(sessionId) => transporte.abrirConversa(sessionId)}
                        onRenomear={(sessionId, titulo) =>
                          transporte.renomearConversa(sessionId, titulo)
                        }
                        onAgrupar={(sessionId, grupo) =>
                          transporte.agruparConversa(sessionId, grupo)
                        }
                      />
                    )}
                    {abaDock === 'avisos' && dock?.avisos?.conteudo}
                    {abaDock === 'configuracao' && dock?.configuracao}
                    {abaDock === 'vps' && dock?.vps}
                    {abaDock === 'terminal' && dock?.terminal}
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>
    </ContextoFocoChat.Provider>
  )
}

/** A serigrafia do cabeçalho da dock, uma por aba (App.tsx, a dock lateral). */
const ROTULO_DOCK: Record<'conversas' | 'avisos' | 'configuracao' | 'vps' | 'terminal', string> = {
  conversas: 'CONVERSAS',
  avisos: 'AVISOS',
  configuracao: 'CONFIGURAÇÃO',
  vps: 'VPS',
  terminal: 'TERMINAL'
}

/** Rótulo da seção "sem grupo" — nunca uma `tag` de verdade, só a chave interna de agrupamento local. */
const SEM_GRUPO = '__sem_grupo__'

/** G.14 onda 2, achados #54-57 (docs/G14-AUDITORIA.md): o tipo próprio do
 * `dataTransfer` — não `text/plain` (que qualquer coisa arrastada de fora
 * também preenche, inclusive um pedaço de texto selecionado sem querer) —
 * assim `onDragOver` sabe, sem ler o `dataTransfer` (que o navegador só
 * deixa ler de verdade no `drop`), se o que está passando por cima é UMA
 * CONVERSA desta lista. */
const TIPO_ARRASTO_CONVERSA = 'application/x-mikoshi-conversa'

type PropsListaDeConversas = {
  conversas: ConversaResumo[]
  ativa: string | null
  onAbrir: (sessionId: string) => void
  onRenomear: (sessionId: string, titulo: string) => void
  onAgrupar: (sessionId: string, grupo: string | null) => void
}

/**
 * G.13 item 7 (docs/G13-PALCO-NO-USO-REAL.md §Onda 3): a lista com grupos,
 * "igual ao app Claude Code" — seções recolhíveis, "sem grupo" por último,
 * cada conversa com título e "há 2 h"/data, menu por conversa (renomear,
 * mover para grupo). Componente próprio (não inline no `App`) porque o
 * estado de UI — grupo recolhido, menu aberto, campo de renomear/novo grupo
 * — é todo local a ESTE painel, sem nada que o resto do chat precise saber.
 * O pedido do Jean: virou o CONTEÚDO da aba "conversas" da dock lateral —
 * sem cabeçalho nem "fechar" próprios (a dock já desenha os dois por cima
 * de qualquer aba selecionada) e sem `position: absolute` (não cobre mais
 * o corpo do chat).
 */
function ListaDeConversas({
  conversas,
  ativa,
  onAbrir,
  onRenomear,
  onAgrupar
}: PropsListaDeConversas): React.JSX.Element {
  const [gruposFechados, setGruposFechados] = useState<Set<string>>(new Set())
  const [menuAberto, setMenuAberto] = useState<string | null>(null)
  const [renomeando, setRenomeando] = useState<string | null>(null)
  const [tituloDraft, setTituloDraft] = useState('')
  const [movendoGrupo, setMovendoGrupo] = useState<string | null>(null)
  const [grupoNovoDraft, setGrupoNovoDraft] = useState('')
  // G.14 onda 2, achados #54-57: `arrastando` é o sessionId sendo arrastado
  // agora (posto no `dragstart`, único jeito confiável de saber o GRUPO de
  // origem durante o `dragover` — o navegador só deixa ler o `dataTransfer`
  // de verdade no `drop`). `alvoSobre` é a chave do grupo (ou `SEM_GRUPO`)
  // destacada — só um por vez, `dragleave` de um cabeçalho limpa só se ele
  // ainda for o alvo (evita a corrida "entrou no próximo antes do dragleave
  // do anterior chegar").
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [alvoSobre, setAlvoSobre] = useState<string | null>(null)

  const grupos = new Map<string, ConversaResumo[]>()
  for (const c of conversas) {
    const chave = c.grupo ?? SEM_GRUPO
    const lista = grupos.get(chave)
    if (lista) lista.push(c)
    else grupos.set(chave, [c])
  }
  const nomesDeGrupo = [...grupos.keys()]
    .filter((g) => g !== SEM_GRUPO)
    .sort((a, b) => a.localeCompare(b))
  if (grupos.has(SEM_GRUPO)) nomesDeGrupo.push(SEM_GRUPO)

  const gruposExistentes = [
    ...new Set(conversas.map((c) => c.grupo).filter((g): g is string => !!g))
  ].sort((a, b) => a.localeCompare(b))

  function alternarGrupo(chave: string): void {
    setGruposFechados((prev) => {
      const proximo = new Set(prev)
      if (proximo.has(chave)) proximo.delete(chave)
      else proximo.add(chave)
      return proximo
    })
  }

  function iniciarRenomear(c: ConversaResumo): void {
    setMenuAberto(null)
    setMovendoGrupo(null)
    setRenomeando(c.sessionId)
    setTituloDraft(c.titulo)
  }

  function confirmarRenomear(sessionId: string): void {
    const titulo = tituloDraft.trim()
    if (titulo) onRenomear(sessionId, titulo)
    setRenomeando(null)
  }

  /** O grupo (ou `SEM_GRUPO`) de quem está sendo arrastado agora — só existe
   * com um arrasto em andamento; usado para "soltar no PRÓPRIO grupo não
   * chama nada" sem precisar ler o `dataTransfer` durante o `dragover`. */
  function grupoDoArrastando(): string | null {
    if (arrastando == null) return null
    const c = conversas.find((x) => x.sessionId === arrastando)
    return c ? (c.grupo ?? SEM_GRUPO) : null
  }

  function aoIniciarArrastoDaConversa(e: React.DragEvent<HTMLDivElement>, c: ConversaResumo): void {
    e.dataTransfer.setData(TIPO_ARRASTO_CONVERSA, c.sessionId)
    e.dataTransfer.effectAllowed = 'move'
    setArrastando(c.sessionId)
  }

  /** Cancelar (Esc, soltar fora de um alvo válido) dispara `dragend` sempre
   * — é o único evento garantido no fim de um arrasto HTML5, soltura válida
   * inclusa (o `drop` já limpa os dois estados também, então isto aqui é
   * redundante nesse caso e o ÚNICO jeito de limpar no caso de cancelamento). */
  function aoTerminarArrastoDaConversa(): void {
    setArrastando(null)
    setAlvoSobre(null)
  }

  function aoPassarArrastoSobreGrupo(e: React.DragEvent<HTMLElement>, chave: string): void {
    if (!e.dataTransfer.types.includes(TIPO_ARRASTO_CONVERSA)) return
    e.preventDefault() // sem isto o navegador recusa o `drop` (comportamento padrão: não é uma zona de soltura)
    e.dataTransfer.dropEffect = 'move'
    setAlvoSobre(chave === grupoDoArrastando() ? null : chave)
  }

  function aoSairDoGrupo(chave: string): void {
    setAlvoSobre((atual) => (atual === chave ? null : atual))
  }

  function aoSoltarNoGrupo(e: React.DragEvent<HTMLElement>, chave: string): void {
    e.preventDefault()
    const sessionId = e.dataTransfer.getData(TIPO_ARRASTO_CONVERSA)
    setAlvoSobre(null)
    setArrastando(null)
    if (!sessionId) return
    if (chave === grupoDoArrastando()) return // soltar no próprio grupo não chama nada
    onAgrupar(sessionId, chave === SEM_GRUPO ? null : chave)
  }

  return (
    <div className="mikoshi-materializar">
      {conversas.length === 0 && (
        <p className="mk-pin mt-10 text-center" style={{ fontSize: '13px' }}>
          nenhuma conversa ainda
        </p>
      )}

      {nomesDeGrupo.map((chave) => {
        const itensDoGrupo = grupos.get(chave) ?? []
        const fechado = gruposFechados.has(chave)
        const rotulo = chave === SEM_GRUPO ? 'sem grupo' : chave
        return (
          <div key={chave} className="mb-1">
            <button
              className={`mk-lista-grupo-cabecalho ${alvoSobre === chave ? 'mk-lista-grupo-cabecalho-alvo' : ''}`}
              onClick={() => alternarGrupo(chave)}
              onDragOver={(e) => aoPassarArrastoSobreGrupo(e, chave)}
              onDragLeave={() => aoSairDoGrupo(chave)}
              onDrop={(e) => aoSoltarNoGrupo(e, chave)}
            >
              <IconeSeta
                className={`mk-lista-grupo-seta ${fechado ? 'mk-lista-grupo-seta-fechada' : ''}`}
              />
              <span className="mk-serigrafia" style={{ fontSize: '10px' }}>
                {rotulo.toUpperCase()}
              </span>
              <span className="mk-pin" style={{ fontSize: '10px' }}>
                {itensDoGrupo.length}
              </span>
            </button>

            {!fechado &&
              itensDoGrupo.map((c) => (
                <div
                  key={c.sessionId}
                  draggable
                  className={`mk-lista-item ${c.sessionId === ativa ? 'mk-lista-item-ativa' : ''}`}
                  onClick={() => renomeando !== c.sessionId && onAbrir(c.sessionId)}
                  onDragStart={(e) => aoIniciarArrastoDaConversa(e, c)}
                  onDragEnd={aoTerminarArrastoDaConversa}
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    {renomeando === c.sessionId ? (
                      <input
                        autoFocus
                        className="mk-campo"
                        style={{ padding: '4px 8px', fontSize: '13px' }}
                        value={tituloDraft}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setTituloDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') confirmarRenomear(c.sessionId)
                          if (e.key === 'Escape') setRenomeando(null)
                        }}
                        onBlur={() => confirmarRenomear(c.sessionId)}
                      />
                    ) : (
                      <span
                        className="overflow-hidden text-ellipsis whitespace-nowrap"
                        style={{ fontSize: '14px', color: 'var(--mk-texto)' }}
                      >
                        {c.titulo}
                      </span>
                    )}
                    <span className="mk-pin" style={{ fontSize: '11px' }}>
                      {haQuanto(c.atualizadaEm)}
                    </span>
                  </div>

                  <button
                    className="mk-chave mk-chave-fantasma flex items-center"
                    style={{ padding: '4px' }}
                    onClick={(e) => {
                      e.stopPropagation()
                      setMovendoGrupo(null)
                      setMenuAberto((prev) => (prev === c.sessionId ? null : c.sessionId))
                    }}
                    title="opções"
                  >
                    <IconeMenu />
                  </button>

                  {menuAberto === c.sessionId && (
                    <div
                      className="mk-cartao mk-lista-item-menu"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {movendoGrupo === c.sessionId ? (
                        <>
                          {gruposExistentes.map((g) => (
                            <button
                              key={g}
                              className="mk-lista-item-menu-opcao"
                              onClick={() => {
                                onAgrupar(c.sessionId, g)
                                setMenuAberto(null)
                                setMovendoGrupo(null)
                              }}
                            >
                              {g}
                            </button>
                          ))}
                          <div className="flex items-center gap-1 px-1 py-1">
                            <input
                              autoFocus
                              className="mk-campo flex-1"
                              // G.14 onda 3, achado #37-41: prosa curta (nome de grupo) — degrau Label, igual ao campo de renomear logo acima.
                              style={{ padding: '4px 6px', fontSize: '13px' }}
                              placeholder="novo grupo…"
                              value={grupoNovoDraft}
                              onChange={(e) => setGrupoNovoDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && grupoNovoDraft.trim()) {
                                  onAgrupar(c.sessionId, grupoNovoDraft.trim())
                                  setGrupoNovoDraft('')
                                  setMenuAberto(null)
                                  setMovendoGrupo(null)
                                }
                              }}
                            />
                          </div>
                          {c.grupo && (
                            <button
                              className="mk-lista-item-menu-opcao"
                              onClick={() => {
                                onAgrupar(c.sessionId, null)
                                setMenuAberto(null)
                                setMovendoGrupo(null)
                              }}
                            >
                              tirar do grupo
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            className="mk-lista-item-menu-opcao"
                            onClick={() => iniciarRenomear(c)}
                          >
                            renomear
                          </button>
                          <button
                            className="mk-lista-item-menu-opcao"
                            title="alternativa por teclado ao arrastar a conversa até um grupo"
                            onClick={() => {
                              setGrupoNovoDraft('')
                              setMovendoGrupo(c.sessionId)
                            }}
                          >
                            mover para grupo…
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )
      })}
    </div>
  )
}

/**
 * O medidor de nível do rodapé (G.11 §3): seis barras de 4px, verdes
 * conforme `runtime.nivel` — apagadas em repouso, sem sidecar próprio (é a
 * mesma amostra que O AGORA, no trilho, também lê).
 */
function Medidor({ nivel, ativo }: { nivel: number; ativo: boolean }): React.JSX.Element {
  const alturas = [6, 10, 14, 18, 13, 8]
  // G.20 §5.1b (docs/G20-AJUSTES-DE-INTERFACE.md §5.1b): o bloco de fora tem
  // 40px e centra as barras verticalmente (`items-center`) — antes era um
  // `paddingBottom` de 11px pensado para o alinhamento antigo pela base, que
  // subia o medidor assim que a fileira virou `items-center`.
  return (
    <div className="flex items-center" style={{ height: '40px' }}>
      <div className="flex items-end gap-0.5" style={{ height: '18px' }}>
        {alturas.map((altura, i) => {
          const limite = (i + 1) * 0.02
          const aceso = ativo && nivel > limite
          return (
            <span
              key={i}
              style={{
                width: '4px',
                height: `${altura}px`,
                background: aceso ? 'var(--mk-verde)' : 'var(--mk-painel-borda)'
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

export default App
