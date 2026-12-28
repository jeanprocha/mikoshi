/**
 * `testar_na_tela` — a ferramenta de NAVEGADOR da Arquiteta (decisão do Jean, 2026-10-25; item 1 de
 * docs/REAVALIACAO-CAPACIDADES.md). Antes dela, todo critério de SPEC que falava de tela ("selecionar o cliente mostra o
 * endereço", "a busca da Nova OS acha pelo nome") só se provava de um jeito: o Jean abrindo o sistema e conferindo à mão.
 *
 * O que mora aqui é a parte PURA e o que a Arquiteta precisa para montar a chamada: validação dos passos, regra de hosts,
 * máscara de dado sensível, resumo de rede/console, leitura da ficha do login e o disparo do processo filho. O navegador de
 * verdade (Playwright) roda em `ponte/navegador.mjs`, num PROCESSO FILHO com teto de tempo — um Chromium travado não prende a
 * sessão da Arquiteta, e o `kill` do filho é o último recurso quando o teto estoura. O filho importa o bundle deste arquivo
 * (`ponte/navegador.bundle.mjs`), então a máscara e a regra de hosts são UMA só, a que o teste exercita.
 *
 * Limites de segurança, todos aqui e não no prompt:
 *  - só http/https e só hosts DECLARADOS para o projeto (os do login, os da ficha e os do preview vivo) — qualquer outro
 *    host é recusado antes de abrir o navegador, e navegação de página para fora da lista é abortada dentro dele;
 *  - a senha do login nunca passa por aqui: a ficha (`navegador.json`) só nomeia as CHAVES do `segredos.env`, e o filho lê os
 *    valores direto do arquivo;
 *  - nada de `Authorization`, cookie, `X-Sessao`, senha ou token sai em rede, console, texto lido ou resumo.
 */
import { spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { pathToFileURL } from 'url'
import { pastaIA } from './pastaIA'
import { ambienteEmMontagem, esperarAmbiente, hostsDoAmbienteDePe, lerRegistroDoAmbiente } from './ambienteDaAtividade'
import { repositoriosDefasadosNoPreview } from './preview'
import { MAX_TEXTO_DE_DOCUMENTO } from './arquivoBaixado'
import { naInstancia, PREFIXO_SEM_ACESSO_PELA_VPS } from './instanciaDoExecutor'
// A MESMA regra de produção do `dados_de_teste` (o nome do ambiente diz "prod"): a guarda de produção da prova de tela não cria outra.
import { ehAmbienteDeProducao } from './escritasNaVps'

// O filho (`ponte/arquivo-baixado.mjs`) só importa vizinhos: a parte pura do arquivo baixado sai por este bundle.
export * from './arquivoBaixado'

/** Um passo é uma das ações simples abaixo. A lista é fechada de propósito: o que não está aqui não existe. */
export const ACOES_DE_TELA = ['abrir', 'clicar', 'digitar', 'escolher', 'teclar', 'esperar', 'ler', 'foto', 'conferir', 'resposta', 'janela', 'medir', 'confirmar', 'mapa'] as const
export type AcaoDeTela = (typeof ACOES_DE_TELA)[number]

export const LIMITE_PADRAO_DO_MAPA = 80
const MIN_LIMITE_DO_MAPA = 20
const MAX_LIMITE_DO_MAPA = 200
export const MAX_TEXTO_DO_MAPA = 6000

/** Um elemento do `mapa`, já mascarado pelo filho: `linha` sem o alvo, e o `alvo` pronto para copiar num passo. */
export type ItemDoMapa = { linha: string; alvo: string; janela?: string | null }

/**
 * O texto do `mapa`: uma linha por elemento, com o alvo no FIM (copia-se até o fim da linha). `total` é quantos há na tela; o que o `limite`
 * ou o teto de texto deixou fora vira a última linha, para o agente saber que o mapa não é a tela inteira.
 */
export function montarMapaDaTela(itens: readonly ItemDoMapa[], total: number, teto: number = MAX_TEXTO_DO_MAPA): { texto: string; listados: number } {
  if (total === 0) return { texto: '(nenhum campo, botão ou link visível aqui)', listados: 0 }
  const linhas: string[] = []
  let tamanho = 0
  let listados = 0
  let janela: string | null = null
  // A sobra da linha de "não listados", para ela caber dentro do teto.
  const reserva = 100
  for (const item of itens) {
    const novas: string[] = []
    if ((item.janela ?? null) !== janela) novas.push(item.janela ? `[na janela interna ${item.janela}]` : '[no documento principal]')
    novas.push(`- ${item.linha} | alvo: ${item.alvo}`)
    const custo = novas.join('\n').length + 1
    if (tamanho + custo > teto - reserva) break
    linhas.push(...novas)
    tamanho += custo
    janela = item.janela ?? null
    listados++
  }
  if (total > listados) linhas.push(`(+${total - listados} elementos não listados; use \`alvo\` para olhar uma região)`)
  return { texto: linhas.join('\n'), listados }
}

export type PassoDeTela = {
  acao: AcaoDeTela
  /**
   * `janela`: a largura (e, opcional, a altura) da janela em px, de 320 a 1920 — vale para os passos seguintes. 10/11 (REIN, card do
   * Cliente): o critério "no celular (390 px)" ficou não-testável porque a prova só abria na largura padrão.
   */
  largura?: number
  altura?: number
  /**
   * `medir` com `alvo`: as propriedades CSS a ler do estilo calculado (até 12; padrão `PROPRIEDADES_DA_MEDICAO`). 10/11 (REIN, Novo
   * cliente): "no mesmo estilo do Novo endereço" e "10px, caixa alta, cinza" ficaram conferidos só pela leitura do código, porque a
   * prova de tela não lia estilo — a QA mede os dois botões e compara.
   */
  propriedades?: string[]
  /** `mapa`: quantos elementos listar, no máximo (padrão `LIMITE_PADRAO_DO_MAPA`). */
  limite?: number
  /** `ler` com `alvo`: lê o valor do campo mesmo oculto (`input type="hidden"`). Padrão: só o visível. */
  oculto?: boolean
  /**
   * `ler`, `conferir` e `foto` quando o passo anterior BAIXOU um arquivo (14/12, DANFE da 22577): a página do PDF (a partir de 1) e, se
   * o que veio foi um zip, o arquivo de dentro (o nome ou um pedaço dele). Sem arquivo baixado na frente, os dois são recusados no passo.
   */
  pagina?: number
  arquivo?: string
  /**
   * `medir` sem `alvo`: falha se a página rola na horizontal, se algum elemento passa da borda direita ou se algum contêiner rola de
   * lado. 10/11: o critério "390 px sem rolagem horizontal" passou só pela foto. Com `alvo`, mede SÓ aquele elemento e o que está
   * dentro dele: 11/11 (7.3 da REIN), o critério era o formulário de endereço em 390 px e a medição da página inteira acusou a tabela
   * de OS, que já rolava antes e estava fora do diff — duas rodadas da QA e um "prove a olho" para o Jean.
   */
  semRolagem?: boolean
  /** `abrir`: o endereço. `resposta`: um trecho do endereço da chamada que a tela fez à Api (`/api/os/25`). */
  url?: string
  /** `clicar`, `digitar`, `escolher`, `esperar`, `ler` (e `conferir`, para limitar a área): onde — ver `interpretarAlvo`. */
  alvo?: string
  /** `digitar`: o que digitar. `conferir`: o texto que deve estar visível. `resposta`: o texto que o corpo da resposta deve conter. */
  texto?: string
  /**
   * `escolher`: a opção do `<select>` — casa pelo `value` da `<option>` ou pelo rótulo visível dela (sem diferenciar caixa nem espaço
   * repetido). Existe porque na quinta atividade da REIN (30/10) a QA trocou a loja de um `<select>` nativo com `teclar "T"`, caiu em
   * TUBIS por engano e criou 3 OS na loja errada; `teclar ArrowDown` por tentativa não é prova, é roleta.
   */
  opcao?: string
  /** `teclar`: a tecla (`Enter`, `Control+A`, `ArrowDown`). */
  tecla?: string
  /** `esperar`: até quando (ms); sem `alvo` é uma pausa. `conferir`: quanto esperar o texto aparecer. */
  ms?: number
  /** `foto`: o nome do arquivo (sem extensão). `confirmar`: o nome de uma confirmação declarada no login da ficha (`logins.<login>.confirmacoes`). */
  nome?: string
  /** `conferir`: compara SEM normalizar (espaço, quebra e caixa contam); com alvo de campo, o valor inteiro tem de ser igual. */
  exato?: boolean
  /**
   * `conferir`: passa quando o texto NÃO está visível (some até `ms`). BT (AVALIACAO-FECHAMENTO-REIN, 30/10): a QA provou "o Ver mais
   * some na última página" por um clique que FALHOU — o resultado estava certo, mas a prova saía como "FALHOU no passo 13".
   */
  ausente?: boolean
}

/**
 * `resposta` (rodada 4 da REIN, 08/11): o C7 guarda a sessão no sessionStorage, e o `chamar_api` não tem como obtê-la. A QA deixou C3 e
 * C4, os critérios de API, como "não testável aqui". O passo lê a resposta que a própria tela recebeu da Api, já autenticada. Rota de
 * sessão, login ou token nunca é lida: a resposta dela traz o token.
 */
export const RE_ROTA_DE_SESSAO = /sess(?:a|ã|%c3%a3)o|handoff|login|logout|token|oauth|\bauth|senha|password|credenc/i
/** Quantas respostas da Api o filho guarda por chamada, e o teto do corpo de cada uma. */
export const MAX_RESPOSTAS_DA_API = 300
export const MAX_BYTES_DA_RESPOSTA_NA_TELA = 256 * 1024

/** O corpo de uma resposta da Api, pronto para a prova: JSON com as chaves sensíveis e os segredos mascarados, ou o texto mascarado. */
export function corpoDaRespostaParaProva(corpo: string, segredos: readonly string[] = []): string {
  try {
    return JSON.stringify(mascararObjeto(JSON.parse(corpo), segredos), null, 2)
  } catch {
    return mascararTexto(String(corpo ?? ''), segredos)
  }
}

/** Teto de passos que a Arquiteta manda por chamada. O login da ficha tem o seu próprio teto. */
export const MAX_PASSOS_DE_TELA = 40
/** Teto de passos do login declarado na ficha. */
export const MAX_PASSOS_DE_LOGIN = 15
/**
 * 24/12/2026: a confirmação de senha declarada na ficha (o modal "Confirme sua senha", o "Modo Manual" que pede login e senha). A QA nunca
 * digita senha; o dono declara, DENTRO do login, passos curtos com `{{usuario}}`/`{{senha}}`, e a QA só os chama pelo nome (`confirmar`).
 * Os tetos são pequenos de propósito: confirmação é um modal, não um fluxo.
 */
export const MAX_CONFIRMACOES_POR_LOGIN = 8
export const MAX_PASSOS_DE_CONFIRMACAO = 8
/** Quantos `confirmar` cabem numa chamada de tela. */
export const MAX_CONFIRMAR_POR_CHAMADA = 3
/** Só estas ações valem dentro de uma confirmação: nada abre endereço, lê a tela, tira foto ou confere (e nada de `confirmar` dentro de `confirmar`). */
export const ACOES_DA_CONFIRMACAO = ['digitar', 'clicar', 'teclar', 'esperar'] as const
const RE_NOME_DE_LOGIN = /^[a-z0-9][a-z0-9_-]{0,40}$/i
/** Tempo máximo de UMA chamada (login incluso). */
export const TETO_DE_TELA_MS = 120_000
/** Maior espera/pausa de um passo. */
const MAX_ESPERA_MS = 30_000
/**
 * Quanto de texto lido (`ler`) volta à Arquiteta por passo. PENDENCIAS-V2 D3 (rodada 0 da REIN, 28/10): eram 3.000, e a página da OS
 * começa pelo menu e pela lista de 40 OS — a doca com a linha nova ficava fora do corte. Subiu para 6.000 e o texto passa a vir por
 * camadas (`montarTextoPorCamadas`: o que está sobreposto primeiro).
 */
export const MAX_TEXTO_LIDO = 6000

/**
 * D3: os nós que o `ler a tela` lê PRIMEIRO — diálogos, docas e painéis sobrepostos. O filho (`ponte/navegador.mjs`) coleta o
 * `innerText` deles antes do `main` e do resto; a lista mora aqui para o teste e o filho usarem a mesma.
 */
export const SELETORES_DE_CAMADA_SOBREPOSTA = ['[role="dialog"]', '[aria-modal="true"]', 'dialog[open]', '.dock', '.doca', '.drawer', '.modal', '.offcanvas', 'aside'] as const

/** Quantas janelas internas (iframes do mesmo site) o filho lê e usa como alvo; o resto é ignorado para o teto de texto não estourar. */
export const MAX_JANELAS_INTERNAS = 5
/** Iframe dentro de iframe: até este nível (1 = iframe direto da página). */
export const MAX_NIVEIS_DE_JANELA_INTERNA = 3
/** Teto de texto de UMA janela interna e de todas juntas: o `main` e o resto da tela têm de caber no `MAX_TEXTO_LIDO` depois delas. */
const MAX_TEXTO_POR_JANELA = 3000
const MAX_TEXTO_DAS_JANELAS = 4500

/** Uma janela interna (iframe do mesmo site e visível) lida pelo filho: o endereço dela e o `innerText` cru. */
export type JanelaInternaLida = { url: string; texto: string }

/**
 * Só o CAMINHO do endereço da janela (sem query nem hash: a query do PHP legado leva ids e, às vezes, token) — é o que a Arquiteta
 * vê no cabeçalho e no resultado do passo. Endereço que não é http(s) (about:blank, srcdoc) aparece como está.
 */
export function caminhoDeJanelaInterna(url: string): string {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u.pathname || '/' : url.split(/[?#]/)[0]
  } catch {
    return String(url).split(/[?#]/)[0]
  }
}

/** O que o filho coletou da página, por camada, para `montarTextoPorCamadas` ordenar (tudo `innerText` cru). */
export type TextoPorCamadas = {
  /** O texto de cada nó sobreposto (diálogo, doca, painel, o maior elemento fixo/absoluto com z-index alto), na ordem do documento. */
  camada: readonly string[]
  /** O `innerText` do `main` (ou vazio). */
  principal: string
  /** O `innerText` do `body` inteiro. */
  resto: string
  /** Janelas internas (iframes do mesmo site, visíveis), já na ordem de leitura (a de cima primeiro). `innerText` de um iframe NÃO entra no do documento que o contém. */
  janelas?: readonly JanelaInternaLida[]
  /** Iframes visíveis que NÃO são lidos nem tocados: `host` de outro site, ou o endereço do CAPTCHA. */
  naoLidas?: readonly { host: string; captcha: boolean }[]
}

/**
 * D3 (rodada 0: `ler a tela` devolveu o menu e a lista, e a doca ficou depois do corte): monta o texto lido NESTA ordem — a camada
 * sobreposta, o `main`, o resto — e tira do "resto" o que já entrou (o `innerText` do body contém o dos filhos), para o teto não
 * ser gasto duas vezes com o mesmo texto. Pura: o filho coleta, aqui se ordena. `camadaCaracteres` é o que o resumo mostra
 * ("camada sobreposta: N caracteres").
 *
 * Janela interna (iframe do mesmo site; a janela do item do Ctrl-e é um `<iframe>` por cima da página): vem ANTES de tudo, porque
 * é o que a pessoa está olhando, cada uma com o cabeçalho `[janela interna: /caminho.php]`. Cada janela e o conjunto delas têm teto
 * próprio, senão uma janela longa comeria o `main` no corte do `MAX_TEXTO_LIDO`. Iframe de outro site (ou CAPTCHA) só ganha uma linha.
 */
export function montarTextoPorCamadas(partes: TextoPorCamadas): { texto: string; camadaCaracteres: number; janelas: string[] } {
  const limpar = (s: string): string => String(s ?? '').replace(/\s+/g, ' ').trim()
  const camada = partes.camada.map(limpar).filter(Boolean)
  // Nó sobreposto dentro de outro já coletado (uma doca com um diálogo): o maior contém o menor; fica só o maior.
  const camadaSemRepetidos = camada.filter((t, i) => !camada.some((outro, j) => j !== i && outro.length > t.length && outro.includes(t)))
  let resto = limpar(partes.resto)
  const principal = limpar(partes.principal)
  const vistos = new Set<string>()
  const blocosDeJanela: string[] = []
  const caminhos: string[] = []
  const textosDeJanela: string[] = []
  let gasto = 0
  for (const j of partes.janelas ?? []) {
    let t = limpar(j.texto)
    // Vazia não entra; duas janelas com o mesmo texto (o mesmo iframe duas vezes) contam uma.
    if (!t || vistos.has(t)) continue
    vistos.add(t)
    const cabecalho = `[janela interna: ${caminhoDeJanelaInterna(j.url)}]`
    const sobra = MAX_TEXTO_DAS_JANELAS - gasto
    if (sobra <= 0) break
    const teto = Math.min(MAX_TEXTO_POR_JANELA, sobra)
    const original = t
    if (t.length > teto) t = `${t.slice(0, teto)} […]`
    gasto += t.length
    blocosDeJanela.push(`${cabecalho} ${t}`)
    caminhos.push(caminhoDeJanelaInterna(j.url))
    textosDeJanela.push(original)
  }
  for (const t of [...textosDeJanela, ...camadaSemRepetidos, principal]) {
    if (t && resto.includes(t)) resto = limpar(resto.replace(t, ' '))
  }
  const blocos: string[] = [...blocosDeJanela]
  // Uma linha por site: página com vários iframes do mesmo host (anúncio, vídeo) não gasta o teto repetindo o aviso.
  const avisos = new Set<string>()
  for (const o of partes.naoLidas ?? []) {
    avisos.add(o.captcha ? `[janela interna de CAPTCHA: ${o.host}, não lida]` : `[janela interna de outro site: ${o.host}, não lida]`)
  }
  blocos.push(...avisos)
  const camadaTexto = camadaSemRepetidos.join(' · ')
  if (camadaTexto) blocos.push(`[camada sobreposta] ${camadaTexto}`)
  if (principal) blocos.push(`[principal] ${principal}`)
  const temAntes = blocos.length > 0
  if (resto) blocos.push(temAntes ? `[resto da tela] ${resto}` : resto)
  return { texto: blocos.join('\n'), camadaCaracteres: camadaTexto.length, janelas: caminhos }
}

const PLACEHOLDERS = ['usuario', 'senha', 'url'] as const
const RE_PLACEHOLDER = /\{\{\s*(usuario|senha|url)\s*\}\}/g
const RE_NOME_FOTO = /^[a-z0-9][a-z0-9_-]{0,60}$/i
const RE_TECLA = /^[A-Za-z0-9+_ -]{1,40}$/
/** `digitar` com `repetir`: o teto de `vezes` e do texto montado (16/11, rodada 6 da REIN). */
export const TETO_DO_REPETIR_DE_TELA = 20000
const RE_PROPRIEDADE_CSS = /^-{0,2}[a-zA-Z][a-zA-Z-]{1,40}$/

/** O que o `medir` lê de um elemento quando a QA não diz as propriedades: o que um critério de "mesmo estilo" costuma cobrar. */
export const PROPRIEDADES_DA_MEDICAO = ['font-size', 'font-weight', 'text-transform', 'letter-spacing', 'color', 'background-color', 'border', 'border-radius', 'padding'] as const

/** O que o filho mediu da página inteira (`medir` sem alvo). `passam`/`rolam`: a descrição curta de cada elemento (até 5). */
export type MedidaDeRolagem = {
  janela: number
  pagina: number
  passam: readonly string[]
  rolam: readonly string[]
  /** Medida só dentro deste elemento (`medir` com `alvo` e `semRolagem`): a largura da página não conta. */
  elemento?: string
}

/** O texto do `medir` sem alvo, e se há rolagem horizontal (página mais larga que a janela, elemento além da borda ou contêiner que rola de lado). */
export function resumirRolagem(m: MedidaDeRolagem): { detalhe: string; temRolagem: boolean } {
  const aMais = m.elemento ? 0 : m.pagina - m.janela
  const partes = [
    m.elemento
      ? `medi só dentro de ${m.elemento}, janela de ${m.janela} px (a rolagem do resto da página não conta)`
      : aMais > 1
        ? `ROLAGEM: a página tem ${m.pagina} px numa janela de ${m.janela} (${aMais} px a mais)`
        : `janela de ${m.janela} px, a página cabe (sem rolagem horizontal)`
  ]
  partes.push(m.passam.length ? `passam da borda direita: ${m.passam.join('; ')}` : 'nenhum elemento passa da borda')
  partes.push(m.rolam.length ? `rolam de lado por dentro: ${m.rolam.join('; ')}` : 'nenhum contêiner rola de lado')
  return { detalhe: partes.join(' · '), temRolagem: aMais > 1 || m.passam.length > 0 || m.rolam.length > 0 }
}

/** O que o filho mediu de um elemento (`medir` com alvo). */
export type MedidaDeEstilo = { elemento: string; x: number; y: number; largura: number; altura: number; estilos: Readonly<Record<string, string>>; passaDaBorda: boolean }

/** O texto do `medir` com alvo: o elemento, a caixa e as propriedades, numa linha que a QA compara com a de outro elemento. */
export function resumirEstilo(m: MedidaDeEstilo, quantos = 1): string {
  const estilos = Object.entries(m.estilos).map(([k, v]) => `${k}: ${String(v).replace(/\s+/g, ' ').trim() || '(vazio)'}`).join('; ')
  const varios = quantos > 1 ? ` (${quantos} correspondências visíveis; medi a da frente)` : ''
  const borda = m.passaDaBorda ? ' · PASSA da borda direita da janela' : ''
  return `${m.elemento} — ${m.largura}×${m.altura} px em (${m.x}, ${m.y})${borda}${varios} · ${estilos}`
}

/** Os papéis ARIA que `papel=` aceita — a lista é do Playwright (`getByRole`), recortada no que serve a uma tela de sistema. */
const PAPEIS = new Set([
  'button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'listbox', 'option', 'tab', 'tabpanel', 'menu', 'menuitem',
  'row', 'cell', 'columnheader', 'gridcell', 'heading', 'dialog', 'alert', 'listitem', 'list', 'table', 'img', 'switch',
  'searchbox', 'spinbutton', 'slider', 'treeitem', 'navigation', 'region', 'form'
])

export type ValidacaoDePassos = { ok: true; passos: PassoDeTela[] } | { ok: false; motivo: string }

/**
 * Valida a lista de passos. Devolve o motivo POR PASSO ("passo 3 (clicar): falta `alvo`") porque quem lê é a Arquiteta, que
 * precisa saber o que corrigir. `permitirPlaceholders` só vale para o login da ficha: `{{usuario}}`, `{{senha}}` e `{{url}}`
 * são trocados pelo filho com os valores do `segredos.env`; nos passos da Arquiteta eles são recusados — senão ela poderia
 * pedir ao navegador para digitar a senha onde quisesse.
 */
export function validarPassos(entrada: unknown, opcoes: { max?: number; permitirPlaceholders?: boolean; unidade?: string } = {}): ValidacaoDePassos {
  const max = opcoes.max ?? MAX_PASSOS_DE_TELA
  const unidade = opcoes.unidade ?? 'chamada'
  if (!Array.isArray(entrada)) return { ok: false, motivo: '`passos` precisa ser uma lista' }
  if (entrada.length === 0) return { ok: false, motivo: 'a lista de passos está vazia' }
  if (entrada.length > max) return { ok: false, motivo: `${entrada.length} passos; o máximo por ${unidade} é ${max}${unidade === 'chamada' ? ' — quebre em duas chamadas' : ''}` }
  const passos: PassoDeTela[] = []
  for (const [i, bruto] of entrada.entries()) {
    const n = i + 1
    if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return { ok: false, motivo: `passo ${n}: precisa ser um objeto { acao, ... }` }
    const p = bruto as Record<string, unknown>
    const acao = p.acao
    if (typeof acao !== 'string' || !(ACOES_DE_TELA as readonly string[]).includes(acao)) {
      return { ok: false, motivo: `passo ${n}: ação "${String(acao)}" não existe — as ações são ${ACOES_DE_TELA.join(', ')}` }
    }
    const falta = (campo: string) => ({ ok: false as const, motivo: `passo ${n} (${acao}): falta \`${campo}\`` })
    const texto = (campo: string, teto: number): string | null => {
      const v = p[campo]
      return typeof v === 'string' && v.length > 0 && v.length <= teto ? v : null
    }
    const limpo: PassoDeTela = { acao: acao as AcaoDeTela }
    // `pagina` e `arquivo` (do arquivo baixado) valem em ler, conferir, foto e esperar; devolve o motivo da recusa, ou null.
    const doArquivo = (): string | null => {
      if (p.pagina !== undefined) {
        if (typeof p.pagina !== 'number' || !Number.isInteger(p.pagina) || p.pagina < 1 || p.pagina > 9999) return `passo ${n} (${acao}): \`pagina\` é o número da página do PDF baixado, a partir de 1`
        limpo.pagina = p.pagina
      }
      if (p.arquivo !== undefined) {
        if (typeof p.arquivo !== 'string' || !p.arquivo.trim() || p.arquivo.length > 200) return `passo ${n} (${acao}): \`arquivo\` é o nome (ou um pedaço do nome) de um arquivo de dentro do zip baixado, até 200 caracteres`
        limpo.arquivo = p.arquivo.trim()
      }
      return null
    }
    if (!opcoes.permitirPlaceholders) {
      for (const v of Object.values(p)) {
        if (typeof v === 'string' && /\{\{/.test(v)) return { ok: false, motivo: `passo ${n} (${acao}): "{{...}}" não existe aqui — o login é feito por \`entrar_como\`, e a senha nunca passa pelos passos. Se a tela pedir usuário e senha de novo, o caminho é o passo \`confirmar\` com o nome de uma confirmação que o dono declarou no login (só existe se declarada)` }
      }
    }
    switch (acao) {
      case 'abrir': {
        const url = texto('url', 2000)
        if (!url) return falta('url')
        limpo.url = url
        break
      }
      case 'clicar': {
        const alvo = texto('alvo', 300)
        if (!alvo) return falta('alvo')
        limpo.alvo = alvo
        break
      }
      case 'digitar': {
        const alvo = texto('alvo', 300)
        if (!alvo) return falta('alvo')
        // 16/11 (rodada 6 da REIN): o modelo não produz texto de tamanho exato à mão (pediu 501 e saíram 511 e 577), e o critério "acima do
        // limite" ficou sem prova em 3 provas. `repetir` monta o texto aqui, do tamanho exato; o passo grava "N caracteres" como sempre.
        if (p.repetir !== undefined) {
          if (p.texto !== undefined) return { ok: false, motivo: `passo ${n} (digitar): \`repetir\` e \`texto\` não vêm juntos — um monta o texto, o outro o traz pronto` }
          const r = p.repetir as { texto?: unknown; vezes?: unknown } | null
          const vezes = r && typeof r === 'object' ? r.vezes : undefined
          if (!r || typeof r !== 'object' || typeof r.texto !== 'string' || r.texto.length < 1 || r.texto.length > 200) return { ok: false, motivo: `passo ${n} (digitar): \`repetir.texto\` precisa ter de 1 a 200 caracteres` }
          if (typeof vezes !== 'number' || !Number.isInteger(vezes) || vezes < 1 || vezes > TETO_DO_REPETIR_DE_TELA) return { ok: false, motivo: `passo ${n} (digitar): \`repetir.vezes\` precisa ser um inteiro de 1 a ${TETO_DO_REPETIR_DE_TELA}` }
          if (r.texto.length * vezes > TETO_DO_REPETIR_DE_TELA) return { ok: false, motivo: `passo ${n} (digitar): o texto montado por \`repetir\` passa de ${TETO_DO_REPETIR_DE_TELA} caracteres` }
          limpo.alvo = alvo
          limpo.texto = r.texto.repeat(vezes)
          break
        }
        if (typeof p.texto !== 'string' || p.texto.length > 2000) return falta('texto')
        limpo.alvo = alvo
        limpo.texto = p.texto
        break
      }
      case 'escolher': {
        const alvo = texto('alvo', 300)
        if (!alvo) return falta('alvo')
        const opcao = texto('opcao', 300)
        if (!opcao) return falta('opcao')
        limpo.alvo = alvo
        limpo.opcao = opcao
        break
      }
      case 'teclar': {
        const tecla = texto('tecla', 40)
        if (!tecla || !RE_TECLA.test(tecla)) return { ok: false, motivo: `passo ${n} (teclar): \`tecla\` precisa ser um nome como Enter, Tab, Escape, ArrowDown ou Control+A` }
        limpo.tecla = tecla
        break
      }
      case 'esperar': {
        const alvo = typeof p.alvo === 'string' && p.alvo.length > 0 ? p.alvo.slice(0, 300) : undefined
        if (!alvo && p.ms === undefined) return { ok: false, motivo: `passo ${n} (esperar): informe \`alvo\` (o que esperar aparecer) ou \`ms\` (uma pausa)` }
        if (alvo) limpo.alvo = alvo
        const recusaDoArquivo = doArquivo()
        if (recusaDoArquivo) return { ok: false, motivo: recusaDoArquivo }
        break
      }
      case 'ler': {
        if (typeof p.alvo === 'string' && p.alvo.length > 0) limpo.alvo = p.alvo.slice(0, 300)
        const recusaDoArquivo = doArquivo()
        if (recusaDoArquivo) return { ok: false, motivo: recusaDoArquivo }
        // 13/12: `input type="hidden"` nunca é visível; com `oculto` o passo lê o valor do campo mesmo assim (só campo, só com alvo).
        if (p.oculto === true) {
          if (!limpo.alvo) return { ok: false, motivo: `passo ${n} (ler): \`oculto\` precisa de \`alvo\` (o campo cujo valor ler)` }
          limpo.oculto = true
        }
        break
      }
      case 'foto': {
        if (p.nome !== undefined) {
          if (typeof p.nome !== 'string' || !RE_NOME_FOTO.test(p.nome)) return { ok: false, motivo: `passo ${n} (foto): \`nome\` só aceita letras, números, "-" e "_" (até 60), sem extensão` }
          limpo.nome = p.nome
        }
        const recusaDoArquivo = doArquivo()
        if (recusaDoArquivo) return { ok: false, motivo: recusaDoArquivo }
        break
      }
      case 'resposta': {
        const url = texto('url', 300)
        if (!url) return { ok: false, motivo: `passo ${n} (resposta): falta \`url\` — um trecho do endereço da chamada que a tela faz à Api (ex.: "/api/os/25")` }
        if (RE_ROTA_DE_SESSAO.test(url)) return { ok: false, motivo: `passo ${n} (resposta): "${url}" é rota de sessão ou login, e a resposta dela traz o token — não se lê. Leia a rota do dado (a OS, o cliente)` }
        limpo.url = url
        const t = texto('texto', 300)
        if (t) limpo.texto = t
        break
      }
      case 'janela': {
        const medida = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null)
        const largura = medida(p.largura, 320, 1920)
        if (largura === null) return { ok: false, motivo: `passo ${n} (janela): \`largura\` precisa ser um inteiro de 320 a 1920 (ex.: 390 para celular)` }
        limpo.largura = largura
        if (p.altura !== undefined) {
          const altura = medida(p.altura, 480, 2000)
          if (altura === null) return { ok: false, motivo: `passo ${n} (janela): \`altura\` precisa ser um inteiro de 480 a 2000` }
          limpo.altura = altura
        }
        break
      }
      case 'medir': {
        if (typeof p.alvo === 'string' && p.alvo.length > 0) limpo.alvo = p.alvo.slice(0, 300)
        if (p.propriedades !== undefined) {
          if (!limpo.alvo) return { ok: false, motivo: `passo ${n} (medir): \`propriedades\` é do estilo de um elemento — informe o \`alvo\`` }
          const lista = p.propriedades
          if (!Array.isArray(lista) || lista.length === 0 || lista.length > 12 || !lista.every((x) => typeof x === 'string' && RE_PROPRIEDADE_CSS.test(x))) {
            return { ok: false, motivo: `passo ${n} (medir): \`propriedades\` é uma lista de 1 a 12 nomes de CSS como "font-size", "color", "text-transform"` }
          }
          limpo.propriedades = lista.map((x) => x.toLowerCase())
        }
        if (p.semRolagem !== undefined) {
          if (typeof p.semRolagem !== 'boolean') return { ok: false, motivo: `passo ${n} (medir): \`semRolagem\` precisa ser true ou false` }
          if (limpo.propriedades && p.semRolagem) return { ok: false, motivo: `passo ${n} (medir): \`semRolagem\` mede a rolagem, \`propriedades\` o estilo — meça cada um num passo` }
          if (p.semRolagem) limpo.semRolagem = true
        }
        break
      }
      case 'mapa': {
        // Recusa o que sobra: um `seletor` ou `regiao` ignorado calado devolveria o mapa da tela inteira como se fosse o da região.
        const sobra = Object.keys(p).filter((k) => p[k] !== undefined && !['acao', 'alvo', 'limite'].includes(k))
        if (sobra.length) return { ok: false, motivo: `passo ${n} (mapa): \`${sobra[0]}\` não existe neste passo — o mapa aceita só \`alvo\` (a região) e \`limite\`` }
        if (p.alvo !== undefined) {
          const alvo = texto('alvo', 300)
          if (!alvo) return { ok: false, motivo: `passo ${n} (mapa): \`alvo\` é a região a olhar, um texto de 1 a 300 caracteres` }
          limpo.alvo = alvo
        }
        if (p.limite !== undefined) {
          if (typeof p.limite !== 'number' || !Number.isInteger(p.limite) || p.limite < MIN_LIMITE_DO_MAPA || p.limite > MAX_LIMITE_DO_MAPA) {
            return { ok: false, motivo: `passo ${n} (mapa): \`limite\` precisa ser um inteiro de ${MIN_LIMITE_DO_MAPA} a ${MAX_LIMITE_DO_MAPA}` }
          }
          limpo.limite = p.limite
        }
        break
      }
      case 'confirmar': {
        const nome = texto('nome', 41)
        if (!nome || !RE_NOME_DE_LOGIN.test(nome)) return { ok: false, motivo: `passo ${n} (confirmar): falta \`nome\` — o nome de uma confirmação declarada no login (letras, números, "-" e "_")` }
        limpo.nome = nome
        break
      }
      case 'conferir': {
        const t = texto('texto', 300)
        if (!t) return falta('texto')
        limpo.texto = t
        if (typeof p.alvo === 'string' && p.alvo.length > 0) limpo.alvo = p.alvo.slice(0, 300)
        if (p.exato !== undefined) {
          if (typeof p.exato !== 'boolean') return { ok: false, motivo: `passo ${n} (conferir): \`exato\` precisa ser true ou false` }
          if (p.exato) limpo.exato = true
        }
        if (p.ausente !== undefined) {
          if (typeof p.ausente !== 'boolean') return { ok: false, motivo: `passo ${n} (conferir): \`ausente\` precisa ser true ou false` }
          if (p.ausente) limpo.ausente = true
        }
        const recusaDoArquivo = doArquivo()
        if (recusaDoArquivo) return { ok: false, motivo: recusaDoArquivo }
        break
      }
    }
    if (p.ms !== undefined) {
      if (typeof p.ms !== 'number' || !Number.isFinite(p.ms) || p.ms < 0 || p.ms > MAX_ESPERA_MS) {
        return { ok: false, motivo: `passo ${n} (${acao}): \`ms\` precisa ser um número entre 0 e ${MAX_ESPERA_MS}` }
      }
      if (acao === 'esperar' || acao === 'conferir' || acao === 'resposta') limpo.ms = Math.round(p.ms)
    }
    // `alvo` que não passa por `interpretarAlvo` só falharia no navegador, depois de gastar a chamada.
    if (limpo.alvo !== undefined && !limpo.alvo.includes('{{')) {
      const a = interpretarAlvo(limpo.alvo)
      if (!a.ok) return { ok: false, motivo: `passo ${n} (${acao}): ${a.motivo}` }
    }
    passos.push(limpo)
  }
  return { ok: true, passos }
}

export type AlvoInterpretado =
  | { ok: true; tipo: 'texto'; valor: string; exato: boolean }
  | { ok: true; tipo: 'papel'; papel: string; nome?: string }
  | { ok: true; tipo: 'rotulo'; valor: string }
  | { ok: true; tipo: 'placeholder'; valor: string }
  | { ok: true; tipo: 'css'; valor: string }
  | { ok: false; motivo: string }

/**
 * Como o `alvo` de um passo vira um localizador do Playwright. Sem prefixo é TEXTO VISÍVEL ("Salvar"); CSS exige `css=` — ou
 * começar com `#`, `.`, `[` ou `//`, que não são texto de tela. Prefixos: `texto=`, `texto-exato=`, `papel=button:Salvar`
 * (papel ARIA e, depois de ":", o nome acessível), `rotulo=Usuário`, `placeholder=Buscar`, `css=...`.
 * Sem esta regra fixa, "Entrar" poderia ser lido como a tag `<entrar>` por uma heurística, e o passo falharia sem explicação.
 */
export function interpretarAlvo(alvo: string): AlvoInterpretado {
  const a = alvo.trim()
  if (!a) return { ok: false, motivo: '`alvo` vazio' }
  const prefixo = /^(texto-exato|texto|papel|rotulo|placeholder|css)=([\s\S]*)$/.exec(a)
  if (!prefixo) {
    if (/^(#|\.|\[|\/\/)/.test(a)) return { ok: true, tipo: 'css', valor: a }
    return { ok: true, tipo: 'texto', valor: a, exato: false }
  }
  const [, tipo, resto] = prefixo
  const valor = resto.trim()
  if (!valor) return { ok: false, motivo: `\`${tipo}=\` sem valor` }
  switch (tipo) {
    case 'texto':
      return { ok: true, tipo: 'texto', valor, exato: false }
    case 'texto-exato':
      return { ok: true, tipo: 'texto', valor, exato: true }
    case 'rotulo':
      return { ok: true, tipo: 'rotulo', valor }
    case 'placeholder':
      return { ok: true, tipo: 'placeholder', valor }
    case 'css':
      return { ok: true, tipo: 'css', valor }
    default: {
      const [papel, ...nome] = valor.split(':')
      const p = papel.trim().toLowerCase()
      if (!PAPEIS.has(p)) return { ok: false, motivo: `papel "${papel}" desconhecido — use um destes: ${[...PAPEIS].join(', ')}` }
      const n = nome.join(':').trim()
      return { ok: true, tipo: 'papel', papel: p, ...(n ? { nome: n } : {}) }
    }
  }
}

/** Uma `<option>` como o filho a lê do DOM: o `value`, o rótulo visível e se está desabilitada. */
export type OpcaoDeSelect = { value: string; label: string; disabled?: boolean }

/** Quantas opções a mensagem de erro do passo `escolher` lista (o `<select>` de lojas/clientes pode ter centenas). */
export const MAX_OPCOES_NO_ERRO = 20

/**
 * O passo `escolher`: qual `<option>` o pedido (`opcao`) quer. Regra fixa e ESTRITA, de propósito: primeiro o `value` igual, depois o
 * rótulo visível igual (sem caixa nem espaço repetido) — nada de "contém". Na quinta atividade da REIN (30/10) a letra "T" digitada num
 * `<select>` caiu em TUBIS e criou três OS na loja errada; um casamento por pedaço repetiria o engano com outro nome ("Loja 1" achando
 * "Loja 10"). Quando não casa, a mensagem lista as opções (até 20) para o próximo passo já vir certo. Pura: o filho lê o DOM, aqui se decide.
 */
export function escolherOpcaoDoSelect(opcoes: readonly OpcaoDeSelect[], pedido: string): { ok: true; indice: number; aviso?: string } | { ok: false; motivo: string } {
  const norm = (s: string): string => String(s).replace(/\s+/g, ' ').trim().toLowerCase()
  const p = norm(pedido)
  const lista = (): string => {
    const mostradas = opcoes.slice(0, MAX_OPCOES_NO_ERRO).map((o) => `${JSON.stringify(o.label)}${o.value && norm(o.value) !== norm(o.label) ? ` (value ${JSON.stringify(o.value)})` : ''}${o.disabled ? ' [desabilitada]' : ''}`)
    return opcoes.length ? `as opções são: ${mostradas.join(', ')}${opcoes.length > MAX_OPCOES_NO_ERRO ? ` … e mais ${opcoes.length - MAX_OPCOES_NO_ERRO}` : ''}` : 'o <select> não tem nenhuma opção'
  }
  const porValor = opcoes.map((o, i) => ({ o, i })).filter(({ o }) => norm(o.value) === p && o.value !== '')
  const achadas = porValor.length ? porValor : opcoes.map((o, i) => ({ o, i })).filter(({ o }) => norm(o.label) === p)
  if (!achadas.length) return { ok: false, motivo: `não há opção ${JSON.stringify(pedido)} (nem como value, nem como rótulo exato) — ${lista()}` }
  const livres = achadas.filter(({ o }) => !o.disabled)
  if (!livres.length) return { ok: false, motivo: `a opção ${JSON.stringify(pedido)} existe mas está desabilitada — ${lista()}` }
  return { ok: true, indice: livres[0]!.i, ...(livres.length > 1 ? { aviso: `${livres.length} opções casam com ${JSON.stringify(pedido)}; escolhi a primeira` } : {}) }
}

/**
 * A regra de hosts. Só http/https (nada de `file:`, `data:`, `javascript:`), e o endereço precisa casar com uma entrada da lista:
 *  - `exemplo.com` — o host exato, em qualquer porta (o que se declara é a máquina);
 *  - `*.exemplo.com` — os subdomínios (não o domínio puro: declare os dois, se for o caso);
 *  - `127.0.0.1:47840/preview/abc/` — host, porta E prefixo de caminho. É como entra o preview da atividade: a porta 47840 da
 *    VPS é a da plataforma inteira, e só a pasta do preview dela é da prova.
 * Comparação por `URL` (não por texto): `http://permitido.com@outro.com/` tem host `outro.com`, e `permitido.com.outro.com` não casa.
 */
export function hostPermitido(url: string, hosts: readonly string[]): { ok: true; host: string } | { ok: false; motivo: string } {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return { ok: false, motivo: `"${url.slice(0, 80)}" não é um endereço completo (precisa de http:// ou https://)` }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, motivo: `só http e https; "${u.protocol}" não` }
  const host = u.hostname.toLowerCase()
  const porta = u.port || (u.protocol === 'https:' ? '443' : '80')
  const lista = hosts.map((h) => h.trim().toLowerCase()).filter(Boolean)
  const casa = lista.some((entrada) => {
    const m = /^([^:/]+)(?::(\d+))?(\/.*)?$/.exec(entrada)
    if (!m) return false
    const [, h, p, caminho] = m
    const hostCasa = h.startsWith('*.') ? host.endsWith(h.slice(1)) && host.length > h.length - 1 : host === h
    return hostCasa && (!p || p === porta) && (!caminho || u.pathname.toLowerCase().startsWith(caminho))
  })
  if (casa) return { ok: true, host }
  return {
    ok: false,
    motivo: `o endereço "${host}:${porta}${u.pathname.slice(0, 40)}" não está entre os declarados para este projeto (${lista.length ? lista.join(', ') : 'nenhum'}) — quem declara é o navegador.json do projeto (ou um preview vivo da atividade)`
  }
}

/** O host de uma URL, ou null (para montar a lista de hosts a partir de URLs da ficha). */
export function hostDe(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null
  } catch {
    return null
  }
}

// ------------------------------------------------------------------------------------------------ sensível

/** Chave cujo VALOR nunca sai (cabeçalho, campo de JSON, parâmetro de URL). */
const CHAVE_SENSIVEL = /(authorization|cookie|x-sessao|senha|passw(?:or)?d|passwd|token|secret|segredo|api[-_]?key|csrf|xsrf|jwt|credential|sessionid|session_id|sid$)/i
const MASCARA = '••••'

/** O mesmo teste, para a Arquiteta/teste poderem perguntar. */
export const ehChaveSensivel = (chave: string): boolean => CHAVE_SENSIVEL.test(chave)

/**
 * Tira de um TEXTO o que não pode sair: os valores secretos que o chamador conhece (senha e usuário do login), cabeçalhos
 * sensíveis, `Bearer`, JWT, e `campo=valor`/`"campo":"valor"` de chave sensível. Defesa em profundidade — o caminho certo é
 * não coletar o dado; isto cobre o que sobrar numa mensagem de console ou num texto lido da tela.
 */
export function mascararTexto(texto: string, segredos: readonly string[] = []): string {
  let t = texto
  for (const s of segredos) {
    if (s && s.length >= 3) t = t.split(s).join(MASCARA)
  }
  t = t.replace(/\b(authorization|proxy-authorization|cookie|set-cookie|x-sessao)(\s*[:=]\s*)[^\r\n]*/gi, (_m, k: string, sep: string) => `${k}${sep}${MASCARA}`)
  t = t.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, `Bearer ${MASCARA}`)
  t = t.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, MASCARA)
  t = t.replace(
    /(["']?\b[\w-]*(?:senha|passw(?:or)?d|passwd|token|secret|segredo|api[-_]?key|csrf|xsrf|credential)[\w-]*["']?[ \t]*[:=][ \t]*)("[^"]*"|'[^']*'|[^\s&,;}"']+)/gi,
    (_m, cabeca: string) => `${cabeca}${MASCARA}`
  )
  return t
}

/**
 * O valor de um INPUT/TEXTAREA como a Arquiteta o vê em `ler`: EXATO — entre aspas, com cada espaço de uma sequência de dois ou
 * mais trocado por `␠` (quebra e tab já saem escapados pelo JSON). Caso real (25/10, Nova OS): ela digitou "ZZ  YY" (dois
 * espaços), o `ler` colapsou para "ZZ YY" e ela não conseguiu provar que o campo guardava o que foi digitado. Texto de OUTROS
 * elementos continua normalizado (a tela mostra espaço de HTML colapsado; o campo guarda o que a pessoa digitou).
 * Mascara e corta no teto ANTES de formatar, para o segredo não escapar pelas aspas.
 */
export function mostrarValorDeCampo(valor: string, segredos: readonly string[] = [], teto: number = MAX_TEXTO_LIDO): string {
  return `valor do campo (${valor.length} caracteres): ${entreAspasComEspacosMarcados(mascararTexto(valor, segredos).slice(0, teto))}`
}

/** Um campo de formulário como o navegador o coleta (`coletarCamposNoNavegador`, em ponte/navegador.mjs). */
export type CampoLido = { rotulo: string; valor: string; tipo: 'texto' | 'caixa' | 'select' }

/** O máximo de campos e de caracteres por valor que o `ler` acrescenta ao texto: formulário grande não engole o resto da leitura. */
export const MAX_CAMPOS_LIDOS = 40
const MAX_VALOR_DE_CAMPO_LIDO = 120

/**
 * 15/11 (avaliação de 14/11, item 4.5): o `ler` devolvia só o texto visível, sem o valor dos campos; a QA escreveu "os campos pareciam
 * vazios" com a foto mostrando-os preenchidos. Agora o `ler` acrescenta, depois do texto, os campos do alvo no molde
 * `[Logradouro *: Rua da 6.4]`, `[UF: PR]`, `[Endereço principal: desmarcado]`. Campo vazio sai `(vazio)`; senha nunca chega aqui.
 * O valor passa por `mascararTexto` (segredo conhecido nunca aparece).
 */
export function formatarCamposLidos(campos: readonly CampoLido[], segredos: readonly string[] = []): string {
  const linhas = campos.slice(0, MAX_CAMPOS_LIDOS).map((c) => {
    const rotulo = mascararTexto(c.rotulo.replace(/\s+/g, ' ').trim() || 'campo sem rótulo', segredos)
    const valor = c.tipo === 'caixa' ? c.valor : mascararTexto(c.valor.replace(/\s+/g, ' ').trim(), segredos).slice(0, MAX_VALOR_DE_CAMPO_LIDO) || '(vazio)'
    return `[${rotulo}: ${valor}]`
  })
  if (!linhas.length) return ''
  const mais = campos.length > MAX_CAMPOS_LIDOS ? ` ... e mais ${campos.length - MAX_CAMPOS_LIDOS} campo(s)` : ''
  return `Campos (valor atual): ${linhas.join(' ')}${mais}`
}

/**
 * 15/11 (avaliação de 14/11, item 4.6): duas falhas do `conferir` foram um texto que só existe em `aria-label`/`title` (botão de
 * ícone). O `conferir` comum olha o texto visível E esses atributos; o de campo (valor de INPUT) segue só no valor.
 */
export function conferePorTextoOuAtributos(visivel: string, atributos: string, esperado: string, opcoes: { exato?: boolean; ehCampo?: boolean } = {}): boolean {
  if (textoConfere(visivel, esperado, opcoes)) return true
  if (opcoes.ehCampo || !atributos) return false
  return textoConfere(atributos, esperado, { exato: opcoes.exato, ehCampo: false })
}

/** O texto entre aspas (JSON: quebra e tab escapados), com cada espaço de uma sequência de dois ou mais trocado por `␠`. */
export function entreAspasComEspacosMarcados(texto: string): string {
  return JSON.stringify(texto).replace(/ {2,}/g, (m) => '␠'.repeat(m.length))
}

/**
 * A normalização da `conferir` comum: espaços colapsados, sem caixa e SEM ACENTO. D3 (rodada 0 da REIN): `esperar "Pendência no
 * Ctrl-e"` falhou com a linha na foto — a tela pode mostrar o texto em caixa alta (`text-transform`) ou a QA digitá-lo sem acento;
 * nenhum dos dois é motivo para a prova falhar. `exato: true` continua comparando como está.
 */
export const normalizarParaConferir = (s: string): string =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/**
 * A regra do `conferir`: comum = o texto aparece (sem diferenciar caixa nem quantidade de espaço); `exato` = SEM normalizar
 * (espaço, quebra e caixa contam) e, com alvo de campo, o valor inteiro tem de ser igual — "o campo guarda exatamente isto".
 */
export function textoConfere(visivel: string, esperado: string, opcoes: { exato?: boolean; ehCampo?: boolean } = {}): boolean {
  if (!opcoes.exato) return normalizarParaConferir(visivel).includes(normalizarParaConferir(esperado))
  return opcoes.ehCampo ? visivel === esperado : visivel.includes(esperado)
}

/** Uma URL sem valor de parâmetro sensível, sem fragmento, em até 300 caracteres. */
export function mascararUrl(url: string, segredos: readonly string[] = []): string {
  try {
    const u = new URL(url)
    for (const chave of [...u.searchParams.keys()]) {
      if (CHAVE_SENSIVEL.test(chave)) u.searchParams.set(chave, MASCARA)
    }
    u.hash = ''
    u.username = ''
    u.password = ''
    return mascararTexto(decodeURIComponent(u.toString()), segredos).slice(0, 300)
  } catch {
    return mascararTexto(url, segredos).slice(0, 300)
  }
}

/** Mascara um objeto qualquer (resposta de rede, resultado): valor de chave sensível vira `••••`, texto passa por `mascararTexto`. */
export function mascararObjeto(valor: unknown, segredos: readonly string[] = [], profundidade = 0): unknown {
  if (profundidade > 8) return MASCARA
  if (typeof valor === 'string') return mascararTexto(valor, segredos)
  if (Array.isArray(valor)) return valor.map((v) => mascararObjeto(v, segredos, profundidade + 1))
  if (valor && typeof valor === 'object') {
    const saida: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      saida[k] = CHAVE_SENSIVEL.test(k) && v !== null && v !== undefined && v !== '' ? MASCARA : mascararObjeto(v, segredos, profundidade + 1)
    }
    return saida
  }
  return valor
}

// ------------------------------------------------------------------------------------------------ rede e console

export type EventoDeRede = { metodo: string; url: string; status?: number; erro?: string; tipo?: string }
export type ResumoDeRede = {
  total: number
  /** Status >= 400 ou requisição que falhou. */
  falhas: { metodo: string; status?: number; erro?: string; url: string }[]
  /** As chamadas cujo caminho contém `/api/`, com o status. */
  api: { metodo: string; status?: number; url: string }[]
  /** Quantas falhas/chamadas ficaram de fora dos tetos abaixo. */
  cortadas: { falhas: number; api: number }
}

const MAX_FALHAS_NO_RESUMO = 40
const MAX_API_NO_RESUMO = 80

/** Resume a rede: o que falhou e o que é chamada de API. Cada URL já sai mascarada. Sem corpo, sem cabeçalho. */
export function resumirRede(eventos: readonly EventoDeRede[], segredos: readonly string[] = []): ResumoDeRede {
  const falhas: ResumoDeRede['falhas'] = []
  const api: ResumoDeRede['api'] = []
  let falhasTotais = 0
  let apiTotais = 0
  for (const e of eventos) {
    const url = mascararUrl(e.url, segredos)
    const falhou = e.erro !== undefined || (e.status !== undefined && e.status >= 400)
    let caminho = ''
    try {
      caminho = new URL(e.url).pathname
    } catch {
      caminho = e.url
    }
    if (falhou) {
      falhasTotais++
      if (falhas.length < MAX_FALHAS_NO_RESUMO) falhas.push({ metodo: e.metodo, ...(e.status !== undefined ? { status: e.status } : {}), ...(e.erro ? { erro: mascararTexto(e.erro, segredos).slice(0, 120) } : {}), url })
    }
    if (caminho.includes('/api/')) {
      apiTotais++
      if (api.length < MAX_API_NO_RESUMO) api.push({ metodo: e.metodo, ...(e.status !== undefined ? { status: e.status } : {}), url })
    }
  }
  return { total: eventos.length, falhas, api, cortadas: { falhas: falhasTotais - falhas.length, api: apiTotais - api.length } }
}

export type MensagemDeConsole = { tipo: string; texto: string }
const MAX_LINHAS_DE_CONSOLE = 200

/** O console como texto (uma linha por mensagem, mascarada e cortada) mais a contagem de erros/avisos. */
export function resumirConsole(mensagens: readonly MensagemDeConsole[], segredos: readonly string[] = []): { texto: string; erros: number; avisos: number } {
  let erros = 0
  let avisos = 0
  const linhas: string[] = []
  for (const m of mensagens) {
    const tipo = m.tipo === 'warning' ? 'warn' : m.tipo
    if (tipo === 'error' || tipo === 'pageerror') erros++
    else if (tipo === 'warn') avisos++
    if (linhas.length < MAX_LINHAS_DE_CONSOLE) linhas.push(`[${tipo}] ${mascararTexto(m.texto, segredos).replace(/\s+/g, ' ').slice(0, 500)}`)
  }
  const cortadas = mensagens.length - linhas.length
  if (cortadas > 0) linhas.push(`... (${cortadas} mensagens a mais, cortadas)`)
  return { texto: linhas.join('\n') + (linhas.length ? '\n' : ''), erros, avisos }
}

// ------------------------------------------------------------------------------------------------ CAPTCHA

/** O que o filho leu da página para saber se ela tem CAPTCHA: `src` de iframes e scripts, e quais globais existem. */
export type SinaisDeCaptcha = { srcs: readonly string[]; globais: readonly string[] }

/**
 * Quais CAPTCHAs a página TEM (não só qual desafio está na tela). 25/10, primeira prova da REIN: o login do Ctrl-e tem um
 * reCAPTCHA v2 INVISÍVEL amarrado ao botão; o desafio nunca aparece (o iframe `bframe` só nasce quando o Google pede), então
 * olhar só o desafio visível dizia "login" genérico e a Arquiteta concluiu "não é captcha". O sinal confiável é a presença do
 * widget: iframe ou script dos hosts conhecidos, ou o objeto global que o script define. Só detecta; nunca age sobre ele.
 */
export function classificarCaptcha(sinais: SinaisDeCaptcha): string[] {
  const srcs = sinais.srcs.map((s) => String(s))
  const tem = (re: RegExp): boolean => srcs.some((s) => re.test(s))
  const nomes: string[] = []
  if (tem(/recaptcha/i) || sinais.globais.includes('grecaptcha')) {
    // v3 não tem caixa: o script é carregado com `render=<chave>` (v2 usa `render=explicit` ou nada). Ela também cria um iframe
    // `size=invisible`, por isso o v3 é decidido primeiro.
    const v3 = srcs.some((s) => /recaptcha\/(?:api|enterprise)\.js\?[^#]*\brender=(?!explicit\b)[^&#]+/i.test(s))
    nomes.push(v3 ? 'reCAPTCHA v3' : tem(/[?&]size=invisible/i) ? 'reCAPTCHA invisível' : 'reCAPTCHA')
  }
  if (tem(/hcaptcha/i) || sinais.globais.includes('hcaptcha')) nomes.push('hCaptcha')
  if (tem(/challenges\.cloudflare\.com/i) || sinais.globais.includes('turnstile')) nomes.push('Cloudflare Turnstile')
  return nomes
}

/**
 * O detalhe do bloqueio `captcha`, como a Arquiteta lê. Ela deve sair daqui sabendo que repetir a chamada não adianta e a quem
 * pedir: já houve "tentar mais uma vez" por falta de uma frase que dissesse isso.
 */
export function detalheDeCaptchaNoLogin(qual: readonly string[], fotos: readonly string[] = []): string {
  const nome = qual.length ? qual.join(' e ') : 'verificação anti-robô'
  return (
    `o formulário de login tem um CAPTCHA (${nome}), uma verificação anti-robô que num navegador sem janela não completa: o envio do formulário nunca acontece e a sessão não abre. ` +
    `Não é erro de usuário, de senha nem de passo, e tentar de novo dá o mesmo resultado — não repita a chamada. ` +
    `Esta ferramenta não tenta contornar o desafio (não disfarça o navegador, não abre janela, não espera nem resolve). ` +
    `A saída é pedir à equipe do sistema um usuário ou IP de teste sem o desafio` +
    (fotos.length ? ` (fotos: ${fotos.join(', ')})` : '')
  )
}

/**
 * A conferência `entrouQuando` da ficha contra o que a tela mostra depois do login (pura, para o teste).
 *
 * 25/10, primeira prova de tela da REIN: a ficha conferia o texto "Sair", que não existe na tela do C7; o login tinha dado
 * certo e saiu como falha ("depois do login não apareceu o esperado"), e a Arquiteta só tinha o texto da tela para desconfiar.
 * Quando a URL declarada bate e o texto não (ou o contrário), quase sempre a sessão abriu e quem está errado é a FICHA — o
 * detalhe diz isso com todas as letras, para ela não concluir que o login falhou. `urlContem`/`texto` só contam como "batem"
 * quando a ficha os declarou; com um só critério declarado não há como separar as duas hipóteses, e o detalhe só entrega a
 * URL e o topo da tela para ela julgar.
 */
export type DiagnosticoDaEntrada = {
  entrou: boolean
  /** `null` = a ficha não declarou esse critério. */
  urlOk: boolean | null
  textoOk: boolean | null
  /** Um dos dois critérios bate e o outro não: a sessão provavelmente abriu e a ficha é que está errada. */
  fichaSuspeita: boolean
  detalhe: string
}

export function diagnosticarEntrada(
  q: { texto?: string; urlContem?: string },
  urlAtual: string,
  textoVisivel: string,
  segredos: readonly string[] = []
): DiagnosticoDaEntrada {
  const normaliza = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()
  const urlOk = q.urlContem ? urlAtual.includes(q.urlContem) : null
  const textoOk = q.texto ? normaliza(textoVisivel).includes(normaliza(q.texto)) : null
  const entrou = urlOk !== false && textoOk !== false
  const fichaSuspeita = urlOk !== null && textoOk !== null && urlOk !== textoOk
  const topo = mascararTexto(textoVisivel.replace(/\s+/g, ' ').trim(), segredos).slice(0, 240)
  // Sem a query: o código de handoff e afins viajam nela ("?codigo=") e não são chave sensível para a máscara.
  const url = (() => {
    try {
      const u = new URL(urlAtual)
      return mascararTexto(`${u.origin}${u.pathname}`, segredos)
    } catch {
      return mascararUrl(urlAtual, segredos).split('?')[0]
    }
  })()
  const pedido =
    (q.texto ? `texto ${JSON.stringify(q.texto)}` : '') + (q.texto && q.urlContem ? ' e ' : '') + (q.urlContem ? `URL contendo ${JSON.stringify(q.urlContem)}` : '')
  let detalhe: string
  if (entrou) detalhe = 'a conferência da ficha bateu'
  else if (fichaSuspeita && urlOk) {
    detalhe =
      `a URL bate (contém ${JSON.stringify(q.urlContem)}: ${url}); o texto ${JSON.stringify(q.texto)} não apareceu — a sessão provavelmente abriu e é a FICHA ` +
      `(entrouQuando do navegador.json) que está errada, não o login; texto visível no topo: ${JSON.stringify(topo)}`
  } else if (fichaSuspeita) {
    detalhe =
      `o texto ${JSON.stringify(q.texto)} apareceu, mas a URL não contém ${JSON.stringify(q.urlContem)} (URL atual: ${url}) — a sessão provavelmente abriu e é a FICHA ` +
      `(entrouQuando do navegador.json) que está errada, não o login; texto visível no topo: ${JSON.stringify(topo)}`
  } else {
    detalhe = `depois do login não apareceu o esperado (${pedido}). URL atual: ${url}. Na tela: ${JSON.stringify(topo)}`
  }
  return { entrou, urlOk, textoOk, fichaSuspeita, detalhe }
}

// ------------------------------------------------------------------------------------------------ resultado e resumo

export type ResultadoDePasso = {
  /** `login` (os passos da ficha) ou `prova` (os da Arquiteta). */
  fase: 'login' | 'prova'
  n: number
  acao: AcaoDeTela | 'entrar'
  /** O passo em palavras, SEM os valores secretos (a senha aparece como `{{senha}}`). */
  descricao: string
  estado: 'ok' | 'falhou' | 'nao-executado'
  detalhe?: string
  /** `ler`: o texto visível lido (mascarado e cortado). */
  lido?: string
  /** `ler` de um arquivo baixado: o texto vem em LINHAS (colunas do PDF, uma tag do XML por linha) e o resumo não as junta. */
  emLinhas?: boolean
  /** `ler` da tela inteira (D3): quantos caracteres vieram da camada sobreposta (diálogo, doca, painel), que o texto traz primeiro. */
  camada?: number
  ms: number
}

export type ResultadoDeTela = {
  ok: boolean
  /** Por que parou, quando não é falha de um passo: `captcha`, `teto`, `login`, `segredos`, `navegador`. */
  bloqueio?: string
  geradoEm: string
  /** A pasta `provas/tela-<hora>` onde ficaram as fotos, `rede.json`, `console.txt` e `resumo.md`. */
  pasta: string
  ms: number
  passos: ResultadoDePasso[]
  fotos: string[]
  /** Os arquivos que a tela baixou (PDF, XML, zip…), já gravados em `arquivos/` da pasta da prova: uma linha por arquivo. */
  arquivos?: string[]
  rede: ResumoDeRede
  console: { erros: number; avisos: number }
  /** Navegações de página que o navegador abortou por host fora da lista. */
  navegacoesBloqueadas: string[]
  /** A URL em que a página terminou (mascarada). */
  urlFinal?: string
  /** Quanto esta prova esperou pela vez do navegador da VPS (a fila entre atividades). Não está em `ms`: o relógio da prova só começa depois da vez. */
  esperaNaFilaMs?: number
}

/**
 * 16/11 (rodada 9, item 5): o login falhou e a rede da prova tem resposta 5xx do MESMO host da tela — a Api do ambiente está fora, não é o login. Na
 * rodada 9 a tela chamou `POST …/sessao/handoff` e levou 500; o resultado dizia só "bloqueio: login", e a PO gastou 32 s e uma volta procurando a senha.
 * Só a rede da própria prova diz isto (não invento URL de saúde: a ficha do navegador não declara nenhuma). `null` = nada a dizer.
 */
export function diagnosticoDaApiFora(rede: Pick<ResumoDeRede, 'falhas' | 'api'> | undefined, urlFinal?: string): string | null {
  if (!rede) return null
  const hostDe = (u?: string): string => {
    try {
      return new URL(u ?? '').host
    } catch {
      return ''
    }
  }
  const hostDaTela = hostDe(urlFinal)
  const cincoXX = [...rede.falhas, ...rede.api].filter((e) => (e.status ?? 0) >= 500 && (!hostDaTela || hostDe(e.url) === hostDaTela))
  if (!cincoXX.length) return null
  // As mesmas requisições aparecem nas duas listas (`falhas` e `api`): conta cada uma uma vez.
  const unicas = new Map<string, { metodo: string; status?: number; url: string }>()
  const contagem = new Map<string, number>()
  for (const [i, lista] of [rede.falhas, rede.api].entries()) {
    const contadas = new Map<string, number>()
    for (const e of lista.filter((x) => (x.status ?? 0) >= 500 && (!hostDaTela || hostDe(x.url) === hostDaTela))) {
      const k = `${e.metodo} ${e.status} ${e.url}`
      unicas.set(k, e)
      contadas.set(k, (contadas.get(k) ?? 0) + 1)
    }
    for (const [k, n] of contadas) contagem.set(k, Math.max(contagem.get(k) ?? 0, n))
    void i
  }
  const total = [...contagem.values()].reduce((s, n) => s + n, 0)
  const [primeira] = [...unicas.values()]
  let caminho = primeira!.url
  try {
    caminho = new URL(primeira!.url).pathname
  } catch {
    // fica a URL como veio
  }
  return `a Api do ambiente respondeu ${primeira!.status} em ${caminho}${total > 1 ? ` (${total} respostas 5xx do mesmo servidor da tela)` : ''}: o ambiente está fora, não é o login`
}

const rotuloFase = (p: ResultadoDePasso) => (p.fase === 'login' ? `login ${p.n}` : `passo ${p.n}`)

/** O texto que volta à Arquiteta (e vai para `resumo.md`): o que cada passo deu, a rede, o console, as fotos. Sem dado sensível. */
export function montarResumo(r: ResultadoDeTela): string {
  const linhas: string[] = []
  const falhou = r.passos.find((p) => p.estado === 'falhou')
  const feitos = r.passos.filter((p) => p.estado === 'ok').length
  const cabeca = r.ok
    ? `Prova de tela: OK — ${feitos} passo(s) rodaram, ${(r.ms / 1000).toFixed(1)} s.`
    : `Prova de tela: FALHOU${falhou ? ` no ${rotuloFase(falhou)} (${falhou.acao})` : ''}${r.bloqueio ? ` — bloqueio: ${r.bloqueio === 'login' ? (diagnosticoDaApiFora(r.rede, r.urlFinal) ?? r.bloqueio) : r.bloqueio}` : ''} — ${feitos} passo(s) ok antes, ${(r.ms / 1000).toFixed(1)} s.`
  linhas.push(cabeca, `Gravada em: ${r.pasta}`)
  const espera = textoDaEsperaNaFila(r.esperaNaFilaMs)
  if (espera) linhas.push(espera)
  linhas.push('')
  for (const p of r.passos) {
    const marca = p.estado === 'ok' ? 'ok' : p.estado === 'falhou' ? 'FALHOU' : 'não executado'
    linhas.push(`${rotuloFase(p)} · ${p.descricao} → ${marca}${p.detalhe ? ` — ${p.detalhe}` : ''}`)
    // Arquivo baixado: as linhas ficam (a coluna do PDF e a tag do XML são a informação), com o teto próprio do documento.
    if (p.lido && p.emLinhas) linhas.push('    texto do arquivo:', ...p.lido.slice(0, MAX_TEXTO_DE_DOCUMENTO + 600).split('\n').map((l) => `    | ${l}`))
    // O mapa é uma lista: juntar as linhas (como no `ler`) esconderia onde um alvo acaba e o outro começa.
    else if (p.lido && p.acao === 'mapa') linhas.push('    mapa da tela:', ...p.lido.split('\n').map((l) => `    | ${l}`))
    else if (p.lido) linhas.push(`    texto lido: ${p.lido.replace(/\s+/g, ' ').slice(0, MAX_TEXTO_LIDO)}`)
    // D3: o resumo diz quanto veio da camada sobreposta — é como a Arquiteta/QA sabe que a doca foi lida (ou que não havia nenhuma).
    if (p.camada !== undefined) linhas.push(`    camada sobreposta: ${p.camada} caracteres`)
  }
  linhas.push('')
  const rede = r.rede
  linhas.push(`Rede: ${rede.total} requisição(ões); ${rede.falhas.length + rede.cortadas.falhas} com status >= 400 ou falha.`)
  for (const f of rede.falhas.slice(0, 15)) linhas.push(`    ${f.status ?? f.erro ?? '?'} ${f.metodo} ${f.url}`)
  if (rede.falhas.length > 15) linhas.push(`    ... e mais ${rede.falhas.length - 15 + rede.cortadas.falhas} (veja rede.json)`)
  linhas.push(`Chamadas /api/: ${rede.api.length + rede.cortadas.api}`)
  for (const a of rede.api.slice(0, 20)) linhas.push(`    ${a.status ?? '?'} ${a.metodo} ${a.url}`)
  if (rede.api.length > 20) linhas.push(`    ... e mais ${rede.api.length - 20 + rede.cortadas.api} (veja rede.json)`)
  linhas.push(`Console: ${r.console.erros} erro(s), ${r.console.avisos} aviso(s) (console.txt).`)
  if (r.navegacoesBloqueadas.length) linhas.push(`Navegação bloqueada (host fora da lista): ${r.navegacoesBloqueadas.join(', ')}`)
  if (r.urlFinal) linhas.push(`Terminou em: ${r.urlFinal}`)
  linhas.push(r.fotos.length ? `Fotos: ${r.fotos.join(', ')}` : 'Fotos: nenhuma.')
  if (r.arquivos?.length) linhas.push(`Arquivos baixados: ${r.arquivos.join('; ')}`)
  return linhas.join('\n')
}

// ------------------------------------------------------------------------------------------------ o limite de provas por rodada

/**
 * Quinta atividade da REIN (30/10, `rein-2026-10-29-faca-a-busca-de-peca-…`): a QA fez 66 provas de tela, 18 falharam, e o plano dizia
 * "pare após 3 falhas no mesmo passo" — ela seguiu até 6 e 7 por rodada. Terceira atividade seguida com a mesma sangria (PENDENCIAS-V3
 * 1.21/AV e 1.35/BJ), e a lição é que o limite escrito no prompt não é limite. Aqui ele é da FERRAMENTA: o histórico da rodada de QA
 * fica em disco (`provas/limites-de-tela.json`, por número de rodada) para sobreviver a uma retomada da ponte no meio da perna, e
 * `avaliarLimiteDeProvas` recusa ANTES de abrir o navegador.
 */
export type HistoricoDeProvasDeTela = {
  /** Quantas chamadas abriram o navegador nesta rodada (recusadas não contam). */
  chamadas: number
  /** Por passo (`chaveDoPassoDeTela`): quantas vezes falhou, o passo em palavras e a pasta da última prova em que falhou. */
  falhas: Record<string, { n: number; passo: string; pasta?: string }>
  /** 14/11: quantas vezes a leitura da tela no código (`ler_tela_no_codigo`) reabriu a rodada depois do teto de falhas. */
  liberacoes?: number
  /** 16/11 (rodada 6): quantas leituras da tela no código a QA fez nesta rodada (a primeira prova de tela sem nenhuma é recusada uma vez). */
  leituras?: number
  /** 16/11: a recusa "leia os seletores primeiro" já foi dada nesta rodada (só vale uma vez). */
  semLeituraAvisada?: boolean
  /** 16/11: provas que falharam por SELETOR ou LEITURA (não achou o elemento, espera estourada, `ler`): têm teto próprio e não gastam o das provas. */
  falhasDeRoteiro?: number
}

/** 16/11 (rodada 6): as ações cuja falha é de roteiro (seletor errado, espera estourada, leitura), não de conferência do critério. */
const ACOES_DE_ROTEIRO: readonly string[] = ['clicar', 'digitar', 'escolher', 'esperar', 'ler']

/**
 * A prova falhou por erro de roteiro? Na rodada 6 da REIN 5 das 15 provas de tela se perderam em seletor e leitura (e o C2 ficou nao-provado porque o teto
 * fechou antes do Salvar). Só a prova que rodou o roteiro até o fim, passando ou falhando na conferência, gasta o teto de provas.
 */
export function falhouNoRoteiro(resultado: ResultadoDeTela | undefined): boolean {
  const f = resultado?.passos.find((r) => r.fase === 'prova' && r.estado === 'falhou')
  return !!f && ACOES_DE_ROTEIRO.includes(f.acao)
}

/**
 * 14/11 (ponto 1 da avaliação da semana): o teto de falhas da rodada era um muro — depois de 5, toda prova era recusada até o fim da rodada, e
 * a própria recusa mandava "ler a tela no código e então provar". Agora ele é uma pausa: cada leitura no código feita com a rodada parada
 * reabre `FALHAS_LIBERADAS_POR_LEITURA` tentativas, até `TETO_DE_LIBERACOES_POR_LEITURA` vezes. O teto de provas da rodada segue duro.
 */
export const FALHAS_LIBERADAS_POR_LEITURA = 3
export const TETO_DE_LIBERACOES_POR_LEITURA = 2

/** O teto de falhas da rodada com as liberações que ela já ganhou. */
export function tetoDeFalhasComLiberacoes(historico: Pick<HistoricoDeProvasDeTela, 'liberacoes'>, falhasNaRodada: number): number {
  return falhasNaRodada + FALHAS_LIBERADAS_POR_LEITURA * Math.min(historico.liberacoes ?? 0, TETO_DE_LIBERACOES_POR_LEITURA)
}

/** A rodada está parada no teto de falhas e ainda pode ser liberada? Devolve o histórico com a liberação somada, ou null. */
export function liberarRodadaPelaLeitura(historico: HistoricoDeProvasDeTela, falhasNaRodada: number): HistoricoDeProvasDeTela | null {
  const total = Object.values(historico.falhas).reduce((s, f) => s + (f?.n ?? 0), 0)
  if (total < tetoDeFalhasComLiberacoes(historico, falhasNaRodada)) return null
  if ((historico.liberacoes ?? 0) >= TETO_DE_LIBERACOES_POR_LEITURA) return null
  return { ...historico, liberacoes: (historico.liberacoes ?? 0) + 1 }
}

export const ARQUIVO_LIMITES_DE_TELA = join('provas', 'limites-de-tela.json')

export function historicoVazioDeTela(): HistoricoDeProvasDeTela {
  return { chamadas: 0, falhas: {} }
}

/**
 * "O mesmo passo": mesma ação e mesmo alvo, ignorando caixa e espaço repetido. Sem `alvo`, o que identifica o passo é o endereço
 * (`abrir`) ou a tecla (`teclar`); `conferir` leva também o texto, porque o mesmo recorte pode conferir coisas diferentes.
 */
export function chaveDoPassoDeTela(p: PassoDeTela): string {
  const norm = (s: string | undefined): string => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  const onde = p.alvo ?? p.url ?? p.tecla ?? (p.acao === 'conferir' ? undefined : p.texto)
  // `pagina`/`arquivo` (do arquivo baixado) só entram quando existem: a chave dos passos de tela comuns continua a de sempre.
  const doArquivo = p.pagina !== undefined || p.arquivo !== undefined ? [`p${p.pagina ?? ''}`, norm(p.arquivo)] : []
  return [p.acao, norm(onde), ...(p.acao === 'conferir' ? [norm(p.texto)] : []), ...doArquivo].join('|')
}

/**
 * A decisão pura: com o histórico da rodada, os passos que a chamada quer rodar e os tetos, diz se a chamada passa. Recusa quando a
 * rodada já abriu `provas` navegadores, ou quando algum passo da chamada já falhou `falhasNoMesmoPasso` vezes (3ª falha já aconteceu:
 * a 4ª tentativa não abre navegador). A mensagem é a que a QA lê: diz o passo, o que fazer no lugar e onde estão os alvos visíveis.
 */
export function avaliarLimiteDeProvas(
  historico: HistoricoDeProvasDeTela,
  passos: readonly PassoDeTela[],
  tetos: { provas: number; falhasNoMesmoPasso: number; falhasNaRodada?: number; falhasDeRoteiro?: number; exigirLeitura?: boolean }
): { ok: true } | { ok: false; motivo: string; semLeitura?: true } {
  // 16/11 (rodada 6): a primeira prova de tela da rodada sem nenhuma leitura da tela no código é recusada UMA vez (a QA acertou de primeira depois de ler).
  if (tetos.exigirLeitura && !historico.leituras && !historico.semLeituraAvisada && historico.chamadas === 0) {
    return { ok: false, semLeitura: true, motivo: 'leia os seletores primeiro: chame ler_tela_no_codigo com o componente da tela (o data-testid, o rótulo e a rota exatos) e escreva o roteiro com o que ele mostrou. Esta recusa vale só uma vez e nada foi aberto; a próxima chamada passa.' }
  }
  if (tetos.falhasDeRoteiro !== undefined && (historico.falhasDeRoteiro ?? 0) >= tetos.falhasDeRoteiro) {
    return { ok: false, motivo: `${historico.falhasDeRoteiro} provas desta rodada falharam por seletor ou leitura (teto de ${tetos.falhasDeRoteiro}, à parte das provas): leia a tela no código e acerte o roteiro, ou registre o critério como nao-testavel-aqui com o motivo.` }
  }
  if (historico.chamadas >= tetos.provas) {
    return { ok: false, motivo: `${tetos.provas} provas nesta rodada: feche o veredito com o que tem (entregar_veredito_qa) — o critério que não deu para provar é nao-testavel-aqui, com o motivo.` }
  }
  // BT (AVALIACAO-FECHAMENTO-REIN, 30/10): as falhas da sexta atividade foram cada uma num passo diferente (abrir, digitar, esperar),
  // e o teto "do mesmo passo" nunca disparou. A soma da rodada também tem teto: depois dele a QA para e lê a tela antes de tentar.
  const totalDeFalhas = Object.values(historico.falhas).reduce((s, f) => s + (f?.n ?? 0), 0)
  if (tetos.falhasNaRodada !== undefined && totalDeFalhas >= tetoDeFalhasComLiberacoes(historico, tetos.falhasNaRodada)) {
    const podeLiberar = (historico.liberacoes ?? 0) < TETO_DE_LIBERACOES_POR_LEITURA
    return {
      ok: false,
      motivo: podeLiberar
        ? `${totalDeFalhas} provas falharam nesta rodada, em passos diferentes. Pare de tentar às cegas: leia a tela no código (ler_tela_no_codigo: rota, data-testid, modo de edição) e o host em que o login entrou — a leitura reabre ${FALHAS_LIBERADAS_POR_LEITURA} tentativas nesta rodada. Ou registre o critério como nao-testavel-aqui com o motivo.`
        : `${totalDeFalhas} provas falharam nesta rodada, mesmo depois de ${TETO_DE_LIBERACOES_POR_LEITURA} leituras no código: feche o veredito com o que tem — o critério que não deu para provar é nao-testavel-aqui, com o motivo e o que a tela mostrou.`
    }
  }
  for (const p of passos) {
    const f = historico.falhas[chaveDoPassoDeTela(p)]
    if (f && f.n >= tetos.falhasNoMesmoPasso) {
      return {
        ok: false,
        motivo:
          `este passo já falhou ${f.n} vezes nesta rodada (passo: ${f.passo}). Mude o caminho (outro seletor, outra rota, um \`escolher\` para select), ou registre o critério como nao-testavel-aqui com o motivo; ` +
          `os alvos visíveis estão na última prova gravada em ${f.pasta ?? 'provas/'}`
      }
    }
  }
  return { ok: true }
}

/** A falha do `escolher` cujo erro lista as opções do select ("não há opção X ... as opções são: ...") ensina a acertar: não conta no teto. */
export function falhaQueEnsina(r: Pick<ResultadoDePasso, 'acao' | 'detalhe'>): boolean {
  return r.acao === 'escolher' && /^não há opção /.test(r.detalhe ?? '') && (r.detalhe ?? '').includes('as opções são:')
}

/**
 * Soma uma chamada que abriu o navegador ao histórico: +1 em `chamadas` e, se um passo da prova falhou, +1 nas falhas dele. `passos` são
 * os validados que a chamada rodou (com o `abrir` da `url_inicial`); o `n` do resultado conta a partir de 1 nessa mesma lista. Falha do
 * login da ficha ou bloqueio (captcha, teto) não é "passo da QA": não entra nas falhas, só na contagem de chamadas.
 */
export function somarProvaAoHistorico(historico: HistoricoDeProvasDeTela, passos: readonly PassoDeTela[], resultado: ResultadoDeTela | undefined, pasta: string | undefined): HistoricoDeProvasDeTela {
  const deRoteiro = falhouNoRoteiro(resultado)
  const novo: HistoricoDeProvasDeTela = {
    chamadas: historico.chamadas + (deRoteiro ? 0 : 1),
    falhas: { ...historico.falhas },
    ...(historico.liberacoes ? { liberacoes: historico.liberacoes } : {}),
    ...(historico.leituras ? { leituras: historico.leituras } : {}),
    ...(historico.semLeituraAvisada ? { semLeituraAvisada: true } : {}),
    ...(deRoteiro || historico.falhasDeRoteiro ? { falhasDeRoteiro: (historico.falhasDeRoteiro ?? 0) + (deRoteiro ? 1 : 0) } : {})
  }
  const falhou = resultado?.passos.find((r) => r.fase === 'prova' && r.estado === 'falhou')
  const passo = falhou ? passos[falhou.n - 1] : undefined
  // 13/12: o `escolher` estrito que errou o rótulo já devolve a LISTA das opções: a próxima tentativa acerta, então não gasta o teto.
  if (falhou && passo && !falhaQueEnsina(falhou)) {
    const chave = chaveDoPassoDeTela(passo)
    novo.falhas[chave] = { n: (historico.falhas[chave]?.n ?? 0) + 1, passo: falhou.descricao, ...(pasta ? { pasta } : {}) }
  }
  return novo
}

/** Lê o histórico de UMA rodada de QA; arquivo ausente ou torto vale como rodada sem histórico (nunca derruba a prova). */
export function lerHistoricoDeProvas(pastaDaAtividade: string, rodada: number): HistoricoDeProvasDeTela {
  try {
    const todos = JSON.parse(readFileSync(join(pastaDaAtividade, ARQUIVO_LIMITES_DE_TELA), 'utf8')) as Record<string, Partial<HistoricoDeProvasDeTela>>
    const h = todos[String(rodada)]
    if (!h || typeof h.chamadas !== 'number' || typeof h.falhas !== 'object' || h.falhas === null) return historicoVazioDeTela()
    return {
      chamadas: h.chamadas,
      falhas: h.falhas as HistoricoDeProvasDeTela['falhas'],
      ...(typeof h.liberacoes === 'number' && h.liberacoes > 0 ? { liberacoes: h.liberacoes } : {}),
      ...(typeof h.leituras === 'number' && h.leituras > 0 ? { leituras: h.leituras } : {}),
      ...(h.semLeituraAvisada === true ? { semLeituraAvisada: true } : {}),
      ...(typeof h.falhasDeRoteiro === 'number' && h.falhasDeRoteiro > 0 ? { falhasDeRoteiro: h.falhasDeRoteiro } : {})
    }
  } catch {
    return historicoVazioDeTela()
  }
}

export function gravarHistoricoDeProvas(pastaDaAtividade: string, rodada: number, historico: HistoricoDeProvasDeTela): void {
  const arquivo = join(pastaDaAtividade, ARQUIVO_LIMITES_DE_TELA)
  let todos: Record<string, HistoricoDeProvasDeTela> = {}
  try {
    todos = JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, HistoricoDeProvasDeTela>
  } catch {
    todos = {}
  }
  todos[String(rodada)] = historico
  try {
    mkdirSync(join(pastaDaAtividade, 'provas'), { recursive: true })
    writeFileSync(arquivo, JSON.stringify(todos, null, 2) + '\n', 'utf8')
  } catch {
    // sem o arquivo o limite não vale, mas a prova que já rodou não pode falhar por isto
  }
}

// ------------------------------------------------------------------------------------------------ a ficha do login

/**
 * Um login declarado em `<.IA>/environment/navegador.json` (fora do git, como o `ambientes.json`). A ficha NÃO tem segredo:
 * ela diz onde clicar e quais CHAVES do `~/acessos/<apelido>/segredos.env` guardam usuário, senha e (opcional) a URL. Os
 * passos usam `{{usuario}}`, `{{senha}}` e `{{url}}`.
 */
export type LoginDeclarado = {
  descricao?: string
  /** A tela de login. Ausente: o valor da chave `url` do `segredos.env`. O host dela tem de estar nos `hosts` da ficha. */
  url?: string
  segredos?: { url?: string; usuario?: string; senha?: string }
  /** O que fazer depois de abrir a tela de login: digitar, clicar em entrar e seguir o handoff até onde a prova começa. */
  passos: PassoDeTela[]
  /** Como saber que entrou: o texto que deve estar visível e/ou um pedaço da URL. Obrigatório — sem isso "entrou" seria palpite. */
  entrouQuando: { texto?: string; urlContem?: string }
  /** Hosts que só este login visita (ex.: o do C7, depois do handoff). */
  hosts?: string[]
  /**
   * D1 (rodada 0 da REIN): o login `preview` da atividade não tem usuário nem senha — é a entrada de demonstração que `subir_preview`
   * devolve. Com isto o filho não exige chave nenhuma do `segredos.env`. Só o login sintético de `loginDoPreview` leva a marca; a ficha
   * do projeto (`validarConfigNavegador`) nunca a grava.
   */
  semSegredos?: boolean
  /**
   * 24/12/2026: as confirmações de senha que o DONO declarou para este login (nome → passos). Sem a declaração a QA não tem como digitar a senha
   * de novo e a prova daquele ponto vai para o dono. Só a ficha as grava (o `preview` sintético e o `semSegredos` não têm).
   */
  confirmacoes?: Record<string, ConfirmacaoDeclarada>
}

/** Uma confirmação do login: passos curtos (`digitar`, `clicar`, `teclar`, `esperar`) com `{{usuario}}`/`{{senha}}`, e as chaves PRÓPRIAS do `segredos.env`, se não forem as do login. */
export type ConfirmacaoDeclarada = {
  descricao?: string
  passos: PassoDeTela[]
  segredos?: { usuario?: string; senha?: string }
}

// ------------------------------------------------------------------------------------------------ o preview da atividade (D1)

/** O nome do login da entrada de demonstração do preview — o que `testar_na_tela`/`ver_tela` usam por padrão numa URL do preview. */
export const LOGIN_DO_PREVIEW = 'preview'
/** O arquivo que `subir_preview` grava na pasta da atividade (a ponte lê o mesmo nome). */
export const ARQUIVO_PREVIEW_ATIVO = 'preview-ativo.json'
/** O texto que a tela de demonstração mostra depois de entrar: o roteiro do login `preview` é "abrir <entrada>; esperar 'Início'". */
export const TEXTO_DE_ENTRADA_DO_PREVIEW = 'Início'

export type PreviewAtivo = {
  /** A raiz do preview (origem + base), sem a entrada. */
  url: string
  /** A URL de demonstração COMPLETA (`…/preview/<slug>/entrar?cliente=demo&codigo=demo:marcela`). */
  entrada: string
  login: typeof LOGIN_DO_PREVIEW
  subidoEm: string
  repositorio?: string
}

export function lerPreviewAtivo(pastaDaAtividade: string): PreviewAtivo | null {
  try {
    const bruto = JSON.parse(readFileSync(join(pastaDaAtividade, ARQUIVO_PREVIEW_ATIVO), 'utf8')) as Partial<PreviewAtivo>
    if (typeof bruto.url !== 'string' || typeof bruto.entrada !== 'string' || !hostDe(bruto.url)) return null
    return { url: bruto.url, entrada: bruto.entrada, login: LOGIN_DO_PREVIEW, subidoEm: String(bruto.subidoEm ?? ''), ...(typeof bruto.repositorio === 'string' ? { repositorio: bruto.repositorio } : {}) }
  } catch {
    return null
  }
}

/** A entrada de `hostPermitido` do preview: host, porta E prefixo (`127.0.0.1:47840/preview/<slug>/`) — nunca a porta inteira da plataforma. */
export function hostDoPreviewAtivo(p: Pick<PreviewAtivo, 'url'>): string | null {
  try {
    const u = new URL(p.url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const porta = u.port || (u.protocol === 'https:' ? '443' : '80')
    const prefixo = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`
    return `${u.hostname.toLowerCase()}:${porta}${prefixo}`
  } catch {
    return null
  }
}

/** A URL é do preview da atividade (mesmo host, porta e prefixo de `preview-ativo.json`)? */
export function ehUrlDoPreview(url: string, p: Pick<PreviewAtivo, 'url'> | null): boolean {
  const h = p ? hostDoPreviewAtivo(p) : null
  return !!h && hostPermitido(url, [h]).ok
}

/**
 * 15/11 (ambiente por atividade, etapa 1): o ambiente reinicia sozinho a cada fase, e a prova de tela que cai no meio disso era
 * recusada como "preview velho". Se alguma das URLs é do ambiente e ele está subindo ou reiniciando, espera até ficar de pé (teto de
 * 150 s). Devolve `null` quando não havia o que esperar; senão, o que a espera achou. Só espera por URL do ambiente: prova em
 * teste05/homologação não pára por causa do preview.
 */
export async function aguardarAmbienteDaUrl(
  pastaDaAtividade: string,
  urls: readonly (string | undefined)[],
  opcoes: { tetoMs?: number; dormir?: (ms: number) => Promise<void> } = {}
): Promise<{ esgotou: boolean; estado: string | null; motivo?: string } | null> {
  const emMontagem = ambienteEmMontagem(pastaDaAtividade)
  if (!emMontagem) {
    // Sem montagem, mas caído: avisa só se a URL é dele (a prova ia falhar com "host não permitido", sem dizer por quê).
    const r = lerRegistroDoAmbiente(pastaDaAtividade)
    if (r?.estado === 'caiu' && urls.some((u) => !!u && ehUrlDoPreview(u, { url: r.url }))) return { esgotou: false, estado: 'caiu', ...(r.motivo ? { motivo: r.motivo } : {}) }
    return null
  }
  if (!urls.some((u) => !!u && ehUrlDoPreview(u, { url: emMontagem.url }))) return null
  const e = await esperarAmbiente(pastaDaAtividade, opcoes)
  return { esgotou: e.esgotou, estado: e.estado }
}

/**
 * D1: o login `preview` da atividade, sintético — "abrir <entrada>; esperar 'Início'", sem usuário nem senha. Na rodada 0 o
 * `comoProvar` mandou "entrar com o login da ficha (Suporte)", que é o login do Ctrl-e no teste05, e o preview local só abre pela
 * entrada de demonstração: a QA foi parar na tela "Entrar" duas vezes. Com este login a prova começa já dentro do preview.
 */
export function loginDoPreview(p: PreviewAtivo): LoginDeclarado {
  const host = hostDoPreviewAtivo(p)
  return {
    descricao: 'a entrada de demonstração do preview desta atividade (sem usuário nem senha)',
    url: p.entrada,
    passos: [{ acao: 'esperar', alvo: TEXTO_DE_ENTRADA_DO_PREVIEW, ms: 10_000 }],
    entrouQuando: { texto: TEXTO_DE_ENTRADA_DO_PREVIEW },
    ...(host ? { hosts: [host] } : {}),
    semSegredos: true
  }
}

/**
 * A ficha da CHAMADA: a do projeto mais o login `preview` quando a atividade tem preview de pé. É o que `testar_na_tela` e `ver_tela`
 * passam a `executarNaTela`; a ficha do projeto em disco não muda.
 */
export function fichaComPreview(config: ConfigNavegador | null, p: PreviewAtivo | null): ConfigNavegador | null {
  if (!p) return config
  return { ...(config ?? { logins: {} }), logins: { ...(config?.logins ?? {}), [LOGIN_DO_PREVIEW]: loginDoPreview(p) } }
}

/**
 * D1: qual login usar numa chamada, dado o pedido (`entrar_como`) e a URL. Numa URL do preview o padrão é `preview`, e um login da
 * ficha hospedada é RECUSADO ("no preview, entre pelo login preview") — foi o que levou a QA à tela "Entrar" do Ctrl-e na rodada 0.
 * Fora do preview, nada muda (`entrar_como` como veio). `url` é a primeira URL que a chamada abre (ou a do login pedido).
 */
export function decidirLoginDaChamada(args: { entrarComo?: string; url?: string; preview: PreviewAtivo | null; config: ConfigNavegador | null }): { ok: true; entrarComo?: string } | { ok: false; motivo: string } {
  const pedido = args.entrarComo?.trim() || undefined
  if (!args.preview) return { ok: true, ...(pedido ? { entrarComo: pedido } : {}) }
  const urlDoLoginPedido = pedido && pedido !== LOGIN_DO_PREVIEW ? args.config?.logins[pedido]?.url : undefined
  const noPreview = (args.url && ehUrlDoPreview(args.url, args.preview)) || (!args.url && !pedido)
  if (pedido && pedido !== LOGIN_DO_PREVIEW && args.config?.logins[pedido] && (noPreview || (urlDoLoginPedido && ehUrlDoPreview(urlDoLoginPedido, args.preview)))) {
    return { ok: false, motivo: `no preview, entre pelo login ${LOGIN_DO_PREVIEW}: o login "${pedido}" é da ficha hospedada (o sistema de teste), e o preview local só abre pela entrada de demonstração (${args.preview.entrada}). Use entrar_como: "${LOGIN_DO_PREVIEW}" (ou omita: numa URL do preview ele é o padrão).` }
  }
  if (pedido) return { ok: true, entrarComo: pedido }
  if (noPreview) return { ok: true, entrarComo: LOGIN_DO_PREVIEW }
  return { ok: true }
}

/**
 * Um roteiro de tela do projeto (item D do brief de 30/10, PENDENCIAS-V3 1.21): os passos de `testar_na_tela` que o Jean (ou a plataforma)
 * já sabe que funcionam na tela — "criar OS pela tela", "abrir a OS N". Existe porque a QA da REIN procurou a tela em três atividades
 * seguidas (menu "Nova OS" que não existe, campo de peça sem clicar em "Editar", botão fora do bloco): tudo estava no `.vue`, que ela não
 * lê. Com o roteiro ela começa pelo que anda, e quando ele falha diz na nota o passo que mudou, em vez de reinventar o caminho.
 */
export type RoteiroDeTela = {
  nome: string
  /** O que o roteiro faz, em uma frase ("criar OS pela tela"). */
  para: string
  passos: PassoDeTela[]
  nota?: string
}

export type ConfigNavegador = {
  hosts?: string[]
  logins: Record<string, LoginDeclarado>
  /** Roteiros de tela do projeto (opcional); a ficha da QA os lista. Validados com `validarPassos`, como os passos da QA. */
  roteiros?: RoteiroDeTela[]
  /**
   * G.29 melhorias por agente, bloco 5 (item 18, gravados pela tela de Configuração da web — `mikoshi-web/servidor/qa.ts`, que é a dona do esquema):
   * o ambiente de TESTE onde a QA pode agir (um nome do `ambientes.json`), se ela pode criar dado nele sem pedir o cartão ao Jean, os comandos
   * que criam e limpam a massa de teste, e o que a QA precisa saber do projeto. Lidos com tolerância: campo ausente ou com o tipo errado é
   * ignorado (a ficha antiga continua valendo), e nunca derruba a leitura de `hosts` e `logins`.
   */
  ambienteDeTeste?: string
  podeCriarDados?: boolean
  dadosDeTeste?: { criar: string[]; limpar: string[] }
  observacoes?: string
}

export const ARQUIVO_NAVEGADOR = 'navegador.json'
/** Quantos roteiros a ficha aceita: a ficha da QA os lista inteiros no estado da atividade. */
export const MAX_ROTEIROS_DA_FICHA = 30

export function caminhoDaConfigNavegador(pastaProjeto: string): string {
  return join(pastaIA(pastaProjeto), 'environment', ARQUIVO_NAVEGADOR)
}

/** Lê e valida a ficha. `null` = o projeto não declarou nada (a ferramenta ainda funciona com os hosts do preview). Ficha torta falha com o motivo. */
export function lerConfigNavegador(pastaProjeto: string): ConfigNavegador | null {
  const caminho = caminhoDaConfigNavegador(pastaProjeto)
  if (!existsSync(caminho)) return null
  let bruto: unknown
  try {
    bruto = JSON.parse(readFileSync(caminho, 'utf8'))
  } catch (e) {
    throw new Error(`${caminho} não é um JSON válido: ${(e as Error).message}`)
  }
  return validarConfigNavegador(bruto, caminho)
}

export function validarConfigNavegador(bruto: unknown, origem = 'navegador.json'): ConfigNavegador {
  const erro = (m: string) => new Error(`${origem}: ${m}`)
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) throw erro('precisa ser um objeto { hosts?, logins }')
  const o = bruto as Record<string, unknown>
  const listaDeHosts = (v: unknown, onde: string): string[] | undefined => {
    if (v === undefined) return undefined
    if (!Array.isArray(v) || v.some((h) => typeof h !== 'string' || !/^(\*\.)?[A-Za-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/.test(h))) throw erro(`${onde} precisa ser uma lista de hosts (ex.: "cdn.exemplo.com", "*.exemplo.com" ou "127.0.0.1:8080/pasta/"), sem http://`)
    return v as string[]
  }
  const hosts = listaDeHosts(o.hosts, '"hosts"')
  const logins: Record<string, LoginDeclarado> = {}
  const brutoLogins = o.logins ?? {}
  if (typeof brutoLogins !== 'object' || brutoLogins === null || Array.isArray(brutoLogins)) throw erro('"logins" precisa ser um objeto nome → login')
  for (const [nome, valor] of Object.entries(brutoLogins as Record<string, unknown>)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(nome)) throw erro(`o nome do login "${nome}" só aceita letras, números, "-" e "_"`)
    if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw erro(`o login "${nome}" precisa ser um objeto`)
    const l = valor as Record<string, unknown>
    const v = validarPassos(l.passos, { max: MAX_PASSOS_DE_LOGIN, permitirPlaceholders: true })
    if (!v.ok) throw erro(`login "${nome}": ${v.motivo}`)
    if (v.passos.some((p) => p.acao === 'confirmar')) throw erro(`login "${nome}": \`confirmar\` não vale nos passos do login — a confirmação é um passo da prova, declarada em "confirmacoes"`)
    const confirmacoes = validarConfirmacoesDoLogin(nome, l.confirmacoes, erro)
    const q = l.entrouQuando as Record<string, unknown> | undefined
    if (!q || typeof q !== 'object' || (typeof q.texto !== 'string' && typeof q.urlContem !== 'string')) {
      throw erro(`login "${nome}": falta "entrouQuando" ({ "texto": "..." } e/ou { "urlContem": "..." }) — é como a ferramenta sabe que o login deu certo`)
    }
    if (l.url !== undefined && (typeof l.url !== 'string' || hostDe(l.url) === null)) throw erro(`login "${nome}": "url" precisa ser um endereço http(s) completo`)
    let segredos: LoginDeclarado['segredos']
    if (l.segredos !== undefined) {
      const s = l.segredos as Record<string, unknown>
      for (const campo of ['url', 'usuario', 'senha']) {
        if (s[campo] !== undefined && (typeof s[campo] !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(s[campo] as string))) throw erro(`login "${nome}": segredos.${campo} precisa ser o NOME de uma chave do segredos.env (ex.: NAVEGADOR_CTRLE_${campo.toUpperCase()}), nunca o valor`)
      }
      segredos = s as LoginDeclarado['segredos']
    }
    if (l.url === undefined && !(segredos?.url ?? chavesDeSegredo(nome).url)) throw erro(`login "${nome}": sem "url"`)
    logins[nome] = {
      ...(typeof l.descricao === 'string' ? { descricao: l.descricao } : {}),
      ...(typeof l.url === 'string' ? { url: l.url } : {}),
      ...(segredos ? { segredos } : {}),
      ...(confirmacoes ? { confirmacoes } : {}),
      passos: v.passos,
      entrouQuando: { ...(typeof q.texto === 'string' ? { texto: q.texto } : {}), ...(typeof q.urlContem === 'string' ? { urlContem: q.urlContem } : {}) },
      ...(listaDeHosts(l.hosts, `login "${nome}".hosts`) ? { hosts: listaDeHosts(l.hosts, `login "${nome}".hosts`) } : {})
    }
  }
  const roteiros: RoteiroDeTela[] = []
  if (o.roteiros !== undefined) {
    if (!Array.isArray(o.roteiros)) throw erro('"roteiros" precisa ser uma lista de { nome, para, passos, nota? }')
    if (o.roteiros.length > MAX_ROTEIROS_DA_FICHA) throw erro(`"roteiros" tem ${o.roteiros.length} itens; o máximo é ${MAX_ROTEIROS_DA_FICHA}`)
    for (const [i, bruto] of o.roteiros.entries()) {
      if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) throw erro(`roteiro ${i + 1}: precisa ser um objeto { nome, para, passos }`)
      const r = bruto as Record<string, unknown>
      const nome = typeof r.nome === 'string' ? r.nome.trim() : ''
      if (!nome || nome.length > 80) throw erro(`roteiro ${i + 1}: falta "nome" (até 80 caracteres)`)
      if (roteiros.some((x) => x.nome.toLowerCase() === nome.toLowerCase())) throw erro(`roteiro "${nome}": o nome está repetido`)
      const para = typeof r.para === 'string' ? r.para.trim() : ''
      if (!para || para.length > 300) throw erro(`roteiro "${nome}": falta "para" (o que o roteiro faz, em uma frase de até 300 caracteres)`)
      const v = validarPassos(r.passos)
      if (!v.ok) throw erro(`roteiro "${nome}": ${v.motivo}`)
      const nota = typeof r.nota === 'string' && r.nota.trim() ? r.nota.trim().slice(0, 600) : undefined
      roteiros.push({ nome, para, passos: v.passos, ...(nota ? { nota } : {}) })
    }
  }
  const textoOuNada = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const comandos =(v: unknown): string[] => (Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && c.trim() !== '').map((c) => c.trim()) : [])
  const brutoDados = o.dadosDeTeste && typeof o.dadosDeTeste === 'object' && !Array.isArray(o.dadosDeTeste) ? (o.dadosDeTeste as Record<string, unknown>) : null
  const ambienteDeTeste = textoOuNada(o.ambienteDeTeste)
  const observacoes = textoOuNada(o.observacoes)
  return {
    ...(hosts ? { hosts } : {}),
    logins,
    ...(roteiros.length ? { roteiros } : {}),
    ...(ambienteDeTeste ? { ambienteDeTeste } : {}),
    ...(typeof o.podeCriarDados === 'boolean' ? { podeCriarDados: o.podeCriarDados } : {}),
    ...(brutoDados ? { dadosDeTeste: { criar: comandos(brutoDados.criar), limpar: comandos(brutoDados.limpar) } } : {}),
    ...(observacoes ? { observacoes } : {})
  }
}

/**
 * As confirmações de senha de UM login, lidas da ficha. Cada falha diz o login, a confirmação e o que corrigir. É mais restrita que o login de
 * propósito: quatro ações, até 8 passos, e `{{usuario}}`/`{{senha}}` só no `texto` de um `digitar` (nem `{{url}}`, nem placeholder em alvo,
 * opção ou tecla — a senha só pode ser DIGITADA, e o filho ainda exige campo de senha para ela).
 */
function validarConfirmacoesDoLogin(nomeDoLogin: string, bruto: unknown, erro: (m: string) => Error): Record<string, ConfirmacaoDeclarada> | undefined {
  if (bruto === undefined) return undefined
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) throw erro(`login "${nomeDoLogin}": "confirmacoes" precisa ser um objeto nome → { passos, descricao?, segredos? }`)
  const entradas = Object.entries(bruto as Record<string, unknown>)
  if (entradas.length > MAX_CONFIRMACOES_POR_LOGIN) throw erro(`login "${nomeDoLogin}": "confirmacoes" tem ${entradas.length}; o máximo é ${MAX_CONFIRMACOES_POR_LOGIN} por login`)
  const saida: Record<string, ConfirmacaoDeclarada> = {}
  for (const [nome, valor] of entradas) {
    const em = (m: string): Error => erro(`login "${nomeDoLogin}", confirmação "${nome}": ${m}`)
    if (!RE_NOME_DE_LOGIN.test(nome)) throw em('o nome só aceita letras, números, "-" e "_" (até 41 caracteres)')
    if (Object.keys(saida).some((x) => x.toLowerCase() === nome.toLowerCase())) throw em('o nome está repetido (maiúscula e minúscula contam como o mesmo)')
    if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw em('precisa ser um objeto { passos, descricao?, segredos? }')
    const c = valor as Record<string, unknown>
    if (c.descricao !== undefined && (typeof c.descricao !== 'string' || !c.descricao.trim() || c.descricao.length > 200)) throw em('"descricao" precisa ser um texto de até 200 caracteres')
    if (!Array.isArray(c.passos)) throw em('"passos" precisa ser uma lista de 1 a ' + MAX_PASSOS_DE_CONFIRMACAO + ' passos')
    for (const [i, p] of c.passos.entries()) {
      const acao = p && typeof p === 'object' ? (p as Record<string, unknown>).acao : undefined
      if (typeof acao === 'string' && (ACOES_DE_TELA as readonly string[]).includes(acao) && !(ACOES_DA_CONFIRMACAO as readonly string[]).includes(acao)) {
        throw em(`passo ${i + 1} (${acao}): a confirmação só aceita as ações ${ACOES_DA_CONFIRMACAO.join(', ')}`)
      }
    }
    const v = validarPassos(c.passos, { max: MAX_PASSOS_DE_CONFIRMACAO, permitirPlaceholders: true, unidade: 'confirmação' })
    if (!v.ok) throw em(v.motivo)
    for (const [i, p] of v.passos.entries()) {
      for (const [campo, valorDoCampo] of Object.entries(p)) {
        if (typeof valorDoCampo !== 'string' || !valorDoCampo.includes('{{')) continue
        const soUsuarioESenha = !valorDoCampo.replace(RE_PLACEHOLDER_DE_CONFIRMACAO, '').includes('{{')
        if (p.acao !== 'digitar' || campo !== 'texto' || !soUsuarioESenha) {
          throw em(`passo ${i + 1} (${p.acao}): só o "texto" de um passo digitar pode levar {{usuario}} ou {{senha}} (o campo "${campo}" não pode, e {{url}} não vale em confirmação)`)
        }
      }
    }
    // A senha digitada tem de ser ENVIADA pela própria confirmação: parada no campo, ela esperaria o próximo passo do agente (o filho
    // apaga o que sobrar no campo ao terminar, mas declaração que nem tenta enviar é erro de quem declarou, e é melhor dizer aqui).
    const ultimaSenha = v.passos.map((p) => p.acao === 'digitar' && /\{\{\s*senha\s*\}\}/.test(p.texto ?? '')).lastIndexOf(true)
    if (ultimaSenha >= 0 && !v.passos.slice(ultimaSenha + 1).some((p) => p.acao === 'clicar' || p.acao === 'teclar')) {
      throw em('depois do passo que digita {{senha}} tem de vir um clicar ou teclar que envie a confirmação (a senha não pode ficar parada no campo)')
    }
    let segredos: ConfirmacaoDeclarada['segredos']
    if (c.segredos !== undefined) {
      if (typeof c.segredos !== 'object' || c.segredos === null || Array.isArray(c.segredos)) throw em('"segredos" precisa ser um objeto { usuario?, senha? } com NOMES de chave do segredos.env')
      const s = c.segredos as Record<string, unknown>
      for (const campo of Object.keys(s)) if (campo !== 'usuario' && campo !== 'senha') throw em(`segredos.${campo} não existe aqui — a confirmação só tem usuario e senha`)
      for (const campo of ['usuario', 'senha'] as const) {
        if (s[campo] !== undefined && (typeof s[campo] !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(s[campo] as string))) throw em(`segredos.${campo} precisa ser o NOME de uma chave do segredos.env (ex.: NAVEGADOR_${nomeDoLogin.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_MANUAL_${campo.toUpperCase()}), nunca o valor`)
      }
      segredos = { ...(s.usuario !== undefined ? { usuario: s.usuario as string } : {}), ...(s.senha !== undefined ? { senha: s.senha as string } : {}) }
    }
    saida[nome] = { ...(typeof c.descricao === 'string' ? { descricao: c.descricao.trim() } : {}), passos: v.passos, ...(segredos ? { segredos } : {}) }
  }
  return Object.keys(saida).length ? saida : undefined
}

const RE_PLACEHOLDER_DE_CONFIRMACAO = /\{\{\s*(usuario|senha)\s*\}\}/g

/** Quais placeholders os passos de uma confirmação usam: é o que decide as chaves do `segredos.env` que o filho exige dela. */
export function placeholdersDaConfirmacao(c: ConfirmacaoDeclarada): { usuario: boolean; senha: boolean } {
  const textos = c.passos.flatMap((p) => Object.values(p)).filter((v): v is string => typeof v === 'string')
  return { usuario: textos.some((t) => /\{\{\s*usuario\s*\}\}/.test(t)), senha: textos.some((t) => /\{\{\s*senha\s*\}\}/.test(t)) }
}

/** As chaves do `segredos.env` de uma confirmação: as próprias, e na falta delas as do login. */
export function chavesDaConfirmacao(nomeDoLogin: string, login: LoginDeclarado, confirmacao: ConfirmacaoDeclarada): { usuario: string; senha: string } {
  const doLogin = chavesDeSegredo(nomeDoLogin, login)
  return { usuario: confirmacao.segredos?.usuario ?? doLogin.usuario, senha: confirmacao.segredos?.senha ?? doLogin.senha }
}

/** As confirmações declaradas de um login em uma linha cada: `"nome" (descrição)`. É o que as frases de recusa e a ficha dos agentes mostram. */
export function confirmacoesDoLoginEmFrases(login: Pick<LoginDeclarado, 'confirmacoes'> | null | undefined): string[] {
  return Object.entries(login?.confirmacoes ?? {}).map(([nome, c]) => `"${nome}"${c.descricao ? ` (${c.descricao})` : ''}`)
}

/** Os nomes das chaves do `segredos.env` de um login: o que a ficha declara, ou `NAVEGADOR_<NOME>_URL|USUARIO|SENHA`. */
export function chavesDeSegredo(nomeDoLogin: string, login?: LoginDeclarado): { url: string; usuario: string; senha: string } {
  const base = `NAVEGADOR_${nomeDoLogin.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
  return { url: login?.segredos?.url ?? `${base}_URL`, usuario: login?.segredos?.usuario ?? `${base}_USUARIO`, senha: login?.segredos?.senha ?? `${base}_SENHA` }
}

/** Lê um `segredos.env` (a ficha que a tela da Mikoshi grava): `CHAVE=valor`, com aspas simples no estilo do shell. */
export function lerSegredosEnv(texto: string): Record<string, string> {
  const saida: Record<string, string> = {}
  for (const linha of texto.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(linha.trim())
    if (!m) continue
    const v = m[2].trim()
    saida[m[1]] =
      v.startsWith("'") && v.endsWith("'") && v.length >= 2
        ? v.slice(1, -1).replace(/'\\''/g, "'")
        : v.startsWith('"') && v.endsWith('"') && v.length >= 2
          ? v.slice(1, -1)
          : v
  }
  return saida
}

/** Troca `{{usuario}}`, `{{senha}}` e `{{url}}` pelos valores. Placeholder sem valor fica como está (e o passo falha de forma visível). */
export function substituirPlaceholders(texto: string, valores: Partial<Record<(typeof PLACEHOLDERS)[number], string>>): string {
  return texto.replace(RE_PLACEHOLDER, (m, nome: (typeof PLACEHOLDERS)[number]) => valores[nome] ?? m)
}

/** Os hosts que a chamada pode visitar: a ficha, o login escolhido (e o host da URL dele) e o que o chamador somar (preview vivo). */
export function hostsDaChamada(config: ConfigNavegador | null, login: LoginDeclarado | null, extras: readonly string[] = []): string[] {
  // D1: o login `preview` da atividade declara o host COM porta e prefixo (`127.0.0.1:47840/preview/<slug>/`); somar o host nu da
  // `url` dele abriria a porta inteira da plataforma. Quando os `hosts` do login já cobrem a URL, o host nu não entra.
  const hostDaUrlDoLogin = login?.url && !(login.hosts?.length && hostPermitido(login.url, login.hosts).ok) ? [hostDe(login.url) ?? ''] : []
  const todos = [...(config?.hosts ?? []), ...(login?.hosts ?? []), ...hostDaUrlDoLogin, ...extras]
  return [...new Set(todos.map((h) => h.trim().toLowerCase()).filter(Boolean))]
}

// ------------------------------------------------------------------------------------------------ pasta e disparo

/** `AAAAMMDD-HHMMSS` no horário de São Paulo — o nome da pasta de provas diz QUANDO foi medido. */
export function carimboDaPasta(d: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(d)
  const g = (t: string) => partes.find((p) => p.type === t)?.value ?? '00'
  return `${g('year')}${g('month')}${g('day')}-${g('hour')}${g('minute')}${g('second')}`
}

/** `HH:MM` no horário de São Paulo. */
export function horaCurta(d: Date): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(d)
}

/** Cria `provas/tela-<carimbo>` (e `-2`, `-3` se duas chamadas caírem no mesmo segundo). */
export function criarPastaDeTela(pastaDaAtividade: string, agora: Date): string {
  const base = join(pastaDaAtividade, 'provas', `tela-${carimboDaPasta(agora)}`)
  let pasta = base
  for (let i = 2; existsSync(pasta); i++) pasta = `${base}-${i}`
  mkdirSync(pasta, { recursive: true })
  return pasta
}

/** O que `ponte/navegador.mjs` recebe (arquivo `passos.json` na pasta da prova). Sem segredo: só nomes de chave. */
export type EntradaDoFilho = {
  apelido: string
  pasta: string
  /** Os passos da Arquiteta (já validados). Se houve `url_inicial`, o primeiro é um `abrir`. */
  passos: PassoDeTela[]
  entrarComo?: string
  login?: LoginDeclarado
  hosts: string[]
  tetoMs: number
  /**
   * 08/11: a chave da sessão de login guardada (o slug da atividade). O filho guarda o estado do navegador do primeiro login que deu
   * certo em `~/acessos/<apelido>/sessoes-tela/<sessao>--<login>.json` e as provas seguintes da atividade abrem já logadas.
   */
  sessao?: string
}

/** Onde mora a sessão de login guardada das provas de tela de um projeto (o cofre; os agentes não leem ali). */
export function pastaDasSessoesDeTela(apelido: string, home: string = homedir()): string {
  return join(process.env.AMBIENTE_ACESSOS_DIR || join(home, 'acessos'), apelido, 'sessoes-tela')
}

/**
 * 08/11 (decisão do Jean): a sessão de login das provas nasce com a atividade e MORRE no fim dela — concluir e cancelar apagam o que
 * a atividade guardou. Devolve quantos arquivos saíram. Nunca lança: sem a pasta, não há o que apagar.
 */
export function apagarSessoesDeTela(apelido: string, slug: string, home: string = homedir()): number {
  const pasta = pastaDasSessoesDeTela(apelido, home)
  let n = 0
  try {
    for (const f of readdirSync(pasta)) {
      if (!f.startsWith(`${slug}--`)) continue
      rmSync(join(pasta, f), { force: true })
      n++
    }
  } catch {
    // sem a pasta: nada guardado
  }
  return n
}

export type ChamadaDeTela = {
  /** `~/mikoshi-ponte/navegador.mjs`. */
  navegadorMjs: string
  /** A pasta da atividade; as provas vão para `provas/tela-<hora>`. */
  pastaDaAtividade: string
  apelido: string
  /**
   * A pasta do projeto (a mesma que `lerConfigNavegador` recebe). Só a instância do executor precisa dela: o pedido à VPS diz de qual projeto
   * é a prova (a VPS reavalia a ficha DELA). Fora da instância é ignorada.
   */
  pastaDoProjeto?: string
  urlInicial?: string
  entrarComo?: string
  passos?: unknown
  config: ConfigNavegador | null
  /** Hosts a somar aos declarados (o preview vivo da atividade). */
  hostsExtras?: readonly string[]
  agora?: Date
  tetoMs?: number
  /** Só o teste troca (o padrão é o `node` desta máquina). */
  node?: string
  /** Folga entre o teto do filho e o `kill` do pai (o filho fecha o navegador sozinho no teto; o pai só entra se ele travar). */
  margemDoPaiMs?: number
  /**
   * O limite da rodada de QA (`avaliarLimiteDeProvas`): recebe os passos JÁ validados (com o `abrir` da `url_inicial`) e devolve o motivo
   * da recusa, ou `null` para seguir. Roda depois das recusas de forma e de host e ANTES de criar a pasta e abrir o navegador.
   */
  antesDeAbrir?: (passos: readonly PassoDeTela[]) => string | null
  /** Só o teste troca: o teto e o relógio da espera do ambiente que está subindo ou reiniciando. */
  esperaDoAmbiente?: { tetoMs?: number; dormir?: (ms: number) => Promise<void> }
  /** Só o teste troca: a pasta e os tempos da fila do navegador (o padrão é o da VPS, `entrarNaFilaDeTela`). */
  fila?: OpcoesDaFilaDeTela
}

export type RespostaDaTela = {
  ok: boolean
  texto: string
  pasta?: string
  resultado?: ResultadoDeTela
  recusada?: boolean
  /** Os passos validados que o navegador recebeu (com o `abrir` da `url_inicial`): o `n` do resultado conta nesta lista. */
  passos?: PassoDeTela[]
}

// ------------------------------------------------------------------------------------------------ o que o pai e a VPS avaliam igual

/**
 * A prova de tela do PREVIEW não roda a pedido de uma instância: o preview é um processo da VPS ligado à atividade da VPS, e a instância não
 * tem registro dele. Uma frase só, para a recusa da instância e a do roteador da VPS dizerem a mesma coisa.
 */
export const FRASE_PREVIEW_NA_INSTANCIA =
  'prova de tela do preview ainda não roda a pedido de uma instância do notebook (o preview só existe numa atividade aberta na VPS). Prove num endereço do cliente declarado em navegador.json, ou registre o que faltou como pendência para uma atividade na VPS'

/**
 * A URL é a do preview da plataforma (`127.0.0.1:47840/preview/<slug>/…`, ou o mesmo caminho em localhost)? Só olha a forma: quem pede a prova
 * pela VPS não tem como conferir se há preview de pé, e a resposta é a mesma de qualquer jeito.
 */
export function ehUrlDePreviewDaPlataforma(url: string): boolean {
  try {
    const u = new URL(url)
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname.toLowerCase())
    return local && (u.port === '47840' || /^\/preview(\/|$)/i.test(u.pathname))
  } catch {
    return false
  }
}

/** O teto de tempo de uma chamada: o pedido pode PEDIR menos, nunca mais que o do código. */
export function tetoDeTelaDoPedido(pedido: unknown): number {
  return typeof pedido === 'number' && Number.isFinite(pedido) && pedido >= 1000 ? Math.min(Math.floor(pedido), TETO_DE_TELA_MS) : TETO_DE_TELA_MS
}

export type ChamadaValidada = { ok: true; passos: PassoDeTela[]; passosPedidos: PassoDeTela[]; login: LoginDeclarado | null } | { ok: false; motivo: string }

/**
 * A forma da chamada: passos válidos (no máximo 40), `url_inicial` virando o primeiro `abrir`, e o login pedido existindo na ficha. É o que
 * `executarNaTela` confere antes de qualquer coisa e o que o roteador da VPS (`ponte/tela-pela-vps.mjs`) confere de novo com a ficha DELA.
 * `passosPedidos` são os passos sem o `abrir` da `url_inicial` (o que vai no pedido à VPS, que monta o `abrir` do mesmo jeito).
 * `semFicha`: a instância não confia na ficha que tem (pode ser de outra branch) e só confere a forma; quem decide o login é a VPS.
 */
export function validarChamadaDeTela(c: { passos?: unknown; urlInicial?: string; entrarComo?: string; config: ConfigNavegador | null }, opcoes: { semFicha?: boolean } = {}): ChamadaValidada {
  let passos: PassoDeTela[] = []
  if (c.passos !== undefined) {
    const v = validarPassos(c.passos)
    if (!v.ok) return { ok: false, motivo: v.motivo }
    passos = v.passos
  }
  const passosPedidos = passos
  if (c.urlInicial) passos = [{ acao: 'abrir', url: c.urlInicial }, ...passos]
  if (!passos.length) return { ok: false, motivo: 'informe `passos` (e/ou `url_inicial`)' }
  if (passos.length > MAX_PASSOS_DE_TELA) return { ok: false, motivo: `${passos.length} passos; o máximo por chamada é ${MAX_PASSOS_DE_TELA}` }

  let login: LoginDeclarado | null = null
  if (c.entrarComo && !opcoes.semFicha) {
    login = c.config?.logins[c.entrarComo] ?? null
    if (!login) {
      const nomes = Object.keys(c.config?.logins ?? {})
      return {
        ok: false,
        motivo: nomes.length
          ? `não há login "${c.entrarComo}" na ficha do projeto; os declarados são: ${nomes.join(', ')}`
          : `o projeto não declara nenhum login — falta ${ARQUIVO_NAVEGADOR} em environment/ da .IA (o Jean grava, com as chaves do segredos.env)`
      }
    }
  }
  const recusaDeConfirmar = recusaDosPassosConfirmar(passos, c.entrarComo, login, opcoes.semFicha === true)
  if (recusaDeConfirmar) return { ok: false, motivo: recusaDeConfirmar }
  return { ok: true, passos, passosPedidos, login }
}

/**
 * O passo `confirmar` (24/12/2026): só vale numa chamada com login, e o login precisa declarar a confirmação. A recusa vem ANTES de abrir o
 * navegador e diz o que há (as declaradas) ou quem declara (o dono); nunca sugere digitar a senha. `semFicha`: a instância não confia na ficha que
 * tem — confere só que há login; quem decide o nome é a VPS, com a ficha dela.
 */
function recusaDosPassosConfirmar(passos: readonly PassoDeTela[], entrarComo: string | undefined, login: LoginDeclarado | null, semFicha: boolean): string | null {
  const pedidos = passos.filter((p) => p.acao === 'confirmar')
  if (!pedidos.length) return null
  if (pedidos.length > MAX_CONFIRMAR_POR_CHAMADA) return `${pedidos.length} passos \`confirmar\`; o máximo por chamada é ${MAX_CONFIRMAR_POR_CHAMADA}`
  if (!entrarComo) return `\`confirmar\` só vale numa chamada com login (\`entrar_como\`): a confirmação é declarada dentro de um login da ficha do projeto, e esta chamada não tem login. Sem ele, a prova desse ponto vai para o dono`
  if (semFicha || !login) return null
  const declaradas = Object.keys(login.confirmacoes ?? {})
  for (const p of pedidos) {
    if (declaradas.includes(p.nome ?? '')) continue
    return declaradas.length
      ? `o login "${entrarComo}" não declara a confirmação "${p.nome}"; as declaradas são: ${confirmacoesDoLoginEmFrases(login).join(', ')}`
      : `o login "${entrarComo}" não declara nenhuma confirmação; quem declara é o dono, na ficha do projeto (${ARQUIVO_NAVEGADOR} → logins.${entrarComo}.confirmacoes). Sem declaração, a prova desse ponto vai para o dono`
  }
  return null
}

// ------------------------------------------------------------------------------------------------ produção: a prova de tela não a abre

/**
 * Os endereços que a FICHA liga a um ambiente de PRODUÇÃO (dez/2026). A única ligação confiável entre um endereço da web e um ambiente é a do
 * `ambientes.json`: cada ambiente pode declarar `url`, `urlBase`, `urls` ou `hosts` (campos opcionais, lidos do JSON cru como
 * `hostsDosAmbientes` de `ferramentas-qa.ts` os lê) e a CHAVE do ambiente é o nome. Produção é a mesma regra do `dados_de_teste`
 * (`ehAmbienteDeProducao`: o nome diz "prod"); não há outra regra nem heurística por nome de host. Ficha sem esses campos num ambiente
 * de produção não tem ligação, e a guarda não vê nada (continua como era: só o texto da ferramenta diz "nunca em produção").
 * Ficha ausente ou torta: nenhuma entrada (a guarda nunca derruba a leitura).
 */
export type EnderecoDeProducao = { ambiente: string; entradas: string[] }

export function enderecosDeProducaoDaFicha(pastaDoProjeto: string): EnderecoDeProducao[] {
  try {
    const caminho = join(pastaIA(pastaDoProjeto), 'environment', 'ambientes.json')
    if (!existsSync(caminho)) return []
    const bruto = JSON.parse(readFileSync(caminho, 'utf8')) as Record<string, Record<string, unknown> | null>
    const saida: EnderecoDeProducao[] = []
    for (const [nome, amb] of Object.entries(bruto)) {
      if (!ehAmbienteDeProducao(nome) || !amb || typeof amb !== 'object') continue
      const entradas: string[] = []
      for (const campo of ['url', 'urlBase', 'urls', 'hosts']) {
        const v = amb[campo]
        for (const item of Array.isArray(v) ? v : [v]) {
          if (typeof item !== 'string' || !item.trim()) continue
          // endereço completo vira `host[:porta][/caminho]` (a mesma forma da lista de hosts); o resto já é entrada de host
          const e = /^https?:\/\//i.test(item.trim()) ? entradaDoEndereco(item.trim()) : item.trim().toLowerCase().replace(/\/+$/, '')
          if (e) entradas.push(e)
        }
      }
      if (entradas.length) saida.push({ ambiente: nome, entradas })
    }
    return saida
  } catch {
    return []
  }
}

function entradaDoEndereco(url: string): string {
  try {
    const u = new URL(url)
    const caminho = u.pathname.replace(/\/+$/, '').toLowerCase()
    return `${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${caminho}`
  } catch {
    return ''
  }
}

/**
 * O endereço pertence a uma entrada de produção? Mesma regra de host de `hostPermitido` (host exato ou `*.dominio`, porta só se a entrada a diz),
 * mas o prefixo de caminho vale por SEGMENTO: `cdn.exemplo.com/ctrle7` é produção e `cdn.exemplo.com/ctrle7hml` não — a homologação do mesmo host não pode ser
 * barrada por uma ficha que só diz onde a produção mora.
 */
function nomeDoAmbienteDeProducao(url: string, producao: readonly EnderecoDeProducao[]): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  const host = u.hostname.toLowerCase()
  const porta = u.port || (u.protocol === 'https:' ? '443' : '80')
  const caminhoDoEndereco = u.pathname.replace(/\/+$/, '').toLowerCase()
  for (const { ambiente, entradas } of producao) {
    for (const entrada of entradas) {
      const m = /^([^:/]+)(?::(\d+))?(\/.*)?$/.exec(entrada.trim().toLowerCase())
      if (!m) continue
      const [, h, p, caminho] = m
      const hostCasa = h.startsWith('*.') ? host.endsWith(h.slice(1)) && host.length > h.length - 1 : host === h
      const prefixo = (caminho ?? '').replace(/\/+$/, '')
      if (hostCasa && (!p || p === porta) && (!prefixo || caminhoDoEndereco === prefixo || caminhoDoEndereco.startsWith(`${prefixo}/`))) return ambiente
    }
  }
  return null
}

const FRASE_DE_PRODUCAO = (nome: string): string => `este endereço é do ambiente de produção (${nome}): a prova de tela não abre produção`

/**
 * A guarda de produção da prova de tela, em UM lugar (o caminho local e o roteador da VPS passam por `decidirHostsDaChamada`, que a chama): todo `abrir`
 * (a `url_inicial` já virou o primeiro) e a `url` do login cujo endereço a ficha liga a um ambiente de produção é recusado ANTES de abrir o navegador. Mais
 * um caso sem endereço: a ficha de QA declara `ambienteDeTeste` e ele é de produção (mesma regra) — então toda prova com login declarado é recusada, porque
 * o login é como a prova entra no "ambiente de teste" da ficha (o login `preview`, sintético, não é desse ambiente e passa).
 * O que não se vê daqui: a URL do login que vem só do `segredos.env` (o filho a lê; a plataforma não lê segredo) e o que a página navega sozinha depois de aberta.
 */
export function recusaDeProducaoNaTela(passos: readonly PassoDeTela[], login: LoginDeclarado | null, config: ConfigNavegador | null, producao: readonly EnderecoDeProducao[]): string | null {
  for (const [i, p] of passos.entries()) {
    if (p.acao !== 'abrir') continue
    const nome = nomeDoAmbienteDeProducao(p.url ?? '', producao)
    if (nome) return `passo ${i + 1} (abrir): ${FRASE_DE_PRODUCAO(nome)}`
  }
  if (login?.url) {
    const nome = nomeDoAmbienteDeProducao(login.url, producao)
    if (nome) return `o login desta chamada: ${FRASE_DE_PRODUCAO(nome)}`
  }
  if (login && !login.semSegredos && config?.ambienteDeTeste && ehAmbienteDeProducao(config.ambienteDeTeste)) {
    return `a ficha de QA declara "${config.ambienteDeTeste}" como ambiente de teste e ele é de produção: a prova de tela não abre produção — o Jean precisa apontar um ambiente de teste na ficha (Configuração)`
  }
  return null
}

/** Os hosts da chamada e a conferência de cada `abrir` contra eles (a regra única de `hostPermitido`). Antes deles, a guarda de produção (`producao`: o que a ficha liga a produção). */
export function decidirHostsDaChamada(
  passos: readonly PassoDeTela[],
  login: LoginDeclarado | null,
  config: ConfigNavegador | null,
  hostsExtras: readonly string[] | undefined,
  producao: readonly EnderecoDeProducao[] = []
): { ok: true; hosts: string[] } | { ok: false; motivo: string } {
  const proibido = recusaDeProducaoNaTela(passos, login, config, producao)
  if (proibido) return { ok: false, motivo: proibido }
  const hosts = hostsDaChamada(config, login, hostsExtras)
  if (!hosts.length) return { ok: false, motivo: `nenhum host declarado para o projeto — o ${ARQUIVO_NAVEGADOR} (hosts/logins) ou um preview vivo da atividade dá a lista` }
  // `abrir` precisa começar por um endereço permitido, e sem `entrar_como` nada abre a página antes dele.
  for (const [i, p] of passos.entries()) {
    if (p.acao !== 'abrir') continue
    const h = hostPermitido(p.url ?? '', hosts)
    if (!h.ok) return { ok: false, motivo: `passo ${i + 1} (abrir): ${h.motivo}` }
  }
  if (!login && passos[0].acao !== 'abrir') return { ok: false, motivo: 'sem `entrar_como`, o primeiro passo precisa ser `abrir` (ou use `url_inicial`)' }
  return { ok: true, hosts }
}

/** O `passos.json` que o filho recebe: o MESMO formato para o pai que lança o filho e para o roteador da VPS. `slug` vira a chave da sessão de login. */
export function montarEntradaDoFilho(a: { apelido: string; pasta: string; passos: PassoDeTela[]; entrarComo?: string; login: LoginDeclarado | null; hosts: string[]; tetoMs: number; slug: string }): EntradaDoFilho {
  return { apelido: a.apelido, pasta: a.pasta, passos: a.passos, ...(a.entrarComo ? { entrarComo: a.entrarComo } : {}), ...(a.login ? { login: a.login, sessao: a.slug } : {}), hosts: a.hosts, tetoMs: a.tetoMs }
}

/**
 * O que a VPS faz com o pedido de prova de uma instância (`ponte/tela-pela-vps.mjs`): reavalia TUDO com os arquivos dela. Do pedido só entram
 * `url_inicial`, `entrar_como`, `passos` e o `tetoMs` (limitado); `hosts`, `login`, `apelido`, `sessao` e `pasta` que vierem nele são ignorados e
 * montados daqui — a instância tem shell e não é confiável para dizer onde o navegador pode ir nem como entra.
 */
export function prepararTelaPedidaPelaVps(
  pedido: unknown,
  config: ConfigNavegador | null,
  destino: { apelido: string; pasta: string; slug: string; /** A pasta do projeto NA VPS: de lá vem o que a ficha liga a produção. */ pastaDoProjeto?: string }
): { ok: true; entrada: EntradaDoFilho } | { ok: false; motivo: string } {
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) return { ok: false, motivo: 'o pedido precisa ser um objeto { url_inicial?, entrar_como?, passos, tetoMs? }' }
  const p = pedido as Record<string, unknown>
  if (p.url_inicial !== undefined && typeof p.url_inicial !== 'string') return { ok: false, motivo: '`url_inicial` precisa ser um texto' }
  if (p.entrar_como !== undefined && typeof p.entrar_como !== 'string') return { ok: false, motivo: '`entrar_como` precisa ser um texto' }
  const urlInicial = (p.url_inicial as string | undefined) || undefined
  const entrarComo = (p.entrar_como as string | undefined) || undefined
  const v = validarChamadaDeTela({ passos: p.passos, urlInicial, entrarComo, config })
  if (!v.ok) return { ok: false, motivo: v.motivo }
  // Antes dos hosts: a frase do preview é mais útil que "o host 127.0.0.1 não está declarado".
  if (v.passos.some((s) => s.acao === 'abrir' && ehUrlDePreviewDaPlataforma(s.url ?? '')) || (v.login?.url && ehUrlDePreviewDaPlataforma(v.login.url))) return { ok: false, motivo: FRASE_PREVIEW_NA_INSTANCIA }
  const h = decidirHostsDaChamada(v.passos, v.login, config, [], destino.pastaDoProjeto ? enderecosDeProducaoDaFicha(destino.pastaDoProjeto) : [])
  if (!h.ok) return { ok: false, motivo: h.motivo }
  return { ok: true, entrada: montarEntradaDoFilho({ apelido: destino.apelido, pasta: destino.pasta, slug: destino.slug, passos: v.passos, ...(entrarComo ? { entrarComo } : {}), login: v.login, hosts: h.hosts, tetoMs: tetoDeTelaDoPedido(p.tetoMs) }) }
}

/**
 * Valida, cria a pasta, dispara o filho e devolve o resumo. Recusa (antes de abrir qualquer navegador) passo mal formado,
 * `entrar_como` desconhecido e URL fora dos hosts declarados. Nunca lança: o que der errado vira texto para a Arquiteta.
 *
 * Numa INSTÂNCIA do executor (`MIKOSHI_ACAO_BASE`) o navegador, a VPN e as sessões de login são da VPS: as validações de forma rodam aqui (o erro de
 * uso volta rápido), mas quem lança o filho é a VPS, pelo canal do ambiente (`executarPelaVps`), e as capturas voltam para esta mesma pasta.
 */
export async function executarNaTela(c: ChamadaDeTela): Promise<RespostaDaTela> {
  const recusa = (texto: string): RespostaDaTela => ({ ok: false, recusada: true, texto: `Recusado, nada foi aberto: ${texto}` })
  const instancia = naInstancia()
  const v = validarChamadaDeTela(c, { semFicha: instancia && !c.config })
  if (!v.ok) return recusa(v.motivo)
  const { passos, login } = v
  if (instancia && passos.some((p) => p.acao === 'abrir' && ehUrlDePreviewDaPlataforma(p.url ?? ''))) return recusa(FRASE_PREVIEW_NA_INSTANCIA)

  // 15/11: o ambiente que a plataforma reinicia sozinha — espera ficar de pé antes de decidir hosts e conferir se o preview é velho.
  // Na instância não há preview (nem registro dele), então não há o que esperar nem de que desconfiar.
  let hostsExtras = instancia ? undefined : c.hostsExtras
  // 15/11 (rodada 4 da REIN, item 6a): a URL do login conta também — uma chamada com `entrar_como: preview` cujos passos não abrem URL nenhuma
  // (ou só a abrem depois do login) provava com o ambiente ainda montando, porque nenhuma URL da lista era a dele.
  const urlsDaChamada = [...(login?.url ? [login.url] : []), ...passos.filter((p) => p.acao === 'abrir').map((p) => p.url)]
  const espera = instancia ? null : await aguardarAmbienteDaUrl(c.pastaDaAtividade, urlsDaChamada, c.esperaDoAmbiente)
  if (espera) {
    if (espera.esgotou) return recusa(`o ambiente da atividade ainda está ${espera.estado === 'reiniciando' ? 'reiniciando' : 'subindo'} depois de ${Math.round((c.esperaDoAmbiente?.tetoMs ?? 150_000) / 1000)} s de espera; repita a prova daqui a pouco — esta recusa não conta nas tentativas da rodada.`)
    if (espera.estado === 'caiu') return recusa(`o ambiente da atividade caiu${espera.motivo ? ` (${espera.motivo})` : ''}; chame subir_preview para levantá-lo de novo e repita a prova — esta recusa não conta nas tentativas da rodada.`)
    hostsExtras = hostsDoAmbienteDePe(c.pastaDaAtividade)
  }
  // Na instância os hosts valem só como aviso rápido, e só se a ficha local existe; a lista que vale é a da VPS, que confere tudo de novo.
  let hosts: string[] = []
  if (!instancia || c.config) {
    const h = decidirHostsDaChamada(passos, login, c.config, hostsExtras, c.pastaDoProjeto ? enderecosDeProducaoDaFicha(c.pastaDoProjeto) : [])
    if (!h.ok) return recusa(h.motivo)
    hosts = h.hosts
  } else if (c.pastaDoProjeto) {
    // Na instância sem ficha local o roteador da VPS decide os hosts, mas a produção a ficha de ambientes daqui já diz: recusa cedo, sem ida à VPS.
    const proibido = recusaDeProducaoNaTela(passos, login, c.config, enderecosDeProducaoDaFicha(c.pastaDoProjeto))
    if (proibido) return recusa(proibido)
  }
  // 15/11 (defeito 5): prova de tela no preview que ficou para trás do código testa o defeito antigo. Recusa ANTES do limite de provas,
  // para a recusa não gastar tentativa da QA.
  if (hostsExtras?.length && passos.some((p) => p.acao === 'abrir' && hostPermitido(p.url ?? '', hostsExtras ?? []).ok)) {
    const velhos = repositoriosDefasadosNoPreview(c.pastaDaAtividade)
    if (velhos.length) {
      return recusa(
        `o preview desta atividade foi subido ANTES da última mudança no código (${velhos.join(', ')}); provar nele testaria o código velho. Chame subir_preview (reinicia sobre o código de agora) e repita a prova — esta recusa não conta nas tentativas da rodada.`
      )
    }
  }
  const limite = c.antesDeAbrir?.(passos) ?? null
  if (limite) return recusa(limite)

  const tetoMs = c.tetoMs ?? TETO_DE_TELA_MS
  if (instancia) {
    const pastaDaInstancia = criarPastaDeTela(c.pastaDaAtividade, c.agora ?? new Date())
    return executarPelaVps(c, { pasta: pastaDaInstancia, passos, passosPedidos: v.passosPedidos, tetoMs })
  }
  // 22/12: um navegador por vez na máquina, em ordem de chegada, entre atividades (processos) diferentes. A vez vem ANTES de criar a pasta e de
  // começar a contar o prazo do filho: quem esperou 3 min na fila não pode chegar ao navegador já com o teto gasto. Fila que não andou = recusa
  // que não abriu nada (e que não gasta tentativa da rodada).
  const vez = await entrarNaFilaDeTela({ quem: basename(c.pastaDaAtividade), ...c.fila })
  if (!vez.ok) return recusa(vez.motivo)
  try {
    const pasta = criarPastaDeTela(c.pastaDaAtividade, c.agora ?? new Date())
    const entrada = montarEntradaDoFilho({ apelido: c.apelido, pasta, passos, ...(c.entrarComo ? { entrarComo: c.entrarComo } : {}), login, hosts, tetoMs, slug: basename(c.pastaDaAtividade) })
    writeFileSync(join(pasta, 'passos.json'), JSON.stringify(entrada, null, 2), 'utf8')

    const prazoDoPai = tetoMs + (c.margemDoPaiMs ?? 15_000)
    const saida = await rodarFilho(c.node ?? process.execPath, c.navegadorMjs, join(pasta, 'passos.json'), prazoDoPai)
    // O filho grava `resultado.json` e `resumo.md` na pasta; o que ele imprime na última linha é o mesmo resultado.
    const resultado = lerResultadoDaPasta(pasta)
    if (!resultado) {
      const motivo = saida.estourou
        ? `o navegador não terminou em ${Math.round(prazoDoPai / 1000)} s e foi encerrado à força`
        : `o processo do navegador saiu sem resultado (código ${saida.codigo})${saida.erro ? `: ${mascararTexto(saida.erro).slice(0, 400)}` : ''}`
      return provaSemResultado(pasta, passos, motivo, vez.esperaMs)
    }
    // A espera fica no resultado e no resumo (o que o agente lê): sem isto ninguém entende uma prova que demorou minutos para voltar.
    resultado.esperaNaFilaMs = vez.esperaMs
    try {
      writeFileSync(join(pasta, 'resultado.json'), JSON.stringify(resultado, null, 2), 'utf8')
      writeFileSync(join(pasta, 'resumo.md'), montarResumo(resultado) + '\n', 'utf8')
    } catch {
      // sem gravar de novo, o resumo devolvido ao agente já leva a espera
    }
    return { ok: resultado.ok, texto: montarResumo(resultado), pasta, resultado, passos }
  } finally {
    vez.sair()
  }
}

function lerResultadoDaPasta(pasta: string): ResultadoDeTela | undefined {
  try {
    return JSON.parse(readFileSync(join(pasta, 'resultado.json'), 'utf8')) as ResultadoDeTela
  } catch {
    return undefined
  }
}

/** A prova que abriu o navegador mas não deixou resultado: falha que CONTA (o navegador rodou), com o `resumo.md` dizendo por quê. */
function provaSemResultado(pasta: string, passos: PassoDeTela[], motivo: string, esperaNaFilaMs = 0): RespostaDaTela {
  const espera = textoDaEsperaNaFila(esperaNaFilaMs)
  const texto = `Prova de tela: FALHOU — ${motivo}.\nGravada em: ${pasta}${espera ? `\n${espera}` : ''}`
  try {
    writeFileSync(join(pasta, 'resumo.md'), texto + '\n', 'utf8')
  } catch {
    // sem o arquivo, o texto continua indo para a Arquiteta
  }
  return { ok: false, texto, pasta, passos }
}

/**
 * A prova numa instância do executor: o pedido vai à VPS pelo canal do ambiente (`ponte/ambiente-por-procuracao.mjs`, função `tela`) com SÓ o que a
 * Arquiteta pediu (`url_inicial`, `entrar_como`, `passos`, `tetoMs`): hosts, login e sessão a VPS monta sozinha com os arquivos dela. O executor
 * roda o roteador (`ponte/tela-pela-vps.mjs`), copia a pasta de saída para `pasta` (a `provas/tela-<hora>` desta instância) e só então responde.
 *
 * O que NÃO é prova feita (não gasta tentativa da rodada, não abre fase, não credita observação) volta com `recusada: true`: recusa de validação
 * da VPS, VPN que não subiu e toda falha de transporte, com o prefixo `sem acesso ao ambiente pela VPS` quando a VPS nem chegou a responder.
 */
async function executarPelaVps(c: ChamadaDeTela, a: { pasta: string; passos: PassoDeTela[]; passosPedidos: PassoDeTela[]; tetoMs: number }): Promise<RespostaDaTela> {
  const { pasta, passos } = a
  // Pasta local vazia não é prova: sai de `provas/` para não enganar quem varre `tela-*` (os roteiros aprendidos, o revisor).
  const naoRodou = (texto: string): RespostaDaTela => {
    rmSync(pasta, { recursive: true, force: true })
    return { ok: false, recusada: true, texto }
  }
  const semAcesso = (motivo: string): RespostaDaTela =>
    naoRodou(`Prova de tela: não rodou — ${motivo.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS) ? motivo : `${PREFIXO_SEM_ACESSO_PELA_VPS}: ${motivo}`}. Nada foi gravado como prova; repita a chamada (esta falha não conta nas tentativas da rodada).`)
  if (!c.pastaDoProjeto) return semAcesso('a chamada não disse de qual projeto é a prova (erro da plataforma, não do pedido)')
  const texto = JSON.stringify({
    ...(c.urlInicial ? { url_inicial: c.urlInicial } : {}),
    ...(c.entrarComo ? { entrar_como: c.entrarComo } : {}),
    // Sem `passos` na chamada (só `url_inicial`) o pedido também não os leva: lista vazia é recusada pela validação, na VPS como aqui.
    ...(c.passos !== undefined ? { passos: a.passosPedidos } : {}),
    tetoMs: a.tetoMs
  })
  let r: { ok: boolean; saida: string }
  try {
    // Import não-literal de propósito: o cliente do canal é um `.mjs` solto de `ponte/` (vizinho do `navegador.mjs`), e o bundle não o carrega.
    const modulo = (await import(pathToFileURL(join(dirname(c.navegadorMjs), 'ambiente-por-procuracao.mjs')).href)) as { pedirAoAmbientePelaVps: (p: Record<string, unknown>) => Promise<{ ok: boolean; saida: string }> }
    r = await modulo.pedirAoAmbientePelaVps({ funcao: 'tela', pastaProjeto: c.pastaDoProjeto, nomeAmbiente: 'tela', texto, destino: pasta })
  } catch (e) {
    return semAcesso(`não consegui usar o canal do ambiente (${e instanceof Error ? e.message : String(e)})`)
  }
  const saida = mascararTexto(String(r.saida ?? '')).slice(0, 600)
  if (!r.ok) {
    if (saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS)) return semAcesso(saida)
    // O roteador recusou antes de abrir o navegador (forma, login, host, preview, VPN): a mesma recusa de sempre, com o motivo da VPS.
    if (saida.startsWith('recusado: ')) return naoRodou(`Recusado, nada foi aberto: ${saida.slice('recusado: '.length)}`)
    // O navegador abriu na VPS e não deixou resultado (travou, caiu, estourou o teto): é falha de prova de verdade, como a local.
    const parcial = lerResultadoDaPasta(pasta)
    if (!parcial) return provaSemResultado(pasta, passos, saida || 'o navegador da VPS não deixou resultado')
  }
  const resultado = lerResultadoDaPasta(pasta)
  if (!resultado) return semAcesso('a VPS respondeu que a prova rodou, mas o resultado não chegou a esta pasta')
  // O resultado saiu da VPS com o caminho da área de espera de lá: o que vale para a Arquiteta, o revisor e o `resumo.md` é a pasta DESTA instância.
  resultado.pasta = pasta
  try {
    writeFileSync(join(pasta, 'resultado.json'), JSON.stringify(resultado, null, 2), 'utf8')
    writeFileSync(join(pasta, 'resumo.md'), montarResumo(resultado) + '\n', 'utf8')
    const entrada = JSON.parse(readFileSync(join(pasta, 'passos.json'), 'utf8')) as Record<string, unknown>
    writeFileSync(join(pasta, 'passos.json'), JSON.stringify({ ...entrada, pasta }, null, 2), 'utf8')
  } catch {
    // sem `passos.json` (a roteiro só aceita o que andou, e então não aceita): o resultado já está certo
  }
  return { ok: resultado.ok, texto: montarResumo(resultado), pasta, resultado, passos }
}

// ------------------------------------------------------------------------------------------------ a fila do navegador (22/12)

/**
 * DUAS vagas de navegador na máquina, em ordem de chegada, entre processos diferentes: a prova de tela roda na pista da VPS (o filho é lançado
 * pela ponte da atividade) e a das atividades em instância (o executor chama `ponte/tela-pela-vps.mjs`), e a VPS tem 2 núcleos e 8 GB — cinco
 * Chromium juntos derrubariam a máquina e todas as provas. Com UMA vaga só (até 28/12/2026) três sessões provando juntas esperaram 39 min na fila
 * para 37 min rodando, com 4,7 GB livres, pressão de memória zero e nenhuma morte por falta de memória em 3 dias: o Jean decidiu duas.
 * NUNCA duas provas do mesmo dono (o `quem` da senha) juntas: a sessão de login guardada é uma por atividade ou card
 * (`sessoes-tela/<sessao>--<login>.json`), e dois navegadores na mesma sessão do sistema do cliente se atrapalham.
 * Sem servidor: a fila é uma PASTA, e cada espera é um arquivo (a "senha").
 *
 * A senha se chama `<epoch ms com zeros>-<pid>-<aleatório>.json`: a ordem alfabética é a ordem de chegada. A vez sai de `ganhaVaga`, sobre as
 * senhas de dono vivo; senha de dono morto (o processo caiu sem passar pelo `finally`) ou velha demais é lixo e QUALQUER um a remove, senão uma
 * queda travaria a fila para sempre. Nada aqui é segredo: `quem` é só o nome da atividade ou do card.
 */
export const ESPERA_MAXIMA_NA_FILA_DE_TELA_MS = 8 * 60_000
export const VAGAS_DA_FILA_DE_TELA = 2
/** Teto do que a variável de ambiente e a opção aceitam: acima disso a VPS não aguenta, e um dígito trocado não pode derrubá-la. */
const MAXIMO_DE_VAGAS_DA_FILA_DE_TELA = 4
/** Senha com mais que isto é lixo mesmo com o pid vivo (pid reaproveitado, processo pendurado): uma prova inteira não passa de poucos minutos. */
export const VALIDADE_DA_SENHA_DE_TELA_MS = 30 * 60_000
/** Acima disto a espera aparece no resumo que o agente lê (abaixo é ruído de quem pegou a vez de imediato). */
export const ESPERA_QUE_APARECE_MS = 5_000
const PASSO_DA_FILA_DE_TELA_MS = 500
/** Quanto quem se vê na frente espera antes de reler a pasta e confirmar a vez (ver a corrida em `entrarNaFilaDeTela`). */
export const ASSENTAMENTO_DA_FILA_DE_TELA_MS = 150
const RE_SENHA_DE_TELA = /^(\d{15})-(\d+)-[0-9a-f]+\.json$/

export type OpcoesDaFilaDeTela = {
  /** O padrão: `MIKOSHI_FILA_DE_TELA_DIR`, senão `~/.cache/mikoshi/fila-de-tela`. */
  pasta?: string
  /** Só o teste troca (ou `MIKOSHI_FILA_DE_TELA_VAGAS`, inteiro de 1 a 4; o padrão é `VAGAS_DA_FILA_DE_TELA`). */
  vagas?: number
  /** Só o teste troca (ou `MIKOSHI_FILA_DE_TELA_ESPERA_MS`, para a suíte que lança o roteador como processo). */
  esperaMaximaMs?: number
  /** Só o teste troca (ou `MIKOSHI_FILA_DE_TELA_PASSO_MS`). */
  passoMs?: number
  validadeMs?: number
  /** Só o teste troca (ou `MIKOSHI_FILA_DE_TELA_ASSENTAMENTO_MS`). */
  assentamentoMs?: number
  /** Só o teste: roda depois do assentamento e antes da segunda leitura (para pôr na pasta, de forma determinística, quem chegou no meio). */
  aoAssentar?: () => void
  /** O dono da prova (atividade ou card): duas senhas do mesmo dono nunca rodam juntas. */
  quem?: string
  /** Só o teste troca o relógio. */
  agora?: () => number
}

export type VezNaFila = { ok: true; esperaMs: number; sair: () => void } | { ok: false; esperaMs: number; naFrente: number; motivo: string }

/** O texto que o agente lê quando a espera passou de `ESPERA_QUE_APARECE_MS`; '' quando não há o que dizer. */
export function textoDaEsperaNaFila(ms: number | undefined): string {
  if (typeof ms !== 'number' || !(ms > ESPERA_QUE_APARECE_MS)) return ''
  return `Esperou ${Math.round(ms / 1000)} s na fila do navegador da VPS (outra prova estava rodando); esse tempo não entra nos segundos da prova acima.`
}

/** 480000 -> "8 min"; 1500 -> "2 s" (só o teste usa tempos quebrados). */
const duracaoCurta = (ms: number): string => (ms >= 60_000 && ms % 60_000 === 0 ? `${ms / 60_000} min` : `${Math.max(1, Math.round(ms / 1000))} s`)

const numeroDoAmbiente = (nome: string): number | undefined => {
  const n = Number(process.env[nome])
  return Number.isFinite(n) && n > 0 ? n : undefined
}

export function pastaDaFilaDeTela(o: OpcoesDaFilaDeTela = {}): string {
  return o.pasta ?? (process.env.MIKOSHI_FILA_DE_TELA_DIR || join(homedir(), '.cache', 'mikoshi', 'fila-de-tela'))
}

/** O processo existe? `EPERM` é de outro usuário, mas vivo: nunca o tratamos como morto (tiraríamos a vez de quem está rodando). */
function processoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** As senhas da fila em ordem de chegada, já sem o lixo (dono morto ou senha velha demais), que esta chamada também apaga. */
function senhasVivasDaFila(pasta: string, agora: number, validadeMs: number): string[] {
  let nomes: string[] = []
  try {
    nomes = readdirSync(pasta).filter((n) => RE_SENHA_DE_TELA.test(n)).sort()
  } catch {
    return []
  }
  const vivas: string[] = []
  for (const nome of nomes) {
    const m = RE_SENHA_DE_TELA.exec(nome)!
    const lixo = agora - Number(m[1]) > validadeMs || !processoVivo(Number(m[2]))
    if (!lixo) vivas.push(nome)
    else rmSync(join(pasta, nome), { force: true })
  }
  return vivas
}

/** Inteiro de 1 a 4 ou nada: valor inválido (opção ou variável) vale o padrão, nunca uma fila travada em zero. */
const vagasValidas = (v: unknown): number | undefined => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 1 && n <= MAXIMO_DE_VAGAS_DA_FILA_DE_TELA ? n : undefined
}

/** O `quem` de uma senha; senha ilegível (saiu entre a leitura da pasta e esta) vira '' e conta como dono único. */
function donoDaSenha(pasta: string, nome: string): string {
  try {
    const quem = (JSON.parse(readFileSync(join(pasta, nome), 'utf8')) as { quem?: unknown }).quem
    return typeof quem === 'string' ? quem : ''
  } catch {
    return ''
  }
}

/**
 * A minha senha ganha vaga? Simula as concessões na ordem de chegada: cada uma ganha se ainda há vaga e nenhuma que já ganhou é do mesmo dono.
 * Quem é pulado por causa do dono não segura a vaga, então o de outro dono que chegou depois passa na frente.
 */
function ganhaVaga(pasta: string, vivas: readonly string[], minha: string, vagas: number): boolean {
  const donos = new Set<string>()
  let ocupadas = 0
  for (const nome of vivas) {
    if (ocupadas >= vagas) return false
    const dono = donoDaSenha(pasta, nome)
    if (dono && donos.has(dono)) continue
    if (nome === minha) return true
    if (dono) donos.add(dono)
    ocupadas++
  }
  return false
}

/** As senhas que este processo ainda tem na pasta: a saída do processo (SIGTERM tratado, `process.exit`) as tira mesmo sem o `finally`. */
const senhasDesteProcesso = new Set<string>()
let saidaRegistrada = false
function registrarSaidaDoProcesso(): void {
  if (saidaRegistrada) return
  saidaRegistrada = true
  process.on('exit', () => {
    for (const caminho of senhasDesteProcesso) {
      try {
        rmSync(caminho, { force: true })
      } catch {
        // melhor esforço: o dono morto já a torna lixo para o próximo
      }
    }
  })
}

/**
 * Entra na fila do navegador e espera a vez (passos de ~500 ms). `ok: true` devolve `sair`, que o chamador DEVE chamar num `finally` (é
 * idempotente). Estourando `ESPERA_MAXIMA_NA_FILA_DE_TELA_MS` tira a própria senha e devolve a falha, sem abrir nada. Sob a instância do executor
 * não há fila: lá o navegador não roda (a prova vai à VPS, onde a fila vale).
 */
export async function entrarNaFilaDeTela(o: OpcoesDaFilaDeTela = {}): Promise<VezNaFila> {
  if (naInstancia()) return { ok: true, esperaMs: 0, sair: () => undefined }
  const agora = o.agora ?? Date.now
  const pasta = pastaDaFilaDeTela(o)
  const esperaMaximaMs = o.esperaMaximaMs ?? numeroDoAmbiente('MIKOSHI_FILA_DE_TELA_ESPERA_MS') ?? ESPERA_MAXIMA_NA_FILA_DE_TELA_MS
  const passoMs = o.passoMs ?? numeroDoAmbiente('MIKOSHI_FILA_DE_TELA_PASSO_MS') ?? PASSO_DA_FILA_DE_TELA_MS
  const validadeMs = o.validadeMs ?? VALIDADE_DA_SENHA_DE_TELA_MS
  const assentamentoMs = o.assentamentoMs ?? numeroDoAmbiente('MIKOSHI_FILA_DE_TELA_ASSENTAMENTO_MS') ?? ASSENTAMENTO_DA_FILA_DE_TELA_MS
  const vagas = vagasValidas(o.vagas) ?? vagasValidas(process.env.MIKOSHI_FILA_DE_TELA_VAGAS) ?? VAGAS_DA_FILA_DE_TELA
  const inicio = agora()
  const nome = `${String(inicio).padStart(15, '0')}-${process.pid}-${randomBytes(4).toString('hex')}.json`
  const caminho = join(pasta, nome)
  // Atômica: quem lê a pasta nunca vê uma senha pela metade (o `quem` dela decide quem pode rodar junto).
  const gravarASenha = (): void => {
    const tmp = join(pasta, `.${nome}.tmp`)
    writeFileSync(tmp, JSON.stringify({ pid: process.pid, em: new Date(inicio).toISOString(), quem: o.quem ?? '' }), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, caminho)
  }
  try {
    mkdirSync(pasta, { recursive: true, mode: 0o700 })
    // `mode` do mkdir passa pela umask e não vale para pastas já existentes: a fila é só do dono.
    chmodSync(pasta, 0o700)
    gravarASenha()
  } catch (e) {
    return { ok: false, esperaMs: 0, naFrente: 0, motivo: `não consegui entrar na fila do navegador da VPS (${e instanceof Error ? e.message : String(e)})` }
  }
  senhasDesteProcesso.add(caminho)
  registrarSaidaDoProcesso()
  let saiu = false
  const sair = (): void => {
    if (saiu) return
    saiu = true
    senhasDesteProcesso.delete(caminho)
    try {
      rmSync(caminho, { force: true })
    } catch {
      // o dono morto (ou a validade) a recolhe
    }
  }
  try {
    for (;;) {
      let vivas = senhasVivasDaFila(pasta, agora(), validadeMs)
      let posicao = vivas.indexOf(nome)
      if (ganhaVaga(pasta, vivas, nome, vagas)) {
        // A corrida: a hora (`inicio`) é tirada ANTES do rename da senha. B tira 1000, A tira 1001; A renomeia primeiro, lê a pasta, só vê a si
        // mesmo e pega a vez; B renomeia depois, lê e, como 1000 vem antes de 1001, também se vê na frente: dois navegadores juntos. Por isso só
        // ganha a vez quem continua ganhando vaga numa SEGUNDA leitura, depois de um pequeno assentamento (quem tirou a hora antes já renomeou).
        // Isto encolhe a janela, não a zera: um processo parado por mais que o assentamento entre tirar a hora e renomear ainda passaria.
        await new Promise<void>((r) => setTimeout(r, assentamentoMs))
        o.aoAssentar?.()
        vivas = senhasVivasDaFila(pasta, agora(), validadeMs)
        posicao = vivas.indexOf(nome)
        if (ganhaVaga(pasta, vivas, nome, vagas)) return { ok: true, esperaMs: Math.max(0, agora() - inicio), sair }
      }
      // Alguém a apagou (limpeza da pasta): volta com o MESMO nome, que guarda a ordem de chegada.
      if (posicao === -1) gravarASenha()
      const esperou = agora() - inicio
      if (esperou >= esperaMaximaMs) {
        sair()
        const naFrente = posicao === -1 ? vivas.length : posicao
        return { ok: false, esperaMs: esperou, naFrente, motivo: `a fila do navegador da VPS não andou em ${duracaoCurta(esperaMaximaMs)}; ${naFrente} pedido(s) na frente. Repita a prova daqui a pouco — esta recusa não conta nas tentativas da rodada.` }
      }
      await new Promise<void>((r) => setTimeout(r, Math.min(passoMs, Math.max(1, esperaMaximaMs - esperou))))
    }
  } catch (e) {
    sair()
    throw e
  }
}

export function rodarFilho(node: string, script: string, entrada: string, tetoMs: number): Promise<{ codigo: number | null; estourou: boolean; erro: string }> {
  return new Promise((ok) => {
    let erro = ''
    let estourou = false
    const filho = spawn(node, [script, entrada], { stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32', windowsHide: true })
    filho.stderr?.on('data', (d) => {
      if (erro.length < 4000) erro += String(d)
    })
    const matar = () => {
      estourou = true
      try {
        // O grupo inteiro (o node filho e o que ele lançou); o Chromium sai sozinho quando o pipe do Playwright fecha.
        if (filho.pid && process.platform !== 'win32') process.kill(-filho.pid, 'SIGKILL')
        else filho.kill('SIGKILL')
      } catch {
        // já morreu
      }
    }
    const t = setTimeout(matar, tetoMs)
    filho.on('error', (e) => {
      clearTimeout(t)
      ok({ codigo: null, estourou, erro: String(e.message ?? e) })
    })
    filho.on('close', (codigo) => {
      clearTimeout(t)
      ok({ codigo, estourou, erro })
    })
  })
}

// ------------------------------------------------------------------------------------------------ evidência do review

/**
 * As provas de tela que a Arquiteta já gerou, no formato do pedido do revisor (`provas_de_tela` de `revisar_mudanca`).
 * Cada caminho precisa ser uma pasta `provas/tela-*` DESTA atividade — qualquer outra coisa é listada como recusada, nunca
 * lida (o revisor não vira leitor de arquivo arbitrário por este campo). O texto traz o resumo gravado pela ferramenta e a
 * hora em que foi medido; o revisor pode abrir as fotos na pasta.
 */
export function blocoDeProvasDeTela(pastaDaAtividade: string, caminhos: readonly string[]): string {
  const raiz = resolve(pastaDaAtividade, 'provas')
  const blocos: string[] = []
  for (const [i, c] of caminhos.entries()) {
    const pasta = resolve(pastaDaAtividade, c)
    const rel = relative(raiz, pasta)
    if (rel.startsWith('..') || rel.includes(sep) || !/^tela-/.test(rel)) {
      blocos.push(`${i + 1}. \`${c}\` — recusada: não é uma pasta \`provas/tela-*\` desta atividade.`)
      continue
    }
    let resultado: ResultadoDeTela | null = null
    let resumo = ''
    try {
      resultado = JSON.parse(readFileSync(join(pasta, 'resultado.json'), 'utf8')) as ResultadoDeTela
      resumo = readFileSync(join(pasta, 'resumo.md'), 'utf8')
    } catch {
      // pasta sem resultado: entra como tal
    }
    if (!resultado) {
      blocos.push(`${i + 1}. \`${pasta}\` — sem \`resultado.json\`: a chamada não terminou; não é evidência de nada.`)
      continue
    }
    const quando = horaCurta(new Date(resultado.geradoEm))
    blocos.push(`${i + 1}. medido pela Arquiteta às ${quando} — ${resultado.ok ? 'PASSOU' : 'FALHOU'} — pasta \`${pasta}\` (fotos .png, rede.json, console.txt):\n\`\`\`\n${resumo.slice(0, 3500)}${resumo.length > 3500 ? '\n…(cortado)' : ''}\n\`\`\``)
  }
  return (
    '**Provas de tela, medidas pela Arquiteta** (navegador de verdade, `testar_na_tela`; não é relato do executor): julgue por elas os critérios que falam de tela ou fluxo de usuário, cite o número, e abra as fotos da pasta se precisar ver. Prova que FALHOU é achado, não detalhe.\n\n' +
    blocos.join('\n\n')
  )
}
