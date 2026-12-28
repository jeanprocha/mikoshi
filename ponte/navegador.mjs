#!/usr/bin/env node
/**
 * O navegador da `testar_na_tela` (decisão do Jean, 2026-10-25; docs/REAVALIACAO-CAPACIDADES.md, item 1). Roda como PROCESSO
 * FILHO da Arquiteta (`executarNaTela`, src/main/navegador.ts): um Chromium que trava não prende a sessão dela, e o teto de
 * tempo é daqui (e, por fora, do `kill` do pai).
 *
 * Uso: `node navegador.mjs <pasta-da-prova>/passos.json`. Lê o `passos.json` que o pai gravou, abre o Playwright (headless),
 * faz o login declarado na ficha do projeto (se houver `entrarComo`), roda os passos e grava na pasta da prova: fotos .png,
 * `rede.json`, `console.txt`, `resultado.json` e `resumo.md`. Imprime uma linha de JSON no fim e sai.
 *
 * O que NUNCA acontece aqui:
 *  - a senha passa pelo pai ou por argv: este processo lê o `~/acessos/<apelido>/segredos.env` sozinho, e só as chaves que a
 *    ficha nomeia;
 *  - sai texto sem passar pela máscara de `navegador.bundle.mjs` (a mesma que o teste exercita): cabeçalho, cookie, token, a
 *    senha e o usuário do login;
 *  - o navegador vai para fora da lista de hosts: navegação de página para host não declarado é ABORTADA (`context.route`);
 *  - CAPTCHA nunca é contornado. Se a página de login TEM verificação anti-robô (reCAPTCHA v2/v3, hCaptcha, Turnstile — visível
 *    ou invisível) e o login não entra, o resultado diz `bloqueio: captcha` e para — quem libera é a equipe do sistema (usuário
 *    ou IP de teste sem o desafio), nunca esta ferramenta. Só detecta e relata: sem trocar user agent, sem janela, sem esconder
 *    `navigator.webdriver`, sem esperar nem automatizar o desafio.
 *
 * Playwright vem de `~/mikoshi-ponte/node_modules` (a ponte já o instala). Ver `package.json` da ponte.
 */
import { createRequire } from 'node:module'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  chavesDaConfirmacao,
  chavesDeSegredo,
  placeholdersDaConfirmacao,
  classificarCaptcha,
  detalheDeCaptchaNoLogin,
  diagnosticarEntrada,
  escolherOpcaoDoSelect,
  hostPermitido,
  interpretarAlvo,
  lerSegredosEnv,
  mascararObjeto,
  mascararTexto,
  entreAspasComEspacosMarcados,
  formatarCamposLidos,
  conferePorTextoOuAtributos,
  mascararUrl,
  montarResumo,
  montarTextoPorCamadas,
  resumirEstilo,
  resumirRolagem,
  PROPRIEDADES_DA_MEDICAO,
  mostrarValorDeCampo,
  resumirConsole,
  resumirRede,
  substituirPlaceholders,
  textoConfere,
  corpoDaRespostaParaProva,
  MAX_BYTES_DA_RESPOSTA_NA_TELA,
  MAX_RESPOSTAS_DA_API,
  MAX_TEXTO_LIDO,
  LIMITE_PADRAO_DO_MAPA,
  montarMapaDaTela,
  MAX_JANELAS_INTERNAS,
  MAX_NIVEIS_DE_JANELA_INTERNA,
  caminhoDeJanelaInterna,
  RE_ROTA_DE_SESSAO,
  SELETORES_DE_CAMADA_SOBREPOSTA,
  descreverDocumento,
  documentoConfere,
  fotoDoDocumento,
  lerDoDocumento,
  nomeSeguroDeArquivo,
  resumoDoArquivo,
  tamanhoLegivel,
  MAX_BYTES_DO_ARQUIVO_BAIXADO
} from './navegador.bundle.mjs'
import { lerArquivoBaixado } from './arquivo-baixado.mjs'

const ACESSOS = process.env.AMBIENTE_ACESSOS_DIR || join(homedir(), 'acessos')
/**
 * Tempo que um passo espera o elemento aparecer, antes de dizer que não achou; e quanto a conferência do login espera a entrada.
 * As variáveis existem só para o teste (`testar-navegador`): as páginas dele respondem em milissegundos, e os casos de FALHA esperavam o
 * prazo inteiro (11 casos de login × 20 s eram 260 dos 333 s da bateria). Sem elas, os prazos de sempre — o C7 de verdade é lento.
 */
const ESPERA_DO_PASSO_MS = Number(process.env.NAVEGADOR_ESPERA_DO_PASSO_MS) || 12_000
const ESPERA_DA_ENTRADA_MS = Number(process.env.NAVEGADOR_ESPERA_DA_ENTRADA_MS) || 20_000
/** Depois de clicar/abrir, quanto esperar a rede sossegar (SPA): só um teto, nunca uma exigência. */
const SOSSEGO_MS = 2_000

const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms))
const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase()

/** O passo em palavras, com o valor secreto ainda como `{{senha}}` — é o que vai para o resumo. */
function descrever(p) {
  const alvo = p.alvo ? ` "${p.alvo}"` : ''
  // `pagina`/`arquivo`: o passo olha o arquivo que a tela baixou, não a página.
  const doArquivo = p.pagina !== undefined || p.arquivo !== undefined ? ` — no arquivo baixado${p.arquivo ? ` "${p.arquivo}"` : ''}${p.pagina !== undefined ? `, página ${p.pagina}` : ''}` : ''
  if (doArquivo && ['ler', 'foto', 'conferir', 'esperar'].includes(p.acao)) return `${descrever({ ...p, pagina: undefined, arquivo: undefined })}${doArquivo}`
  switch (p.acao) {
    case 'abrir':
      return `abrir ${p.url}`
    case 'clicar':
      return `clicar em${alvo}`
    case 'digitar':
      return `digitar em${alvo} (${(p.texto ?? '').length} caracteres: ${JSON.stringify((p.texto ?? '').slice(0, 60))})`
    case 'escolher':
      return `escolher ${JSON.stringify(p.opcao ?? '')} em${alvo}`
    case 'teclar':
      return `teclar ${p.tecla}`
    case 'esperar':
      return p.alvo ? `esperar${alvo}` : `esperar ${p.ms ?? 0} ms`
    case 'ler':
      return p.alvo ? `ler${alvo}` : 'ler a tela'
    case 'foto':
      return `foto${p.nome ? ` ${p.nome}` : ''}`
    case 'conferir':
      return `conferir que ${p.ausente ? 'NÃO aparece' : p.exato ? 'é exatamente' : 'aparece'} ${JSON.stringify(p.texto)}${alvo ? ` em${alvo}` : ''}`
    case 'confirmar':
      return `confirmar ${JSON.stringify(p.nome ?? '')} (a confirmação de senha declarada no login)`
    case 'janela':
      return `janela de ${p.largura}${p.altura ? `×${p.altura}` : ''} px`
    case 'medir':
      if (p.alvo && p.semRolagem) return `medir a rolagem horizontal só dentro de${alvo} (exige nenhuma)`
      return p.alvo ? `medir o estilo de${alvo}` : `medir a rolagem horizontal${p.semRolagem ? ' (exige nenhuma)' : ''}`
    case 'mapa':
      return p.alvo ? `mapa de${alvo}` : 'mapa da tela'
    case 'resposta':
      return `ler a resposta da Api em ${JSON.stringify(p.url)}${p.texto ? ` e conferir que contém ${JSON.stringify(p.texto)}` : ''}`
    default:
      return p.acao
  }
}

function localizador(pagina, a) {
  switch (a.tipo) {
    case 'texto':
      return pagina.getByText(a.valor, { exact: a.exato })
    case 'papel':
      return pagina.getByRole(a.papel, a.nome ? { name: a.nome } : {})
    case 'rotulo':
      return pagina.getByLabel(a.valor)
    case 'placeholder':
      return pagina.getByPlaceholder(a.valor)
    default:
      return pagina.locator(a.valor)
  }
}

/** Só o que o usuário VÊ: o localizador recalcula a cada tentativa, então um elemento oculto de mesmo texto não atrapalha. */
const localizadorDe = (pagina, alvo) => {
  const a = interpretarAlvo(alvo)
  if (!a.ok) throw new Error(a.motivo)
  return localizador(pagina, a)
}

/**
 * JANELA INTERNA (iframe do mesmo site). O Ctrl-e (PHP legado) abre a janela do item com `openModal` (`js/modalnew.js`):
 * `<div class="backJanela"><div class="janela"><iframe src="infoProdutoMovimento.php?…"></iframe>…`. Tudo — abas, campos, o texto
 * que a QA precisa provar — fica DENTRO do iframe, e o `getByText` da página só enxerga o documento principal: a QA clicava no
 * produto, a janela abria, e a ferramenta não lia nada nem clicava nas abas (cinco rodadas de QA perdidas). Abrir a URL do iframe
 * sozinho também não serve: ela depende da sessão da nota.
 *
 * Playwright localiza em `Frame` com a mesma API da `Page`, então basta escolher QUAL quadro receber o alvo. A regra é determinística:
 *  1. Janela modal = iframe visível cujo centro, por `document.elementFromPoint`, é o próprio iframe (está por cima de tudo) E que está
 *     dentro de um contêiner sobreposto (`position: fixed`, ou `absolute` com z-index) OU cobre boa parte da janela do navegador.
 *  2. Havendo janela modal, o alvo é procurado NELA primeiro (a mais recente no DOM primeiro; iframe dentro dela, antes dela mesma);
 *     o mesmo alvo no fundo da página está coberto e o clique falharia. Sem achado visível, segue para o documento principal.
 *  3. Sem janela modal (ou sem achado nela): documento principal primeiro; sem achado visível lá, nos iframes visíveis do mesmo site.
 * Dentro de UM quadro, a ambiguidade continua sendo a de sempre (`camadasDosCandidatos` / `escolherCandidato`).
 * Só entra iframe de MESMA ORIGEM do documento principal (`about:blank`/`srcdoc` herdam a do pai), visível e que não seja CAPTCHA:
 * iframe de outro site nunca é lido nem tocado, e o CAPTCHA continua "só detecta, nunca age".
 */
const ehDeCaptcha = (url) => classificarCaptcha({ srcs: [url], globais: [] }).length > 0
const origemDe = (url) => {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u.origin : null
  } catch {
    return null
  }
}
const hostDe = (url) => {
  try {
    return new URL(url).host || url
  } catch {
    return String(url).split(/[?#]/)[0]
  }
}

/** Roda NO NAVEGADOR, no documento que contém o iframe: ele está visível? Está por cima (janela modal)? */
function medirIframeNoNavegador(el) {
  const r = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  // A área de conteúdo (sem a borda de 2 px que o navegador dá a todo iframe) precisa ter tamanho: o pixel de rastreio `width=0 height=0` mede 4×4 por fora.
  const visivel = el.clientWidth >= 5 && el.clientHeight >= 5 && r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0
  if (!visivel) return { visivel: false, modal: false }
  const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el
  const area = innerWidth * innerHeight
  const cobreMuito = area > 0 && r.width * r.height >= area * 0.4
  let sobreposto = false
  for (let a = el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
    const c = getComputedStyle(a)
    if (c.position === 'fixed' || (c.position === 'absolute' && Number.parseInt(c.zIndex, 10) > 0)) {
      sobreposto = true
      break
    }
  }
  return { visivel: true, modal: topo && (sobreposto || cobreMuito) }
}

/**
 * As janelas internas visíveis da página, em árvore (`filhos`), e os iframes visíveis que NÃO são do mesmo site ou são CAPTCHA
 * (`naoLidas`: só ficam para a linha de aviso). Limites: `MAX_JANELAS_INTERNAS` janelas, `MAX_NIVEIS_DE_JANELA_INTERNA` níveis e 25
 * iframes examinados. Nunca lança: iframe que navega no meio da leitura simplesmente some da lista.
 */
async function arvoreDeJanelas(pagina) {
  const raiz = { frame: pagina.mainFrame(), modal: false, filhos: [] }
  const naoLidas = []
  if (raiz.frame.childFrames().length === 0) return { raiz, naoLidas, total: 0 }
  const origem = origemDe(pagina.url())
  let total = 0
  let examinados = 0
  const visitar = async (no, nivel) => {
    if (nivel > MAX_NIVEIS_DE_JANELA_INTERNA) return
    for (const f of no.frame.childFrames()) {
      if (examinados >= 25 || f.isDetached()) continue
      examinados++
      let info
      try {
        const el = await f.frameElement()
        info = await el.evaluate(medirIframeNoNavegador)
      } catch {
        continue
      }
      if (!info.visivel) continue
      const url = f.url()
      const herda = /^about:(blank|srcdoc)$/i.test(url)
      if (ehDeCaptcha(url) || !(herda || (origem && origemDe(url) === origem))) {
        naoLidas.push({ host: hostDe(url), captcha: ehDeCaptcha(url) })
        continue
      }
      if (total >= MAX_JANELAS_INTERNAS) continue
      total++
      const filho = { frame: f, modal: info.modal, filhos: [] }
      no.filhos.push(filho)
      await visitar(filho, nivel + 1)
    }
  }
  await visitar(raiz, 1)
  return { raiz, naoLidas, total }
}

/** A ordem de busca da regra acima: janelas modais (a mais nova primeiro), o próprio quadro, depois as janelas que não são modais. */
function ordemDeBusca(no) {
  const modais = no.filhos.filter((f) => f.modal).reverse()
  const demais = no.filhos.filter((f) => !f.modal)
  return [...modais.flatMap(ordemDeBusca), no, ...demais.flatMap(ordemDeBusca)]
}

/** Os quadros onde procurar um alvo, na ordem da regra; o primeiro é sempre o principal quando a página não tem janela interna. */
async function quadrosDeBusca(pagina) {
  const { raiz } = await arvoreDeJanelas(pagina)
  return ordemDeBusca(raiz).map((no) => ({ quadro: no.frame, janela: no.frame === pagina.mainFrame() ? null : caminhoDeJanelaInterna(no.frame.url()) }))
}

/**
 * Acha o alvo no quadro certo (regra de `JANELA INTERNA`, acima) e devolve o localizador dos VISÍVEIS dele, mais `janela`: o caminho
 * da janela interna onde achou (ou `null`, no documento principal). Sem iframe na página é o caminho antigo, sem custo. Com iframe,
 * olha de novo a cada 200 ms até `prazoMs`, porque a janela abre depois do clique; sem achado, devolve o do documento principal
 * (quem chama espera nele e falha com a mensagem de sempre). `gasto` é o tempo já esperado aqui, para quem espera depois descontar.
 */
async function alvoNaTela(pagina, alvo, prazoMs = 0) {
  const a = interpretarAlvo(alvo)
  if (!a.ok) throw new Error(a.motivo)
  const principal = localizador(pagina, a).filter({ visible: true })
  if (pagina.mainFrame().childFrames().length === 0) return { alvo: principal, janela: null, gasto: 0 }
  const inicio = Date.now()
  for (;;) {
    for (const q of await quadrosDeBusca(pagina)) {
      const loc = q.quadro === pagina.mainFrame() ? principal : localizador(q.quadro, a).filter({ visible: true })
      if ((await loc.count().catch(() => 0)) > 0) return { alvo: loc, janela: q.janela, gasto: Date.now() - inicio }
    }
    if (Date.now() - inicio >= prazoMs) return { alvo: principal, janela: null, gasto: Date.now() - inicio }
    await dormir(200)
  }
}

/** A frase que o resultado do passo traz quando agiu ou leu dentro de uma janela interna (para a QA saber onde clicou). */
const naJanela = (janela) => (janela ? `na janela interna ${janela}` : '')
/** Junta o aviso da janela interna ao detalhe do passo. */
const comJanela = (r, janela) => (janela ? { ...r, detalhe: [naJanela(janela), r.detalhe].filter(Boolean).join(' — ') } : r)

/**
 * 10/11 (6.6 da REIN): "Padaria Pão Quente Teste C7" estava na sugestão do popover E na lista de OS atrás da gaveta. O `.first()`
 * pegava o da lista (vem antes no DOM), coberto pela gaveta: o clique insistiu 12 s e falhou, e o `esperar` anterior passou em 20 ms
 * antes de a sugestão existir. "Visível" para o Playwright é só "tem caixa" — coberto conta como visível. Aqui, cada candidato vira
 * `topo` (recebe o ponteiro no centro), `fora` (centro fora da janela: o clique rola até ele, não dá para saber) ou `coberto`
 * (outro elemento, que não é ele nem parente, recebe o ponteiro), com a descrição de quem cobre.
 */
async function camadasDosCandidatos(alvo) {
  return alvo
    .evaluateAll((els) =>
      els.slice(0, 20).map((el) => {
        const r = el.getBoundingClientRect()
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return { estado: 'fora' }
        const h = document.elementFromPoint(x, y)
        if (!h || el === h || el.contains(h) || h.contains(el)) return { estado: 'topo' }
        // quem cobre: a camada (diálogo, gaveta, popover) se houver, senão o próprio elemento
        const camada = h.closest('[role="dialog"], dialog, [aria-modal="true"], [class*="drawer"], [class*="gaveta"], [class*="modal"], [class*="popover"]') ?? h
        const tid = camada.getAttribute('data-testid')
        const classe = typeof camada.className === 'string' ? camada.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
        const texto = String(camada.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 50)
        return { estado: 'coberto', por: `<${camada.tagName.toLowerCase()}${classe ? ` .${classe}` : ''}${tid ? ` [data-testid=${tid}]` : ''}>${texto ? ` "${texto}"` : ''}` }
      }),
    )
    .catch(() => [])
}

/** O candidato a usar: o primeiro `topo`, senão o primeiro `fora`; `null` quando todos estão cobertos (ou não há nenhum). */
function escolherCandidato(camadas) {
  const i = camadas.findIndex((c) => c.estado === 'topo')
  if (i >= 0) return i
  const j = camadas.findIndex((c) => c.estado === 'fora')
  return j >= 0 ? j : null
}

/**
 * 15/11 (rodada 4 da REIN, item 6c): o preview reinicia (docker sobe um contêiner, a rede da máquina muda) no meio de uma prova de tela, e o
 * Chromium devolve `net::ERR_NETWORK_CHANGED` em dezenas de assets — a QA perdeu a prova e a rodada. É falha de rede transitória, não da tela:
 * o passo que a levanta é repetido UMA vez, depois de uma pausa curta. Qualquer outro erro, e o segundo ERR_NETWORK_CHANGED, passa como sempre.
 */
export async function comNovaTentativaDeRede(executar, { pausaMs = 2000, dormir: pausa = dormir } = {}) {
  try {
    return await executar()
  } catch (e) {
    if (!/ERR_NETWORK_CHANGED/.test(String(e?.message ?? e))) throw e
    await pausa(pausaMs)
    return await executar()
  }
}

/**
 * Roda a lista de passos (já com os placeholders trocados) até o primeiro que falhar. `registrar(i, patch)` atualiza o
 * resultado do passo `i`. Devolve `true` se todos deram certo.
 */
const SEM_ARQUIVO_NA_FRENTE =
  '`pagina` e `arquivo` são do arquivo BAIXADO, e não há nenhum na frente: o passo que baixa (o `abrir` do endereço do PDF, ou o `clicar` no ícone) tem de vir antes, na MESMA chamada, sem outro `abrir`/`clicar`/`digitar` no meio'
/** As ações que mexem na página: depois delas o arquivo baixado sai da frente e `ler`/`conferir`/`foto` voltam a olhar a tela. */
const ACOES_QUE_MEXEM_NA_TELA = ['abrir', 'clicar', 'digitar', 'escolher', 'teclar', 'confirmar']

const comPrazo = (promessa, ms, aoEstourar) => Promise.race([promessa, new Promise((ok) => setTimeout(() => ok(aoEstourar), ms))])

/**
 * 14/12 (DANFE da 22577): a tela entrega um ARQUIVO (PDF, XML, zip). O download é recebido aqui — host conferido, nome saneado, teto
 * de tamanho — e lido (`arquivo-baixado.mjs`). Nunca lança: devolve `{ doc }` ou `{ erro }`, e quem decide falhar o passo é quem recolhe.
 */
async function receberDownload(ctx, download) {
  const indice = ctx.proximoArquivo++
  try {
    const url = download.url()
    // `blob:` e `data:` nascem da própria página (já num host declarado); http de outro host é o mesmo vazamento de uma navegação.
    if (/^https?:/i.test(url)) {
      const h = hostPermitido(url, ctx.hosts)
      if (!h.ok) {
        await download.cancel().catch(() => {})
        ctx.bloqueadas.push(mascararUrl(url, ctx.segredos))
        return { erro: `o arquivo viria de um host fora dos declarados do projeto (${mascararUrl(url, ctx.segredos)})` }
      }
    }
    const nome = String(download.suggestedFilename() || 'arquivo').slice(0, 200)
    const relativo = `arquivos/${nomeSeguroDeArquivo(nome, indice)}`
    mkdirSync(join(ctx.pasta, 'arquivos'), { recursive: true })
    const falha = await comPrazo(download.failure(), Math.max(2000, ctx.restante() - 3000), 'não terminou dentro do tempo da prova')
    if (falha) return { erro: `o download de "${nome}" falhou (${falha})` }
    await download.saveAs(join(ctx.pasta, relativo))
    const bytes = statSync(join(ctx.pasta, relativo)).size
    if (bytes > MAX_BYTES_DO_ARQUIVO_BAIXADO) {
      rmSync(join(ctx.pasta, relativo), { force: true })
      return { erro: `"${nome}" tem ${tamanhoLegivel(bytes)}; o teto de um arquivo baixado na prova é ${tamanhoLegivel(MAX_BYTES_DO_ARQUIVO_BAIXADO)}` }
    }
    const doc = await lerArquivoBaixado({ pasta: ctx.pasta, arquivoRelativo: relativo, nome, indice, segredos: ctx.segredos, ms: Math.max(3000, Math.min(25_000, ctx.restante() - 2000)) })
    return { doc }
  } catch (e) {
    return { erro: `não consegui guardar o arquivo baixado (${String(e?.message ?? e).split('\n')[0].slice(0, 200)})` }
  }
}

/**
 * Espera os downloads em curso e põe o último NA FRENTE (`ctx.documento`): dali em diante `ler`, `conferir` e `foto` olham o arquivo,
 * até um passo mexer na tela de novo. `esperado`: o passo só baixa (o `abrir` que virou download) — sem arquivo, é falha.
 */
async function recolherDownloads(ctx, { esperado = false } = {}) {
  if (esperado) {
    const fim = Date.now() + Math.min(8000, ctx.restante())
    while (!ctx.baixando.length && Date.now() < fim) await dormir(100)
    if (!ctx.baixando.length) throw new Error('o endereço começou um download, mas o arquivo não chegou')
  }
  if (!ctx.baixando.length) return null
  let ultimo = null
  for (const r of await Promise.all(ctx.baixando.splice(0))) {
    if (r.erro) throw new Error(mascararTexto(r.erro, ctx.segredos))
    ctx.arquivos.push(r.doc)
    for (const parte of r.doc.partes) for (const f of parte.fotos ?? []) if (!ctx.fotos.includes(f)) ctx.fotos.push(f)
    ctx.documento = r.doc
    ultimo = r.doc
  }
  return ultimo
}

/**
 * O clique que baixa: o Playwright devolve o `click` antes de o navegador pedir o endereço, e o arquivo chegava DEPOIS de o passo
 * seguinte já ter olhado a tela (medido em 15/12: `clicar` no link do PDF e `conferir` logo depois leu a página). Dá até 300 ms
 * para uma navegação de página (ou um download de blob) nascer do clique; se nasceu, espera o pedido terminar — é o servidor
 * montando o PDF — e uma folga curta para o evento de download entrar na fila. Clique que não navega custa só os 300 ms.
 */
async function esperarOQueOCliqueDisparou(ctx, vistasAntes) {
  const nasce = Date.now() + Math.min(300, ctx.restante())
  while (ctx.navegacoesVistas === vistasAntes && !ctx.baixando.length && Date.now() < nasce) await dormir(25)
  if (ctx.navegacoesVistas === vistasAntes) return
  const fim = Date.now() + Math.min(15_000, ctx.restante())
  while (ctx.navegacoes.size && !ctx.baixando.length && Date.now() < fim) await dormir(50)
  if (!ctx.baixando.length) await dormir(150)
}

async function rodarOsPassos(ctx, lista) {
  for (const item of lista) {
    const { passo, indice } = item
    const inicio = Date.now()
    if (ctx.restante() <= 0) {
      ctx.registrar(indice, { estado: 'falhou', detalhe: 'o teto de tempo da chamada acabou', ms: 0 })
      ctx.bloqueio ??= 'teto'
      return false
    }
    try {
      if (passo.acao !== 'abrir') await exigirHostPermitido(ctx)
      await ctx.antesDoPasso?.(item)
      // Download que chegou depois do passo que o disparou (PDF que o servidor demora a montar): entra na frente antes deste passo.
      await recolherDownloads(ctx)
      if (ACOES_QUE_MEXEM_NA_TELA.includes(passo.acao)) ctx.documento = null
      const vistasAntes = ctx.navegacoesVistas
      const extra = { ...(await comNovaTentativaDeRede(() => executarPasso(ctx, passo), { pausaMs: ctx.pausaDaRedeMs })) }
      if (passo.acao === 'clicar' || passo.acao === 'teclar') await esperarOQueOCliqueDisparou(ctx, vistasAntes)
      // O passo disparou um download (o ícone da DANFE, o exportar): o detalhe diz o que veio e como ler.
      const baixado = await recolherDownloads(ctx)
      if (baixado) extra.detalhe = [extra.detalhe, mascararTexto(descreverDocumento(baixado), ctx.segredos)].filter(Boolean).join(' — ')
      await exigirHostPermitido(ctx)
      ctx.registrar(indice, { estado: 'ok', ...extra, ms: Date.now() - inicio })
      await ctx.depoisDoPasso?.(item)
    } catch (e) {
      if (ctx.encerrado) {
        ctx.registrar(indice, { estado: 'falhou', detalhe: 'o teto de tempo da chamada acabou no meio deste passo', ms: Date.now() - inicio })
        ctx.bloqueio ??= 'teto'
        return false
      }
      let motivo = traduzir(e, passo, ctx)
      // 08/11 (6.4 da REIN): "não achei visível a tempo" era a tradução de QUALQUER espera estourada — o "Criar OS" estava na tela,
      // DESABILITADO (faltava o Logradouro), e a QA tentou outros textos às cegas 4 vezes. Agora o passo que falha diz o que achou.
      if (passo.alvo && ['clicar', 'digitar', 'escolher'].includes(passo.acao) && /visível a tempo|intercepts pointer events/.test(motivo)) {
        const pagina = ctx.atual()
        const d = pagina ? await diagnosticarAlvo(pagina, passo.alvo, passo.acao) : null
        if (d) motivo = mascararTexto(d, ctx.segredos)
        const naTela = pagina ? await oQueHaNaTela(pagina) : ''
        if (naTela) motivo += ` — ${mascararTexto(naTela, ctx.segredos)}`
      }
      let foto
      try {
        foto = await tirarFoto(ctx, `falha-${item.fase}-${item.n}`)
      } catch {
        foto = undefined
      }
      ctx.registrar(indice, { estado: 'falhou', detalhe: `${motivo}${foto ? ` (foto: ${foto})` : ''}`, ms: Date.now() - inicio })
      return false
    }
  }
  return true
}

/**
 * A página está num host da lista? O redirecionamento não passa pelo `route` do Playwright, então a defesa é conferir a URL em
 * que ela PAROU: antes e depois de cada passo. Fora da lista, a página é largada (about:blank) — o conteúdo de um host não
 * declarado nunca chega a `ler`, `conferir` ou `foto` — e o passo falha com o motivo.
 */
async function exigirHostPermitido(ctx) {
  const pagina = ctx.atual()
  if (!pagina) return
  const url = pagina.url()
  if (!/^https?:/i.test(url)) return
  if (hostPermitido(url, ctx.hosts).ok) return
  ctx.bloqueadas.push(mascararUrl(url, ctx.segredos))
  await pagina.goto('about:blank').catch(() => {})
  throw new Error(`navegação recusada: a página foi parar num host fora dos declarados do projeto (${mascararUrl(url, ctx.segredos)})`)
}

/**
 * 08/11: por que o alvo de um passo não pôde ser usado. AUSENTE (nada casa), OCULTO (casa, mas nada visível), DESABILITADO (visível e
 * desligado: o sistema não deixa agora — quase sempre falta preencher algo; NÃO é seletor errado) ou visível e habilitado (outro
 * elemento por cima, ou a página mudou no meio). `null` quando nem a leitura deu certo.
 */
async function diagnosticarAlvo(pagina, alvoTexto, acao) {
  try {
    const a = interpretarAlvo(alvoTexto)
    if (!a.ok) return null
    // Com janela interna aberta, o alvo ausente do documento principal pode estar nela: diagnostica no quadro que a regra escolheria.
    let todos = localizador(pagina, a)
    let onde = ''
    if (pagina.mainFrame().childFrames().length > 0) {
      for (const q of await quadrosDeBusca(pagina)) {
        const loc = q.quadro === pagina.mainFrame() ? todos : localizador(q.quadro, a)
        if ((await loc.filter({ visible: true }).count().catch(() => 0)) > 0) {
          todos = loc
          onde = q.janela ? ` (na janela interna ${q.janela})` : ''
          break
        }
      }
    }
    const n = await todos.count()
    const rotulo = JSON.stringify(alvoTexto) + onde
    if (n === 0) return `${rotulo} não está na tela agora (nada casa com esse texto/rótulo)`
    const vis = todos.filter({ visible: true })
    if ((await vis.count()) === 0) return `${rotulo} existe na página (${n}×), mas está OCULTO agora — a tela ainda não chegou ao ponto em que ele aparece`
    const el = vis.first()
    const desabilitado = await el
      .evaluate((x) => x.disabled === true || x.getAttribute('aria-disabled') === 'true' || !!x.closest('fieldset[disabled]'))
      .catch(() => false)
    // 13/12 (frete da 22650): campo somente leitura aceita foco mas não edição; a frase genérica de "outro elemento por cima" enganava.
    const somenteLeitura = acao === 'clicar' ? false : await el.evaluate((x) => x.readOnly === true || x.getAttribute('aria-readonly') === 'true').catch(() => false)
    if (somenteLeitura) return `achei ${rotulo} na tela, mas o campo é SOMENTE LEITURA (readonly): o usuário também não consegue editá-lo. Não é seletor errado nem elemento por cima — o valor vem do sistema (cálculo ou outra tela); leia-o com \`ler\` em vez de digitar, ou prove o critério por outro caminho`
    if (desabilitado) return `achei ${rotulo} na tela, mas ele está DESABILITADO: o sistema não deixa usar agora (em geral falta preencher um campo obrigatório ou escolher algo antes). Não é seletor errado — preencha o que falta antes deste passo`
    // 10/11 (6.6): a frase genérica escondia o "intercepts pointer events" do Playwright. Diga quem cobre.
    const camadas = await camadasDosCandidatos(vis)
    if (camadas.length && camadas.every((c) => c.estado === 'coberto')) {
      const nVis = await vis.count()
      return `achei ${rotulo} visível (${nVis}×), mas COBERTO por outra camada: ${camadas[0].por}. O texto que a pessoa vê na frente não é esse — use um alvo que só a camada da frente tem (css=… dentro dela, ou papel=button:…), ou feche a camada antes`
    }
    return `achei ${rotulo} visível e habilitado, mas a ação não pegou a tempo (outro elemento por cima dele, ou a tela mudou no meio)`
  } catch {
    return null
  }
}

/**
 * 08/11: os botões e campos visíveis agora (até 25 de cada), com os desabilitados e os vazios marcados — para a QA acertar na próxima.
 * 13/12: também links e elementos clicáveis (`a[href]`, `[onclick]`, linhas de tabela clicáveis) com um seletor curto (id ou classe) que a QA
 * pode usar em `css=`. No Ctrl-e o seletor de cliente é um link numa lista (`.clSelecionarCadgeral`) e a falha nunca o mostrava; e os
 * inputs do menu ocupavam as 25 vagas. O conteúdo da tela vem ANTES do menu (nav, header, aside, [role=navigation], #menu, .menu,
 * .navbar…): o que está dentro de um deles só entra com as vagas que sobrarem.
 */
async function oQueHaNaTela(pagina) {
  try {
    const t = await pagina.evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect()
        const st = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'
      }
      const limpo = (x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
      const noMenu = (el) => !!el.closest('nav, header, aside, [role="navigation"], [role="menubar"], #menu, .menu, .navbar, .nav, .sidebar')
      // Conteúdo primeiro, menu depois; dentro de cada grupo, a ordem do documento.
      const conteudoPrimeiro = (itens) => [...itens.filter((i) => !i.menu), ...itens.filter((i) => i.menu)].map((i) => i.texto)
      const botoes = [...document.querySelectorAll('button, [role="button"], input[type="submit"]')]
        .filter(vis)
        .map((el) => {
          const nome = limpo(el.getAttribute('aria-label') || el.innerText || el.value)
          if (!nome) return null
          const off = el.disabled || el.getAttribute('aria-disabled') === 'true'
          const tid = el.getAttribute('data-testid')
          return { menu: noMenu(el), texto: `"${nome}"${off ? ' (DESABILITADO)' : ''}${tid ? ` [data-testid=${tid}]` : ''}` }
        })
        .filter(Boolean)
      const campos = [...document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]), select, textarea')]
        .filter(vis)
        .map((el) => {
          const porId = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null
          const nome = limpo(porId?.innerText || el.closest('label')?.innerText || el.getAttribute('aria-label') || el.placeholder || el.name)
          if (!nome) return null
          const vazio = el.type !== 'password' && el.tagName !== 'SELECT' && !el.value
          return { menu: noMenu(el), texto: `"${nome}"${vazio ? ' (vazio)' : ''}${el.disabled ? ' (DESABILITADO)' : ''}${el.readOnly ? ' (SOMENTE LEITURA)' : ''}` }
        })
        .filter(Boolean)
      // Seletor curto: #id, senão tag.classe, senão a tag.
      const seletorCurto = (el) => {
        const tag = el.tagName.toLowerCase()
        if (el.id && !/\d{3,}/.test(el.id)) return `#${CSS.escape(el.id)}`
        const classe = [...el.classList].find((c) => c.length > 2 && !/\d{3,}/.test(c))
        return classe ? `${tag}.${CSS.escape(classe)}` : tag
      }
      const clicaveis = [...document.querySelectorAll('a[href], [onclick], tr[data-href], [role="link"], [role="option"], tr[class*="tab"]')]
        .filter(vis)
        .filter((el) => !el.matches('button, [role="button"], input'))
        .map((el) => {
          const nome = limpo(el.getAttribute('aria-label') || el.innerText || el.title)
          if (!nome) return null
          const href = el.getAttribute('href')
          if (href && /^(#|javascript:)/i.test(href) && !el.id && !el.classList.length && !el.hasAttribute('onclick')) return null
          return { menu: noMenu(el), texto: `"${nome}" [css=${seletorCurto(el)}]` }
        })
        .filter(Boolean)
      return {
        botoes: [...new Set(conteudoPrimeiro(botoes))].slice(0, 25),
        campos: [...new Set(conteudoPrimeiro(campos))].slice(0, 25),
        clicaveis: [...new Set(conteudoPrimeiro(clicaveis))].slice(0, 25)
      }
    })
    const partes = []
    if (t.botoes.length) partes.push(`botões na tela: ${t.botoes.join(', ')}`)
    if (t.campos.length) partes.push(`campos: ${t.campos.join(', ')}`)
    if (t.clicaveis.length) partes.push(`links e itens clicáveis (use css=…): ${t.clicaveis.join(', ')}`)
    return partes.join('; ')
  } catch {
    return ''
  }
}

/**
 * 12/11 (7.6b da REIN, rodada 2 da QA): o Salvar "não fez nada" — o erro da Razão social estava no campo, FORA da vista, e o
 * trecho de 300 caracteres do `conferir` mostrava só o topo da página. A QA reprovou o C1 sem saber por quê e a rodada se perdeu.
 * Aqui: as mensagens de validação da página inteira (`role="alert"`, campos com `aria-invalid="true"` e o texto que os descreve),
 * cada uma dizendo se está na vista ou fora dela. Vazio quando não há nenhuma.
 */
async function errosDeValidacao(pagina) {
  try {
    const achados = await pagina.evaluate(() => {
      const limpo = (x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
      const existe = (el) => {
        const st = getComputedStyle(el)
        return st.display !== 'none' && st.visibility !== 'hidden' && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0)
      }
      const naVista = (el) => {
        const r = el.getBoundingClientRect()
        return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
      }
      const rotuloDe = (campo) => {
        const porId = campo.id ? document.querySelector(`label[for="${CSS.escape(campo.id)}"]`) : null
        return limpo(porId?.innerText || campo.closest('label')?.innerText || campo.getAttribute('aria-label') || campo.placeholder || campo.name)
      }
      const vistos = new Set()
      const lista = []
      for (const campo of document.querySelectorAll('[aria-invalid="true"]')) {
        if (!existe(campo)) continue
        const ids = (campo.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)
        const descritos = ids.map((id) => document.getElementById(id)).filter(Boolean)
        const perto = campo.closest('label, div, fieldset')?.querySelector('[role="alert"]')
        const msgs = [...descritos, ...(perto ? [perto] : [])]
        msgs.forEach((m) => vistos.add(m))
        const msg = limpo(msgs.map((m) => m.innerText).join(' '))
        lista.push(`${JSON.stringify(rotuloDe(campo) || 'campo')}${msg ? `: ${JSON.stringify(msg)}` : ''} (${naVista(campo) ? 'na vista' : 'FORA DA VISTA — role a tela'})`)
      }
      for (const alerta of document.querySelectorAll('[role="alert"]')) {
        if (vistos.has(alerta) || !existe(alerta)) continue
        const msg = limpo(alerta.innerText)
        if (msg) lista.push(`${JSON.stringify(msg)} (${naVista(alerta) ? 'na vista' : 'FORA DA VISTA — role a tela'})`)
      }
      return lista.slice(0, 10)
    })
    return achados.length ? `erros de validação na página: ${achados.join('; ')}` : ''
  } catch {
    return ''
  }
}

/** Erro do Playwright (inglês, comprido, com log de chamada) vira uma frase que diz o que corrigir. */
function traduzir(e, passo, ctx) {
  const msg = String(e?.message ?? e)
  const alvo = passo.alvo ? ` "${passo.alvo}"` : ''
  if (msg.startsWith('navegação recusada')) return msg
  if (ctx.bloqueadas.length && /ERR_BLOCKED_BY_CLIENT/.test(msg)) return `navegação recusada: o host não está entre os declarados do projeto (${ctx.bloqueadas.at(-1)})`
  if (e?.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(msg)) {
    if (passo.acao === 'abrir') return `a página não carregou a tempo (${passo.url})`
    return `não achei${alvo || ' o elemento'} visível a tempo — confira o texto/rótulo exato ou use papel=, rotulo=, css=`
  }
  // `escolher` devolve a lista das opções (até 20) quando a opção não casa: cortar em 240 esconderia justamente o que ela veio dizer.
  return msg.split('\n')[0].slice(0, passo.acao === 'escolher' ? 1200 : passo.acao === 'confirmar' ? 700 : 240)
}

async function sossegar(pagina) {
  await pagina.waitForLoadState('domcontentloaded', { timeout: 3000 }).catch(() => {})
  await pagina.waitForLoadState('networkidle', { timeout: SOSSEGO_MS }).catch(() => {})
}

async function tirarFoto(ctx, nome) {
  const pagina = ctx.atual()
  if (!pagina) throw new Error('sem página aberta')
  let arquivo = `${nome}.png`
  for (let i = 2; ctx.fotos.includes(arquivo); i++) arquivo = `${nome}-${i}.png`
  await pagina.screenshot({ path: join(ctx.pasta, arquivo), fullPage: true, animations: 'disabled', timeout: 10_000 })
  ctx.fotos.push(arquivo)
  return arquivo
}

/**
 * O texto visível de uma região (ou da página), para `ler` e `conferir`. Campo de senha nunca é lido. `ehCampo` diz que o texto
 * é o VALOR de um INPUT/TEXTAREA (sem normalizar em lugar nenhum): `ler` o mostra exato e `conferir exato` o compara inteiro.
 */
async function lerDe(pagina, alvo, oculto = false) {
  if (!alvo) return lerATelaPorCamadas(pagina)
  // `oculto: true` (13/12): `input type="hidden"` (finalidade_emissao, codfornec…) nunca é visível; sem o filtro o passo lê o valor mesmo assim.
  // Oculto não passa pela escolha de quadro por visibilidade: o `hidden` fica no documento onde está o formulário, e o procuramos nos
  // quadros na ordem da regra (a janela interna primeiro) pela presença, não pela visibilidade.
  let loc
  let janela = null
  // O que `alvoNaTela` já esperou sai do prazo do `waitFor` abaixo: sem isso, alvo ausente em página com iframe custaria o prazo duas vezes.
  let gasto = 0
  if (oculto) {
    loc = localizadorDe(pagina, alvo).first()
    if (pagina.mainFrame().childFrames().length > 0 && (await localizadorDe(pagina, alvo).count().catch(() => 0)) === 0) {
      const a = interpretarAlvo(alvo)
      for (const q of await quadrosDeBusca(pagina)) {
        if ((await localizador(q.quadro, a).count().catch(() => 0)) > 0) {
          loc = localizador(q.quadro, a).first()
          janela = q.janela
          break
        }
      }
    }
  } else {
    const r = await alvoNaTela(pagina, alvo, 5000)
    loc = r.alvo.first()
    janela = r.janela
    gasto = r.gasto
  }
  await loc.waitFor({ state: 'attached', timeout: Math.max(250, 5000 - gasto) })
  const lido = await loc.evaluate((el) => {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      return el.type === 'password' ? { texto: '(campo de senha: valor não lido)', ehCampo: false } : { texto: el.value, ehCampo: true }
    }
    return { texto: el.innerText, ehCampo: false }
  })
  return { ...lido, janela }
}

/** O texto de cada janela interna visível (a de cima primeiro) e os iframes que não se leem. Nunca lança. */
async function lerJanelasInternas(pagina) {
  const vazio = { janelas: [], naoLidas: [] }
  if (pagina.mainFrame().childFrames().length === 0) return vazio
  try {
    const { raiz, naoLidas } = await arvoreDeJanelas(pagina)
    const janelas = []
    for (const no of ordemDeBusca(raiz)) {
      if (no.frame === pagina.mainFrame()) continue
      const texto = await no.frame.locator('body').evaluate((b) => b.innerText ?? '').catch(() => '')
      janelas.push({ url: no.frame.url(), texto })
    }
    return { janelas, naoLidas }
  } catch {
    return vazio
  }
}

/**
 * D3 (PENDENCIAS-V2, rodada 0 da REIN, 28/10): `ler a tela` devolvia `document.body.innerText` cortado em 3.000 caracteres, e a
 * página da OS começa pelo menu e pela lista de 40 OS — a doca com a linha nova ficava fora, e a QA concluiu que "a doca não
 * aparece". Agora o texto vem por camadas, nesta ordem: o que está SOBREPOSTO (diálogos, docas, painéis: os seletores de
 * `SELETORES_DE_CAMADA_SOBREPOSTA` mais o maior elemento `position: fixed|absolute` com z-index alto), depois o `main`, depois o
 * resto do body. A coleta é um `evaluate` só (tudo `innerText`, que já respeita `text-transform` e o que está oculto); quem
 * ordena e tira o repetido é `montarTextoPorCamadas`, do bundle (pura, testada sem navegador).
 */
async function lerATelaPorCamadas(pagina) {
  const body = pagina.locator('body')
  await body.waitFor({ state: 'attached', timeout: 5000 })
  const partes = await body.evaluate((el, seletores) => {
    const visivel = (n) => {
      if (!(n instanceof HTMLElement)) return false
      const r = n.getBoundingClientRect()
      const cs = getComputedStyle(n)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'
    }
    const nos = []
    for (const s of seletores) for (const n of el.querySelectorAll(s)) if (visivel(n) && !nos.includes(n)) nos.push(n)
    // O maior elemento fixo/absoluto com z-index alto (uma doca sem classe conhecida): só um, o de maior área.
    let maior = null
    let area = 0
    for (const n of el.querySelectorAll('body *')) {
      if (!visivel(n)) continue
      const cs = getComputedStyle(n)
      if (cs.position !== 'fixed' && cs.position !== 'absolute') continue
      const z = Number.parseInt(cs.zIndex, 10)
      if (!Number.isFinite(z) || z < 10) continue
      const r = n.getBoundingClientRect()
      const a = r.width * r.height
      // Área até 90% da janela: o que cobre tudo é o fundo do modal, não o painel.
      if (a > area && a < window.innerWidth * window.innerHeight * 0.9 && (n.innerText ?? '').trim()) {
        maior = n
        area = a
      }
    }
    if (maior && !nos.includes(maior)) nos.push(maior)
    const semAninhados = nos.filter((n) => !nos.some((o) => o !== n && o.contains(n)))
    semAninhados.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    const principal = el.querySelector('main')
    return {
      camada: semAninhados.map((n) => n.innerText ?? ''),
      principal: principal && visivel(principal) ? principal.innerText ?? '' : '',
      resto: el.innerText ?? ''
    }
  }, [...SELETORES_DE_CAMADA_SOBREPOSTA])
  // A janela interna (iframe do mesmo site) não está no `innerText` do documento: lê-se cada uma à parte (ver `JANELA INTERNA`).
  const { janelas, naoLidas } = await lerJanelasInternas(pagina)
  const montado = montarTextoPorCamadas({ ...partes, janelas, naoLidas })
  return { texto: montado.texto, ehCampo: false, camada: montado.camadaCaracteres, janelas: montado.janelas, janelasLidas: janelas }
}
const textoDe = async (pagina, alvo) => (await lerDe(pagina, alvo)).texto

/**
 * O passo `mapa` (28/12/2026): 16% a 30% das provas falhavam com alvo que não existe ou está oculto, porque o agente montava os passos às cegas.
 * Roda NO NAVEGADOR (não usa nada de fora): os elementos VISÍVEIS com que se interage dentro de `raiz` (ou do documento), o conteúdo antes do
 * menu (senão 40 links de navegação tomam a vaga do formulário). `itens[i]` descreve `els[i]`. Valor de senha nunca sai daqui, e `hidden`
 * nem entra; `href`, cookie e armazenamento também não são lidos.
 */
function mapearNoNavegador(raiz) {
  const SELETOR = 'input, select, textarea, button, a, summary, [onclick], [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=radio], [role=switch], [role=combobox]'
  const limpo = (x, n = 60) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  // A mesma noção de "visível" dos outros passos (tem caixa e não está `visibility: hidden`): o que o mapa lista o alvo acha.
  const visivel = (el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
  }
  const textoSemCampos = (no) => {
    const copia = no.cloneNode(true)
    for (const c of copia.querySelectorAll('input, select, textarea, script, style')) c.remove()
    return limpo(copia.textContent)
  }
  const base = raiz ?? document.body
  if (!base) return { itens: [], els: [] }
  const todos = [...(base.matches(SELETOR) ? [base] : []), ...base.querySelectorAll(SELETOR)]
  const usaveis = todos.filter((el) => {
    if (el.tagName === 'INPUT' && el.type === 'hidden') return false
    if (el === document.body || el.tagName === 'FORM') return false
    // Um contêiner com `onclick` que só embrulha outros controles não é o alvo: os de dentro são.
    if (!el.matches('input, select, textarea, button, a') && el.querySelector('input, select, textarea, button, a')) return false
    return visivel(el)
  })
  const noMenu = (el) => !!el.closest('nav, header, aside, [role=navigation], [role=menu], [role=menubar]')
  const ordenados = [...usaveis.filter((el) => !noMenu(el)), ...usaveis.filter(noMenu)]
  const itens = ordenados.map((el) => {
    const tag = el.tagName
    const tipoDoInput = tag === 'INPUT' ? String(el.type || 'text').toLowerCase() : ''
    const autocompletar = String(el.getAttribute('autocomplete') ?? '')
    // Olho de "mostrar senha" troca o type para text: o `autocomplete` continua dizendo que é senha.
    const senha = tipoDoInput === 'password' || /(current|new)-password/.test(autocompletar)
    const ehBotaoDeInput = ['submit', 'button', 'reset', 'image'].includes(tipoDoInput)
    const ehCampo = tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && !ehBotaoDeInput)
    const papel = el.getAttribute('role')
    let tipo
    if (senha) tipo = 'campo de senha'
    else if (tag === 'SELECT') tipo = 'select'
    else if (tag === 'TEXTAREA') tipo = 'textarea'
    else if (ehBotaoDeInput || tag === 'BUTTON' || papel === 'button') tipo = 'botão'
    else if (tipoDoInput === 'checkbox' || papel === 'checkbox' || papel === 'switch') tipo = 'caixa de seleção'
    else if (tipoDoInput === 'radio' || papel === 'radio') tipo = 'opção (radio)'
    else if (tipoDoInput === 'number') tipo = 'campo de número'
    else if (['date', 'datetime-local', 'month', 'week', 'time'].includes(tipoDoInput)) tipo = 'campo de data'
    else if (tipoDoInput === 'file') tipo = 'campo de arquivo'
    else if (tag === 'INPUT') tipo = 'campo de texto'
    else if (tag === 'A' || papel === 'link') tipo = 'link'
    else if (papel === 'tab') tipo = 'aba'
    else tipo = 'clicável'
    const porIds = String(el.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => (id ? document.getElementById(id)?.textContent ?? '' : '')).join(' ')
    const rotulo = ehCampo ? limpo(el.getAttribute('aria-label') || porIds) || (el.labels?.[0] ? textoSemCampos(el.labels[0]) : '') : ''
    // `textContent`, não `innerText`: `texto-exato=` compara o texto do DOM, sem o `text-transform` do CSS.
    const texto = ehBotaoDeInput ? limpo(el.value) : ehCampo ? '' : textoSemCampos(el)
    const nomeAcessivel = limpo(el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt'))
    const item = { tipo, ehCampo, rotulo, texto, nomeAcessivel, name: limpo(el.getAttribute('name')), id: limpo(el.id, 80), testid: limpo(el.getAttribute('data-testid'), 80) }
    if (ehCampo) {
      item.placeholder = limpo(el.getAttribute('placeholder'))
      item.desabilitado = !!el.disabled
      item.somenteLeitura = !!el.readOnly
      if (tag === 'SELECT') {
        const opcoes = [...el.options].map((o) => limpo(o.textContent, 40))
        item.escolhida = [...el.selectedOptions].map((o) => limpo(o.textContent, 40)).join(', ')
        item.opcoes = opcoes.slice(0, 8)
        item.maisOpcoes = Math.max(0, opcoes.length - 8)
      } else if (tipoDoInput === 'checkbox' || tipoDoInput === 'radio') item.marcado = el.checked
      else if (!senha && tipoDoInput !== 'file') item.valor = limpo(el.value)
    } else item.desabilitado = !!el.disabled || el.getAttribute('aria-disabled') === 'true'
    // O último recurso do alvo: o caminho CSS até o elemento, quando nem texto, rótulo, id ou name o separam dos outros.
    const passos = []
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.id && document.querySelectorAll(`#${CSS.escape(n.id)}`).length === 1) {
        passos.unshift(`#${CSS.escape(n.id)}`)
        break
      }
      const irmaos = n.parentElement ? [...n.parentElement.children].filter((x) => x.tagName === n.tagName) : [n]
      passos.unshift(irmaos.length > 1 ? `${n.tagName.toLowerCase()}:nth-of-type(${irmaos.indexOf(n) + 1})` : n.tagName.toLowerCase())
    }
    item.caminho = passos[0]?.startsWith('#') ? passos.join(' > ') : ['body', ...passos].join(' > ')
    return item
  })
  return { itens, els: ordenados }
}

/** `css=[attr=valor]`, com aspas só quando o valor não é um identificador simples (`a[0]`, espaço). */
const porAtributo = (atributo, valor) => `css=[${atributo}=${/^[A-Za-z_][\w-]*$/.test(valor) ? valor : JSON.stringify(valor)}]`

/** Os alvos possíveis de um elemento do mapa, do mais estável e legível ao mais frágil. */
function candidatosDeAlvo(item) {
  const lista = []
  if (item.rotulo) lista.push(`rotulo=${item.rotulo}`)
  if (item.texto) lista.push(`texto-exato=${item.texto}`)
  if (item.placeholder) lista.push(`placeholder=${item.placeholder}`)
  if (item.id) lista.push(/^[A-Za-z_][\w-]*$/.test(item.id) ? `css=#${item.id}` : porAtributo('id', item.id))
  if (item.name) lista.push(porAtributo('name', item.name))
  if (item.testid) lista.push(porAtributo('data-testid', item.testid))
  return lista.filter((a) => a.length <= 300 && !a.includes('{{'))
}

/**
 * O alvo leva a ESTE elemento? Confere pelo mesmo caminho dos outros passos (`interpretarAlvo` + a ordem dos quadros), em vez de imitar no
 * navegador as regras do Playwright: o primeiro quadro com achado visível tem de ser o dele, e nele só pode haver um.
 */
async function alvoServe(quadros, quadro, alvo, els, indice) {
  const a = interpretarAlvo(alvo)
  if (!a.ok) return false
  for (const q of quadros) {
    const loc = localizador(q.quadro, a).filter({ visible: true })
    const n = await loc.count().catch(() => 0)
    if (q.quadro !== quadro) {
      if (n > 0) return false
      continue
    }
    if (n !== 1) return false
    return loc.evaluate((achado, [lista, i]) => lista[i] === achado || lista[i].contains(achado), [els, indice]).catch(() => false)
  }
  return false
}

const linhaDoMapa = (i) => {
  const partes = [i.tipo, JSON.stringify(i.rotulo || i.texto || i.nomeAcessivel || i.placeholder || i.name || i.id || '')]
  if (i.name) partes.push(`name=${i.name}`)
  if (i.id) partes.push(`id=${i.id}`)
  if (i.valor !== undefined) partes.push(`valor=${JSON.stringify(i.valor)}`)
  if (i.marcado !== undefined) partes.push(i.marcado ? 'marcado' : 'desmarcado')
  if (i.escolhida !== undefined) partes.push(`escolhida=${JSON.stringify(i.escolhida)} opções=[${i.opcoes.map((o) => JSON.stringify(o)).join(', ')}${i.maisOpcoes ? `, +${i.maisOpcoes}` : ''}]`)
  if (i.placeholder) partes.push(`placeholder=${JSON.stringify(i.placeholder)}`)
  if (i.desabilitado) partes.push('(desabilitado)')
  if (i.somenteLeitura) partes.push('(só leitura)')
  return partes.join(' ')
}

/** O passo `mapa`: os mesmos quadros que os outros passos leem (janela modal primeiro), ou só a região do `alvo`. Não toca na página. */
async function mapearATela(ctx, pagina, p, prazoMs) {
  const limite = p.limite ?? LIMITE_PADRAO_DO_MAPA
  const quadros = await quadrosDeBusca(pagina)
  let regiao = null
  if (p.alvo) {
    const { alvo, gasto } = await alvoNaTela(pagina, p.alvo, prazoMs)
    await alvo.first().waitFor({ state: 'attached', timeout: Math.max(250, prazoMs - gasto) })
    const i = escolherCandidato(await camadasDosCandidatos(alvo)) ?? 0
    const elemento = await alvo.nth(i).elementHandle()
    regiao = { elemento, quadro: await elemento.ownerFrame() }
  }
  // A região pode embrulhar a janela interna (o `div.janela` do Ctrl-e): o iframe de dentro dela entra inteiro.
  const dentroDaRegiao = async (quadro) => {
    for (let f = quadro; f && f.parentFrame(); f = f.parentFrame()) {
      if (f.parentFrame() !== regiao.quadro) continue
      const el = await f.frameElement().catch(() => null)
      return !!el && (await regiao.elemento.evaluate((r, x) => r === x || r.contains(x), el).catch(() => false))
    }
    return false
  }
  const itens = []
  let total = 0
  for (const q of quadros) {
    let raiz = null
    if (regiao) {
      if (q.quadro === regiao.quadro) raiz = regiao.elemento
      else if (!(await dentroDaRegiao(q.quadro))) continue
    }
    const coleta = await q.quadro.evaluateHandle(mapearNoNavegador, raiz).catch(() => null)
    if (!coleta) continue
    const achados = await (await coleta.getProperty('itens')).jsonValue()
    const els = await coleta.getProperty('els')
    total += achados.length
    for (let k = 0; k < achados.length && itens.length < limite && ctx.restante() > 0; k++) {
      let alvo = null
      for (const c of candidatosDeAlvo(achados[k])) {
        if (await alvoServe(quadros, q.quadro, c, els, k)) {
          alvo = c
          break
        }
      }
      itens.push({ linha: mascararTexto(linhaDoMapa(achados[k]), ctx.segredos), alvo: mascararTexto(alvo ?? `css=${achados[k].caminho}`, ctx.segredos), janela: q.janela })
    }
    await coleta.dispose()
  }
  const { texto, listados } = montarMapaDaTela(itens, total)
  return { lido: texto, detalhe: `${listados} de ${total} elemento(s) listado(s)` }
}

/**
 * Roda NO NAVEGADOR (serializada ao `evaluate`: não usa nada de fora). 15/11 (avaliação de 14/11, itens 4.5 e 4.6): os campos de
 * formulário dentro de `raiz` com o valor atual (rótulo, valor, tipo) e os textos de `aria-label`/`title` de `raiz` e do que há dentro.
 * Senha, hidden, file e botões ficam de fora; só o que está visível.
 */
function coletarNoNavegador(raiz) {
  const base = raiz ?? document.body
  const existe = (el) => {
    const st = getComputedStyle(el)
    return st.display !== 'none' && st.visibility !== 'hidden' && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0)
  }
  const limpo = (x) => String(x ?? '').replace(/s+/g, ' ').trim().slice(0, 80)
  const rotuloDe = (campo) => {
    const porId = campo.id ? document.querySelector('label[for="' + CSS.escape(campo.id) + '"]') : null
    const rotulo = porId ?? campo.closest('label')
    let texto = ''
    if (rotulo) {
      const copia = rotulo.cloneNode(true)
      for (const c of copia.querySelectorAll('input, select, textarea')) c.remove()
      texto = copia.textContent
    }
    return limpo(texto || campo.getAttribute('aria-label') || campo.placeholder || campo.name || campo.id)
  }
  const candidatos = base.matches?.('input, select, textarea') ? [base] : []
  candidatos.push(...base.querySelectorAll('input, select, textarea'))
  const campos = []
  for (const c of candidatos) {
    const tipo = (c.type || '').toLowerCase()
    if (['password', 'hidden', 'file', 'submit', 'button', 'reset', 'image'].includes(tipo)) continue
    if (!existe(c)) continue
    if (c.tagName === 'SELECT') {
      const opcoes = [...c.selectedOptions].map((o) => o.textContent)
      campos.push({ rotulo: rotuloDe(c), valor: opcoes.join(', '), tipo: 'select' })
    } else if (tipo === 'checkbox' || tipo === 'radio') {
      campos.push({ rotulo: rotuloDe(c), valor: c.checked ? 'marcado' : 'desmarcado', tipo: 'caixa' })
    } else {
      campos.push({ rotulo: rotuloDe(c), valor: c.value ?? '', tipo: 'texto' })
    }
  }
  const rotulos = []
  const marcados = base.matches?.('[aria-label], [title]') ? [base] : []
  marcados.push(...base.querySelectorAll('[aria-label], [title]'))
  for (const el of marcados) {
    for (const nome of ['aria-label', 'title']) {
      const v = el.getAttribute(nome)
      if (v && v.trim()) rotulos.push(v.trim())
    }
  }
  return { campos, atributos: rotulos.join('\n') }
}

/** O que `coletarNoNavegador` achou no alvo (ou na página inteira, sem alvo). Nunca lança: sem coleta, nada é acrescentado. */
async function coletarDe(pagina, alvo) {
  try {
    if (!alvo) {
      const base = await pagina.evaluate(coletarNoNavegador, null)
      // Os campos da janela interna (o formulário da janela do item) também são "o que está na tela".
      if (pagina.mainFrame().childFrames().length === 0) return base
      const { raiz } = await arvoreDeJanelas(pagina)
      const campos = [...base.campos]
      let atributos = base.atributos ?? ''
      for (const no of ordemDeBusca(raiz)) {
        if (no.frame === pagina.mainFrame()) continue
        const extra = await no.frame.evaluate(coletarNoNavegador, null).catch(() => null)
        if (extra) {
          campos.push(...extra.campos)
          atributos = [atributos, extra.atributos].filter(Boolean).join(' ')
        }
      }
      return { ...base, campos, atributos }
    }
    return await (await alvoNaTela(pagina, alvo)).alvo.first().evaluate(coletarNoNavegador)
  } catch {
    return { campos: [], atributos: '' }
  }
}

/**
 * Roda NO NAVEGADOR (vai serializada ao `evaluate`, por isso não usa nada de fora). `raiz` nula: a página inteira; um elemento: só
 * ele e o que está dentro dele (`medir` com `alvo` e `semRolagem`), e aí a largura da página não conta.
 */
function medirRolagemNoNavegador(raiz) {
  const janela = document.documentElement.clientWidth
  const paginaLarg = Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0)
  const desc = (el, extra) => {
    const classe = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
    const tid = el.getAttribute('data-testid')
    const texto = String(el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)
    return `<${el.tagName.toLowerCase()}${classe ? ` .${classe}` : ''}${tid ? ` [data-testid=${tid}]` : ''}>${texto ? ` "${texto}"` : ''}${extra ? ` ${extra}` : ''}`
  }
  const visivel = (el, s) => s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0
  const rolaDeLado = (el, s) => (s.overflowX === 'auto' || s.overflowX === 'scroll') && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1
  // Um elemento além da borda só conta se nenhum ancestral o recorta (overflow-x diferente de visible) dentro da janela: o que
  // está dentro de um contêiner que rola aparece em `rolam`, e o que passa da borda com o pai também passando conta só o de fora.
  const recortado = (el) => {
    for (let a = el.parentElement; a && a !== document.body && a !== raiz; a = a.parentElement) {
      const s = getComputedStyle(a)
      if (s.overflowX !== 'visible' && a.getBoundingClientRect().right <= janela + 1) return true
    }
    return false
  }
  const passam = []
  const rolam = []
  if (raiz) {
    // O próprio elemento: passar da janela conta mesmo recortado, e caber mal num contêiner de fora que rola por causa dele também.
    const r = raiz.getBoundingClientRect()
    if (r.width > 0 && r.right > janela + 1) passam.push(desc(raiz, `(até ${Math.round(r.right)} px)`))
    for (let a = raiz.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a)
      if (!rolaDeLado(a, s)) continue
      if (r.right > a.getBoundingClientRect().right + 1) rolam.push(desc(a, `(rola porque o elemento medido não cabe: ${a.scrollWidth} px de conteúdo em ${a.clientWidth})`))
      break
    }
  }
  const todos = raiz ? [raiz, ...raiz.querySelectorAll('*')] : document.body ? [...document.body.querySelectorAll('*')] : []
  for (let k = 0; k < todos.length && k < 8000; k++) {
    const el = todos[k]
    const s = getComputedStyle(el)
    if (!visivel(el, s)) continue
    const r = el.getBoundingClientRect()
    if (rolaDeLado(el, s) && rolam.length < 5) rolam.push(desc(el, `(${el.scrollWidth} px de conteúdo em ${el.clientWidth})`))
    if (el !== raiz && r.width > 0 && r.right > janela + 1 && passam.length < 5) {
      const pai = el.parentElement
      const paiPassa = pai && pai !== document.body && pai.getBoundingClientRect().right > janela + 1
      if (!paiPassa && !recortado(el)) passam.push(desc(el, `(até ${Math.round(r.right)} px)`))
    }
  }
  return { janela, pagina: paginaLarg, passam, rolam, ...(raiz ? { elemento: desc(raiz, '') } : {}) }
}

async function executarPasso(ctx, p) {
  const pagina = ctx.atual()
  const t = Math.max(1000, Math.min(ESPERA_DO_PASSO_MS, ctx.restante()))
  switch (p.acao) {
    case 'abrir': {
      const h = hostPermitido(p.url, ctx.hosts)
      if (!h.ok) throw new Error(h.motivo)
      let resposta
      try {
        resposta = await pagina.goto(p.url, { waitUntil: 'load', timeout: Math.max(1000, Math.min(30_000, ctx.restante())) })
      } catch (e) {
        // 14/12: o endereço entrega um ARQUIVO (a DANFE em PDF, o XML, o zip). O Chromium não navega, baixa, e o `goto` rejeita com
        // "Download is starting" — era aqui que a prova morria. O arquivo é recebido e passa a ser o que `ler`/`conferir`/`foto` olham.
        if (!/download is starting/i.test(String(e?.message ?? e))) throw e
        const doc = await recolherDownloads(ctx, { esperado: true })
        return { detalhe: mascararTexto(descreverDocumento(doc), ctx.segredos) }
      }
      await sossegar(ctx.atual())
      const status = resposta?.status()
      const titulo = await ctx.atual().title().catch(() => '')
      if (status !== undefined && status >= 400) throw new Error(`a página respondeu HTTP ${status}`)
      return { detalhe: `${status !== undefined ? `HTTP ${status}, ` : ''}título ${JSON.stringify(titulo.slice(0, 80))}` }
    }
    case 'clicar': {
      const { alvo, janela, gasto } = await alvoNaTela(pagina, p.alvo, t)
      await alvo.first().waitFor({ state: 'attached', timeout: Math.max(250, t - gasto) })
      // Espera (dentro do prazo do passo) um candidato que NÃO esteja coberto: a sugestão do popover chega depois do debounce e da
      // Api, e até lá só existe o texto igual por trás da gaveta. Todos cobertos até o fim: clica no primeiro, e o erro diz quem cobre.
      const fim = Date.now() + t
      let camadas = await camadasDosCandidatos(alvo)
      let i = escolherCandidato(camadas)
      while (i === null && Date.now() < fim - 500) {
        await dormir(250)
        camadas = await camadasDosCandidatos(alvo)
        i = escolherCandidato(camadas)
      }
      const n = await alvo.count()
      await alvo.nth(i ?? 0).click({ timeout: Math.max(1000, fim - Date.now()) })
      await sossegar(ctx.atual())
      if (n <= 1) return comJanela({}, janela)
      const cobertos = camadas.filter((c) => c.estado === 'coberto').length
      return comJanela({ detalhe: `${n} correspondências visíveis; cliquei na ${i === null || i === 0 ? 'primeira' : `${i + 1}ª`}${cobertos ? ` (${cobertos} coberta(s) por outra camada, ignorada(s))` : ''}` }, janela)
    }
    case 'digitar': {
      const r = await alvoNaTela(pagina, p.alvo, t)
      const campo = r.alvo.first()
      await campo.waitFor({ state: 'attached', timeout: Math.max(250, t - r.gasto) })
      const texto = p.texto ?? ''
      // 24/12/2026: a senha da confirmação só entra em <input type="password">. Confere ANTES de limpar ou digitar: em campo de
      // texto ela ficaria à vista na tela, na foto e no que a página guarda. O alvo vem da ficha (sem segredo): a frase pode citá-lo.
      if (p.soEmCampoDeSenha) {
        const ehSenha = await campo.evaluate(
          (el) => el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'password'
        )
        if (!ehSenha) {
          throw new Error(
            `a confirmação não digita a senha em campo que não é de senha (alvo ${JSON.stringify(p.alvo)})`
          )
        }
        // Anotado ANTES de digitar: se o passo cair no meio, o que já entrou no campo também é apagado (ver `limparSenhasDaConfirmacao`).
        ctx.camposComSenhaDaConfirmacao.push(campo)
      }
      await campo.fill('', { timeout: t })
      // Teclas de verdade: campo de busca com sugestão (a Nova OS) reage a keydown/keyup, não só ao `input` que o `fill` dispara.
      if (texto.length > 0 && texto.length <= 200) await campo.pressSequentially(texto, { delay: 15, timeout: t })
      else if (texto.length > 0) await campo.fill(texto, { timeout: t })
      return comJanela({}, r.janela)
    }
    case 'confirmar':
      return executarConfirmacao(ctx, p)
    case 'escolher': {
      // Quinta atividade da REIN (30/10): a loja de um <select> nativo só trocou com ArrowDown, e a letra "T" caiu em TUBIS e criou três
      // OS na loja errada. Aqui a opção é escolhida pelo value ou pelo rótulo, e o que não casa volta com a lista das opções.
      const r = await alvoNaTela(pagina, p.alvo, t)
      const campo = r.alvo.first()
      await campo.waitFor({ state: 'attached', timeout: Math.max(250, t - r.gasto) })
      const info = await campo.evaluate((el) =>
        el.tagName === 'SELECT'
          ? { select: true, multiplo: el.multiple, opcoes: [...el.options].map((o) => ({ value: o.value, label: o.label || o.textContent || '', disabled: o.disabled })) }
          : { select: false, tag: el.tagName.toLowerCase(), papel: el.getAttribute('role') ?? '' }
      )
      if (!info.select) {
        throw new Error(`o alvo ${JSON.stringify(p.alvo)} é um <${info.tag}${info.papel ? ` role=${info.papel}` : ''}>, não um <select> — \`escolher\` só serve para <select> nativo; em lista customizada, clique no campo e depois na opção`)
      }
      const decisao = escolherOpcaoDoSelect(info.opcoes, p.opcao ?? '')
      if (!decisao.ok) throw new Error(mascararTexto(decisao.motivo, ctx.segredos))
      await campo.selectOption({ index: decisao.indice }, { timeout: t })
      const marcado = await campo.evaluate((el) => (el.selectedOptions[0]?.label ?? el.selectedOptions[0]?.textContent ?? '').replace(/\s+/g, ' ').trim())
      await sossegar(ctx.atual())
      return comJanela({ detalhe: mascararTexto(`escolhida a opção ${JSON.stringify(marcado)}${decisao.aviso ? ` (${decisao.aviso})` : ''}`, ctx.segredos) }, r.janela)
    }
    case 'teclar': {
      await pagina.keyboard.press(p.tecla)
      await sossegar(ctx.atual())
      return {}
    }
    case 'esperar': {
      if (p.alvo && ctx.documento) {
        // Arquivo baixado na frente: não há o que esperar aparecer — o texto está nele ou não está.
        const r = documentoConfere(ctx.documento, p.alvo, { pagina: p.pagina, arquivo: p.arquivo })
        if (!r.ok) throw new Error(mascararTexto(r.motivo, ctx.segredos))
        if (!r.confere) throw new Error(mascararTexto(`não achei ${JSON.stringify(p.alvo)} em ${r.onde} (arquivo baixado)`, ctx.segredos))
        return { detalhe: mascararTexto(`está em ${r.onde}`, ctx.segredos) }
      }
      if (p.pagina !== undefined || p.arquivo !== undefined) throw new Error(SEM_ARQUIVO_NA_FRENTE)
      if (p.alvo) {
        const prazo = Math.min(p.ms ?? 10_000, ctx.restante())
        const fim = Date.now() + prazo
        const alvo = interpretarAlvo(p.alvo)
        let ultimoErro = null
        // D3 (rodada 0: `esperar "Pendência no Ctrl-e"` falhou com a linha na foto): o localizador de texto do Playwright casa pelo
        // DOM, e o que a pessoa vê é o `innerText` (caixa alta por CSS, texto repartido em vários nós). Então, em alvo de TEXTO, a
        // espera alterna o localizador com a leitura por camadas (doca primeiro) — achado em qualquer um dos dois, passou.
        do {
          // 10/11 (6.6): achar o texto só por trás de uma gaveta não é "apareceu" — passou em 20 ms com o popover ainda vazio. Com
          // candidatos e todos cobertos, segue esperando (sem a leitura por camadas, que também leria o texto de trás).
          let soCobertos = false
          try {
            const janelaDoPasso = Math.max(250, Math.min(1000, fim - Date.now()))
            const { alvo: vis, janela, gasto } = await alvoNaTela(ctx.atual(), p.alvo, janelaDoPasso)
            await vis.first().waitFor({ state: 'attached', timeout: Math.max(250, janelaDoPasso - gasto) })
            const camadas = await camadasDosCandidatos(vis)
            if (!camadas.length || escolherCandidato(camadas) !== null) return comJanela({}, janela)
            soCobertos = true
            ultimoErro = new Error(`achei "${p.alvo}", mas só coberto por outra camada (${camadas.find((c) => c.por)?.por ?? '?'}) — o que a pessoa vê na frente não tem esse texto`)
            await dormir(250)
          } catch (e) {
            ultimoErro = e
          }
          if (!soCobertos && alvo.ok && alvo.tipo === 'texto') {
            try {
              const { texto, janelas } = await lerATelaPorCamadas(ctx.atual())
              if (textoConfere(texto, alvo.valor, { exato: alvo.exato })) {
                return { detalhe: `achado no texto visível da tela (leitura por camadas)${janelas?.length ? `; a tela tem janela interna (${janelas.join(', ')})` : ''}` }
              }
            } catch {
              // a página pode estar navegando: tenta de novo até o prazo
            }
          }
        } while (Date.now() < fim)
        throw ultimoErro ?? new Error(`não achei "${p.alvo}" visível a tempo`)
      }
      await dormir(Math.min(p.ms ?? 0, ctx.restante()))
      return {}
    }
    case 'ler': {
      if (ctx.documento && p.oculto !== true) {
        const r = lerDoDocumento(ctx.documento, { pagina: p.pagina, alvo: p.alvo, arquivo: p.arquivo })
        if (!r.ok) throw new Error(mascararTexto(r.motivo, ctx.segredos))
        return { lido: mascararTexto(r.lido, ctx.segredos), emLinhas: true, detalhe: mascararTexto(r.detalhe, ctx.segredos) }
      }
      if (p.pagina !== undefined || p.arquivo !== undefined) throw new Error(SEM_ARQUIVO_NA_FRENTE)
      const { texto: bruto, ehCampo, camada, janela, janelas } = await lerDe(pagina, p.alvo, p.oculto === true)
      // Janela interna: com alvo, diz onde achou; sem alvo, diz quais janelas entraram no texto (os blocos `[janela interna: …]`).
      const ondeLeu = janela ? naJanela(janela) : janelas?.length ? `a tela tem janela interna lida: ${janelas.join(', ')}` : ''
      // Campo: o valor EXATO (dois espaços ficam visíveis); o resto da tela continua normalizado.
      if (ehCampo) return { lido: mostrarValorDeCampo(String(bruto), ctx.segredos), ...(ondeLeu ? { detalhe: ondeLeu } : {}) }
      // Espaço colapsado como antes; a quebra entre as camadas ([camada sobreposta] / [principal] / [resto da tela]) fica.
      const lido = mascararTexto(String(bruto).replace(/[ \t\r]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(), ctx.segredos).slice(0, MAX_TEXTO_LIDO)
      // D3: `camada` só existe na leitura da tela inteira — o resumo diz "camada sobreposta: N caracteres".
      // 15/11 (4.5): os valores dos campos do alvo vão depois do texto — o texto visível não os traz.
      const { campos } = await coletarDe(pagina, p.alvo)
      const doForm = formatarCamposLidos(campos, ctx.segredos)
      // O resumo corta o texto lido em MAX_TEXTO_LIDO: o texto visível cede o lugar, os campos não.
      const texto = lido.slice(0, Math.max(500, MAX_TEXTO_LIDO - doForm.length - 1))
      return { lido: [texto || '(vazio)', doForm].filter(Boolean).join('\n'), ...(camada !== undefined ? { camada } : {}), ...(ondeLeu ? { detalhe: mascararTexto(ondeLeu, ctx.segredos) } : {}) }
    }
    case 'mapa':
      return mapearATela(ctx, pagina, p, t)
    case 'janela': {
      // 10/11: vale para os passos seguintes, na mesma página (o layout responde ao resize como no navegador de verdade).
      const atual = pagina.viewportSize()
      await pagina.setViewportSize({ width: p.largura, height: p.altura ?? atual?.height ?? 900 })
      await sossegar(ctx.atual())
      return { detalhe: `${p.largura}×${p.altura ?? atual?.height ?? 900}` }
    }
    case 'medir': {
      // 10/11 (REIN, Novo cliente): "mesmo estilo do Novo endereço" e "390 px sem rolagem horizontal" passaram só pela leitura do
      // código e pela foto — a prova não lia estilo nem rolagem. Aqui é o estilo CALCULADO pelo navegador e a geometria de verdade.
      if (p.alvo && p.semRolagem) {
        // 11/11 (7.3): a rolagem SÓ do elemento do critério — a tabela de OS da mesma página, que já rolava, não reprova o formulário.
        const { alvo, janela, gasto } = await alvoNaTela(pagina, p.alvo, t)
        await alvo.first().waitFor({ state: 'attached', timeout: Math.max(250, t - gasto) })
        const camadas = await camadasDosCandidatos(alvo)
        const i = escolherCandidato(camadas) ?? 0
        const medida = await alvo.nth(i).evaluate(medirRolagemNoNavegador)
        const { detalhe, temRolagem } = resumirRolagem(medida)
        const texto = mascararTexto(detalhe, ctx.segredos)
        if (temRolagem) throw new Error(`há rolagem horizontal — ${texto}`)
        return comJanela({ detalhe: texto }, janela)
      }
      if (p.alvo) {
        const { alvo, janela, gasto } = await alvoNaTela(pagina, p.alvo, t)
        await alvo.first().waitFor({ state: 'attached', timeout: Math.max(250, t - gasto) })
        const camadas = await camadasDosCandidatos(alvo)
        const i = escolherCandidato(camadas) ?? 0
        const n = await alvo.count()
        const medida = await alvo.nth(i).evaluate((el, props) => {
          const r = el.getBoundingClientRect()
          const s = getComputedStyle(el)
          const estilos = {}
          for (const k of props) estilos[k] = s.getPropertyValue(k)
          const classe = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
          const tid = el.getAttribute('data-testid')
          const texto = String(el.innerText ?? el.value ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
          return {
            elemento: `<${el.tagName.toLowerCase()}${classe ? ` .${classe}` : ''}${tid ? ` [data-testid=${tid}]` : ''}>${texto ? ` "${texto}"` : ''}`,
            x: Math.round(r.left), y: Math.round(r.top), largura: Math.round(r.width), altura: Math.round(r.height),
            estilos,
            passaDaBorda: r.width > 0 && r.right > document.documentElement.clientWidth + 1
          }
        }, p.propriedades ?? [...PROPRIEDADES_DA_MEDICAO])
        return comJanela({ detalhe: mascararTexto(resumirEstilo(medida, n), ctx.segredos) }, janela)
      }
      const medida = await pagina.evaluate(medirRolagemNoNavegador, null)
      const { detalhe, temRolagem } = resumirRolagem(medida)
      const texto = mascararTexto(detalhe, ctx.segredos)
      if (p.semRolagem && temRolagem) throw new Error(`há rolagem horizontal — ${texto}`)
      return { detalhe: texto }
    }
    case 'foto': {
      if (ctx.documento) {
        // A foto do arquivo baixado é a da PÁGINA do PDF (tirada quando ele chegou); com `nome`, uma cópia com o nome pedido.
        const r = fotoDoDocumento(ctx.documento, { pagina: p.pagina, arquivo: p.arquivo })
        if (!r.ok) throw new Error(mascararTexto(r.motivo, ctx.segredos))
        if (!r.foto) return { detalhe: mascararTexto(r.detalhe, ctx.segredos) }
        if (!p.nome) return { detalhe: r.foto }
        let arquivo = `${p.nome}.png`
        for (let i = 2; ctx.fotos.includes(arquivo); i++) arquivo = `${p.nome}-${i}.png`
        copyFileSync(join(ctx.pasta, r.foto), join(ctx.pasta, arquivo))
        ctx.fotos.push(arquivo)
        return { detalhe: arquivo }
      }
      if (p.pagina !== undefined || p.arquivo !== undefined) throw new Error(SEM_ARQUIVO_NA_FRENTE)
      const arquivo = await tirarFoto(ctx, p.nome ?? `passo-${ctx.proximaFoto++}`)
      return { detalhe: arquivo }
    }
    case 'conferir': {
      if (ctx.documento) {
        // Arquivo baixado na frente: procura no texto dele (no zip sem `arquivo`, em todos os que foram lidos). Não espera: o arquivo não muda.
        const r = documentoConfere(ctx.documento, p.texto, { pagina: p.pagina, arquivo: p.arquivo, exato: p.exato === true })
        if (!r.ok) throw new Error(mascararTexto(r.motivo, ctx.segredos))
        if (p.ausente ? !r.confere : r.confere) return { detalhe: mascararTexto(p.ausente ? `${JSON.stringify(p.texto)} não está em ${r.onde}` : `está em ${r.onde}`, ctx.segredos) }
        throw new Error(mascararTexto(p.ausente ? `${JSON.stringify(p.texto)} está em ${r.onde} (arquivo baixado)` : `não achei ${JSON.stringify(p.texto)} em ${r.onde} (arquivo baixado) — \`ler\` com \`alvo\` mostra o trecho em volta de um texto que exista`, ctx.segredos))
      }
      if (p.pagina !== undefined || p.arquivo !== undefined) throw new Error(SEM_ARQUIVO_NA_FRENTE)
      const fim = Date.now() + Math.min(p.ms ?? 5000, ctx.restante())
      let visivel = ''
      let ehCampo = false
      let atributos = ''
      let janelaDoAlvo = null
      let janelasLidas = []
      do {
        try {
          ;({ texto: visivel, ehCampo, janela: janelaDoAlvo, janelasLidas = [] } = await lerDe(ctx.atual(), p.alvo))
          // 15/11 (4.6): texto que só existe em aria-label/title (botão de ícone) também confere.
          atributos = ehCampo ? '' : (await coletarDe(ctx.atual(), p.alvo)).atributos
        } catch {
          visivel = ''
          ehCampo = false
          atributos = ''
          janelaDoAlvo = null
          janelasLidas = []
        }
        const confere = conferePorTextoOuAtributos(visivel, atributos, p.texto, { exato: p.exato === true, ehCampo })
        // Sem alvo, o texto lido inclui as janelas internas: diz em qual delas o texto foi achado, para a QA saber onde ele está.
        const achadaEm = p.alvo ? null : janelasLidas.find((j) => textoConfere(j.texto, p.texto, { exato: false }))
        const onde = janelaDoAlvo ?? (achadaEm ? caminhoDeJanelaInterna(achadaEm.url) : null)
        // `ausente`: passa na primeira leitura em que o texto não está (o botão some depois da resposta do servidor).
        if (p.ausente ? !confere : confere) return p.ausente ? { detalhe: `${JSON.stringify(p.texto)} não está na tela` } : comJanela({}, onde)
        await dormir(250)
      } while (Date.now() < fim)
      if (p.ausente) {
        throw new Error(`${JSON.stringify(p.texto)} continua na tela depois de ${Math.round((p.ms ?? 5000) / 1000)} s`)
      }
      // Num campo a diferença pode ser UM espaço: mostra o esperado e o valor como estão, com os espaços repetidos marcados.
      if (ehCampo) {
        const esperado = entreAspasComEspacosMarcados(mascararTexto(p.texto, ctx.segredos))
        throw new Error(`o campo ${p.exato ? 'não é' : 'não contém'} ${esperado}. O que ele tem — ${mostrarValorDeCampo(String(visivel), ctx.segredos, 300)}`)
      }
      const trecho = mascararTexto(String(visivel).replace(/\s+/g, ' ').trim(), ctx.segredos).slice(0, 300)
      const erros = ctx.atual() ? await errosDeValidacao(ctx.atual()) : ''
      throw new Error(
        `não achei ${JSON.stringify(p.texto)} na tela. O que está visível: ${JSON.stringify(trecho)}${erros ? ` — ${mascararTexto(erros, ctx.segredos)}` : ''}`
      )
    }
    case 'resposta': {
      // A última resposta da Api cujo endereço contém o trecho, entre as que a tela recebeu desde o começo desta chamada. Sem ela ainda,
      // espera até `ms` (a tela pode estar carregando); a sessão é a da própria tela, e o token nunca passa por aqui.
      const fim = Date.now() + Math.min(p.ms ?? 10_000, ctx.restante())
      let achada = null
      do {
        achada = ctx.respostasDaApi.filter((r) => r.url.includes(p.url)).at(-1) ?? null
        if (achada) break
        await dormir(250)
      } while (Date.now() < fim)
      if (!achada) {
        const vistas = [...new Set(ctx.respostasDaApi.map((r) => { try { return new URL(r.url).pathname } catch { return r.url } }))].slice(-12)
        throw new Error(`nenhuma resposta da Api com ${JSON.stringify(p.url)} no endereço. A tela chamou: ${vistas.length ? vistas.join(', ') : 'nenhuma rota JSON'}`)
      }
      const corpoBruto = await achada.corpo
      const corpo = corpoDaRespostaParaProva(corpoBruto, ctx.segredos)
      const linha = `${achada.metodo} ${mascararUrl(achada.url, ctx.segredos)} → HTTP ${achada.status}`
      ctx.respostasLidas.push({ metodo: achada.metodo, url: mascararUrl(achada.url, ctx.segredos), status: achada.status, corpo })
      if (p.texto && !textoConfere(corpo, p.texto, { exato: false })) {
        throw new Error(`${linha}: o corpo não contém ${JSON.stringify(p.texto)}. Começo do corpo: ${JSON.stringify(corpo.replace(/\s+/g, ' ').slice(0, 300))}`)
      }
      return { detalhe: linha, lido: corpo.slice(0, MAX_TEXTO_LIDO) }
    }
    default:
      throw new Error(`ação desconhecida: ${p.acao}`)
  }
}

/**
 * O passo `confirmar` (24/12/2026): roda, na ordem, os passos que o DONO declarou em `logins.<login>.confirmacoes.<nome>` da ficha,
 * com `{{usuario}}`/`{{senha}}` trocados pelos valores do `segredos.env` (já em `ctx.segredos`, mascarados em tudo o que sai). É UM
 * passo no resumo: ok = "confirmação feita (N passos)"; falha = qual subpasso, em palavras e com o placeholder, nunca o valor. As
 * guardas de host valem entre os subpassos, como entre os passos de sempre, e a senha só é digitada em campo de senha (ver `digitar`).
 */
async function executarConfirmacao(ctx, p) {
  const conf = ctx.confirmacoes[p.nome]
  const valores = ctx.valoresDeConfirmacao[p.nome]
  if (!conf || !valores) {
    throw new Error(
      `a confirmação ${JSON.stringify(p.nome)} não está declarada neste login (quem declara é o dono, na ficha do projeto)`
    )
  }
  const usaSenha = (declarado) =>
    Object.values(declarado).some((v) => typeof v === 'string' && /\{\{\s*senha\s*\}\}/.test(v))
  try {
    await rodarPassosDaConfirmacao(ctx, p, conf, valores, usaSenha)
  } finally {
    await limparSenhasDaConfirmacao(ctx)
  }
  const n = conf.passos.length
  return {
    detalhe: `confirmação ${JSON.stringify(p.nome)} feita (${n} passo${n === 1 ? '' : 's'})`
  }
}

/**
 * Esvazia os campos de senha em que a confirmação digitou. Por quê: se ela cai no meio (ou a tela recusa a senha e o modal fica
 * aberto), a senha continuaria no campo, e bastaria ao agente clicar no "mostrar senha" e tirar uma foto para ela sair em claro
 * numa imagem, que nenhuma máscara de texto alcança. Sem esperar: campo que saiu da tela (o modal fechou) não tem o que limpar.
 */
async function limparSenhasDaConfirmacao(ctx) {
  for (const campo of ctx.camposComSenhaDaConfirmacao.splice(0)) {
    try {
      if ((await campo.count()) === 0) continue
      await campo.evaluate(
        (el) => {
          if (!el.value) return
          el.value = ''
          el.dispatchEvent(new Event('input', { bubbles: true }))
        },
        undefined,
        { timeout: 1500 }
      )
    } catch {
      // a página navegou, fechou ou o campo sumiu no meio: não há mais campo com a senha
    }
  }
}

async function rodarPassosDaConfirmacao(ctx, p, conf, valores, usaSenha) {
  for (const [i, declarado] of conf.passos.entries()) {
    const onde = `a confirmação ${JSON.stringify(p.nome)} falhou no passo ${i + 1} de ${conf.passos.length} (${descrever(declarado)})`
    try {
      await exigirHostPermitido(ctx)
      const passo = comValores(declarado, valores)
      if (usaSenha(declarado)) passo.soEmCampoDeSenha = true
      const vistasAntes = ctx.navegacoesVistas
      await comNovaTentativaDeRede(() => executarPasso(ctx, passo), { pausaMs: ctx.pausaDaRedeMs })
      if (declarado.acao === 'clicar' || declarado.acao === 'teclar') {
        await esperarOQueOCliqueDisparou(ctx, vistasAntes)
      }
      await exigirHostPermitido(ctx)
    } catch (e) {
      if (ctx.encerrado) throw e
      let motivo = traduzir(e, declarado, ctx)
      const seletorFalhou = /visível a tempo|intercepts pointer events/.test(motivo)
      if (declarado.alvo && ['clicar', 'digitar'].includes(declarado.acao) && seletorFalhou) {
        const pagina = ctx.atual()
        const d = pagina ? await diagnosticarAlvo(pagina, declarado.alvo, declarado.acao) : null
        if (d) motivo = d
        const naTela = pagina ? await oQueHaNaTela(pagina) : ''
        if (naTela) motivo += ` — ${naTela}`
      }
      throw new Error(mascararTexto(`${onde}: ${motivo}`, ctx.segredos).replace(/\s+/g, ' '))
    }
  }
}

/** Troca os placeholders em todos os campos de texto do passo (só o login da ficha e as confirmações dele têm placeholder). */
function comValores(passo, valores) {
  const novo = { ...passo }
  for (const campo of ['url', 'alvo', 'texto', 'opcao']) if (typeof novo[campo] === 'string') novo[campo] = substituirPlaceholders(novo[campo], valores)
  return novo
}

/**
 * Quais CAPTCHAs a página (e os iframes dela) TEM, visíveis ou não: iframe/script dos hosts conhecidos ou o global que o script
 * define. Nunca lança e nunca demora: durante uma navegação a leitura pode falhar, e aí a resposta é "nenhum" (quem chama junta o
 * que já viu antes). A classificação é de `navegador.ts` (testada sem navegador).
 */
async function captchasDaPagina(pagina) {
  if (!pagina || pagina.isClosed()) return []
  try {
    const ler = async () => {
      const sinais = await pagina.evaluate(() => ({
        srcs: [...document.querySelectorAll('iframe[src], script[src]')].map((e) => e.getAttribute('src') ?? ''),
        globais: ['grecaptcha', 'hcaptcha', 'turnstile'].filter((n) => typeof window[n] !== 'undefined')
      }))
      // iframes de outra origem também aparecem aqui, pelo endereço em que de fato carregaram.
      for (const f of pagina.frames()) if (f !== pagina.mainFrame()) sinais.srcs.push(f.url())
      return classificarCaptcha(sinais)
    }
    return await Promise.race([ler(), dormir(3000).then(() => [])])
  } catch {
    return []
  }
}

/** O desafio anti-robô está NA TELA (visível)? O reCAPTCHA invisível tem o iframe do desafio escondido até pedir. */
async function desafioAntiRoboVisivel(pagina) {
  try {
    const n = await pagina
      .locator('iframe[src*="recaptcha/api2/bframe"], iframe[src*="hcaptcha.com"][src*="challenge"], iframe[src*="challenges.cloudflare.com"]')
      .filter({ visible: true })
      .count()
    return n > 0
  } catch {
    return false
  }
}

/**
 * Executa tudo. Exportada para o teste (`scripts/testar-navegador.mjs`), que passa o Playwright e uma `entrada` própria.
 * `entrada`: `{ apelido, pasta, passos, entrarComo?, login?, hosts, tetoMs }` (ver `EntradaDoFilho`, navegador.ts).
 */
export async function executarTela(entrada, { playwright } = {}) {
  const inicio = Date.now()
  const geradoEm = new Date().toISOString()
  const resultados = []
  const ctx = {
    pasta: entrada.pasta,
    hosts: entrada.hosts,
    fotos: [],
    proximaFoto: 1,
    // 14/12: os arquivos que a tela baixou — `baixando` (promessas em curso), `arquivos` (os já lidos) e `documento` (o que está NA
    // FRENTE: enquanto houver um, `ler`/`conferir`/`foto` olham para ele e não para a página).
    arquivos: [],
    baixando: [],
    documento: null,
    proximoArquivo: 1,
    // As navegações de página em curso (pedidas e ainda sem resposta inteira): é como o passo sabe que um clique está baixando algo.
    navegacoes: new Set(),
    navegacoesVistas: 0,
    bloqueadas: [],
    segredos: [],
    // As confirmações de senha do login (nome → passos declarados) e os valores de cada uma (só as que a chamada usa; ver o passo `confirmar`).
    confirmacoes: {},
    valoresDeConfirmacao: {},
    // Os campos de senha em que uma confirmação digitou: são esvaziados quando ela termina, com sucesso ou não.
    camposComSenhaDaConfirmacao: [],
    // 25/10, primeira prova da REIN: o que a página de LOGIN tinha de CAPTCHA, visto durante os passos do login (antes do clique
    // de envio é o momento certo: depois dele a ficha já pode ter seguido para outro endereço). `fotosDoLogin`: as fotos tiradas
    // logo depois do envio, para a prova mostrar a tela do login e não só o fim.
    captchaNoLogin: new Set(),
    // O passo `resposta`: as respostas JSON que a tela recebeu (fetch/xhr, fora das rotas de sessão), e as que um passo leu.
    respostasDaApi: [],
    respostasLidas: [],
    fotosDoLogin: [],
    antesDoPasso: undefined,
    depoisDoPasso: undefined,
    bloqueio: undefined,
    encerrado: false,
    restante: () => Math.max(0, entrada.tetoMs - (Date.now() - inicio)),
    registrar: (i, patch) => Object.assign(resultados[i], patch),
    atual: () => {
      if (!pagina || pagina.isClosed()) pagina = paginas.filter((p) => !p.isClosed()).at(-1) ?? null
      return pagina
    }
  }
  const eventosDeRede = []
  const mensagensDeConsole = []
  const paginas = []
  let pagina = null
  let browser = null
  let contexto = null

  // A lista completa já nasce "não executado": se o teto estourar no meio, o resumo mostra até onde foi.
  const fila = []
  const empurrar = (fase, n, passo) => {
    resultados.push({ fase, n, acao: passo.acao, descricao: descrever(passo), estado: 'nao-executado', ms: 0 })
    fila.push({ fase, n, passo, indice: resultados.length - 1 })
  }
  let valores = {}
  let indiceDaConferencia = -1
  const loginDeclarado = entrada.login
  if (entrada.entrarComo && loginDeclarado) {
    const chaves = chavesDeSegredo(entrada.entrarComo, loginDeclarado)
    const arquivo = join(ACESSOS, entrada.apelido, 'segredos.env')
    const env = existsSync(arquivo) ? lerSegredosEnv(readFileSync(arquivo, 'utf8')) : null
    // D1: o login `preview` (entrada de demonstração) não tem usuário nem senha — nenhuma chave é exigida.
    // 24/12/2026: as confirmações que ESTA chamada usa trazem as chaves delas (as próprias ou as do login), só as dos placeholders
    // que os passos têm. Chave que falta é o mesmo bloqueio `segredos`, antes de qualquer passo, dizendo só os nomes.
    const nomesConfirmados = [
      ...new Set(entrada.passos.filter((x) => x.acao === 'confirmar').map((x) => x.nome))
    ]
    const chavesDasConfirmacoes = {}
    const daConfirmacao = []
    if (!loginDeclarado.semSegredos) {
      for (const nomeDaConf of nomesConfirmados) {
        const conf = loginDeclarado.confirmacoes?.[nomeDaConf]
        if (!conf) continue
        const usa = placeholdersDaConfirmacao(conf)
        const ch = chavesDaConfirmacao(entrada.entrarComo, loginDeclarado, conf)
        chavesDasConfirmacoes[nomeDaConf] = ch
        if (usa.usuario) daConfirmacao.push(ch.usuario)
        if (usa.senha) daConfirmacao.push(ch.senha)
      }
    }
    const exigidas = loginDeclarado.semSegredos
      ? []
      : [
          ...new Set([
            chaves.usuario,
            chaves.senha,
            ...(loginDeclarado.url ? [] : [chaves.url]),
            ...daConfirmacao
          ])
        ]
    const faltam = env ? exigidas.filter((k) => !env[k]) : exigidas
    if (faltam.length) {
      ctx.bloqueio = 'segredos'
      resultados.push({
        fase: 'login', n: 1, acao: 'entrar', descricao: `entrar como ${entrada.entrarComo}`, estado: 'falhou', ms: 0,
        detalhe: `${env ? '' : `não existe ${arquivo}; `}faltam no segredos.env do projeto as chaves: ${faltam.join(', ')} (só os nomes — o Jean grava os valores, a ferramenta nunca os mostra)`
      })
      return fechar()
    }
    valores = loginDeclarado.semSegredos
      ? { url: loginDeclarado.url }
      : { usuario: env[chaves.usuario], senha: env[chaves.senha], url: loginDeclarado.url ?? env[chaves.url] }
    ctx.segredos = loginDeclarado.semSegredos ? [] : [valores.usuario, valores.senha]
    // Os valores das confirmações entram na máscara AGORA, antes de qualquer passo (texto lido, rede, console, resumo, erro).
    for (const [nomeDaConf, ch] of Object.entries(chavesDasConfirmacoes)) {
      const conf = loginDeclarado.confirmacoes[nomeDaConf]
      ctx.confirmacoes[nomeDaConf] = conf
      ctx.valoresDeConfirmacao[nomeDaConf] = { usuario: env[ch.usuario], senha: env[ch.senha] }
      for (const v of [env[ch.usuario], env[ch.senha]]) if (v && !ctx.segredos.includes(v)) ctx.segredos.push(v)
    }
    const h = hostPermitido(valores.url, entrada.hosts)
    if (!h.ok) {
      ctx.bloqueio = 'login'
      resultados.push({ fase: 'login', n: 1, acao: 'abrir', descricao: 'abrir a tela de login', estado: 'falhou', ms: 0, detalhe: `a URL do login (chave ${chaves.url}): ${h.motivo}` })
      return fechar()
    }
    empurrar('login', 1, { acao: 'abrir', url: '{{url}}' })
    loginDeclarado.passos.forEach((p, i) => empurrar('login', i + 2, p))
    // A conferência de "entrou" tem lugar próprio na lista (logo depois dos passos do login): não é um passo da ficha.
    resultados.push({ fase: 'login', n: loginDeclarado.passos.length + 2, acao: 'entrar', descricao: `conferir que entrou como ${entrada.entrarComo}`, estado: 'nao-executado', ms: 0 })
    indiceDaConferencia = resultados.length - 1
  }
  entrada.passos.forEach((p, i) => empurrar('prova', i + 1, p))

  // 08/11 (decisão do Jean): a sessão do login nasce com a atividade e só morre no fim dela. Cada prova refazia o login inteiro (10 a
  // 15 s, 7 passos na REIN); agora o estado do navegador (cookies e armazenamento) do primeiro login que deu certo fica no cofre
  // (`~/acessos/<projeto>/sessoes-tela/<atividade>--<login>.json`, 0600, fora da pasta da atividade e de onde os agentes leem), e as
  // provas seguintes abrem já logadas — conferindo que entraram; se a sessão caiu, o login é refeito e guardado de novo. Quem apaga
  // no fim da atividade é `apagarSessoesDeTela` (navegador.ts), no concluir e no cancelar.
  const nomeSeguro = (x) => typeof x === 'string' && /^[\w.-]+$/.test(x)
  const arquivoDaSessao = indiceDaConferencia >= 0 && nomeSeguro(entrada.sessao) && nomeSeguro(entrada.entrarComo) ? join(ACESSOS, entrada.apelido, 'sessoes-tela', `${entrada.sessao}--${entrada.entrarComo}.json`) : null
  let sessaoGuardada = null
  if (arquivoDaSessao && existsSync(arquivoDaSessao)) {
    try {
      const lida = JSON.parse(readFileSync(arquivoDaSessao, 'utf8'))
      if (lida && typeof lida.urlDeEntrada === 'string' && lida.storageState) sessaoGuardada = lida
    } catch {
      sessaoGuardada = null
    }
  }
  const esquecerSessao = () => {
    try {
      if (arquivoDaSessao) rmSync(arquivoDaSessao, { force: true })
    } catch {
      // sem o arquivo, a próxima prova faz o login inteiro
    }
  }

  async function fechar() {
    const rede = resumirRede(eventosDeRede, ctx.segredos)
    const cons = resumirConsole(mensagensDeConsole, ctx.segredos)
    const ok = !ctx.bloqueio && resultados.length > 0 && resultados.every((r) => r.estado === 'ok')
    let urlFinal
    try {
      urlFinal = ctx.atual() ? mascararUrl(ctx.atual().url(), ctx.segredos) : undefined
    } catch {
      urlFinal = undefined
    }
    const bruto = {
      ok,
      ...(ctx.bloqueio ? { bloqueio: ctx.bloqueio } : {}),
      geradoEm,
      pasta: entrada.pasta,
      ms: Date.now() - inicio,
      passos: resultados,
      fotos: ctx.fotos,
      ...(ctx.arquivos.length ? { arquivos: ctx.arquivos.map(resumoDoArquivo) } : {}),
      rede,
      console: { erros: cons.erros, avisos: cons.avisos },
      navegacoesBloqueadas: ctx.bloqueadas,
      ...(urlFinal ? { urlFinal } : {})
    }
    // Última passada: nada do que sai tem segredo, mesmo que um campo novo tenha escapado dos pontos acima.
    const resultado = mascararObjeto(bruto, ctx.segredos)
    writeFileSync(join(entrada.pasta, 'rede.json'), JSON.stringify(mascararObjeto(rede, ctx.segredos), null, 2), 'utf8')
    writeFileSync(join(entrada.pasta, 'console.txt'), cons.texto, 'utf8')
    // A prova de API pela tela: só existe quando um passo `resposta` leu algo (tipoDaProva a reconhece pelo nome).
    if (ctx.respostasLidas.length) writeFileSync(join(entrada.pasta, 'respostas-api.json'), JSON.stringify(mascararObjeto(ctx.respostasLidas, ctx.segredos), null, 2), 'utf8')
    writeFileSync(join(entrada.pasta, 'resultado.json'), JSON.stringify(resultado, null, 2), 'utf8')
    writeFileSync(join(entrada.pasta, 'resumo.md'), montarResumo(resultado) + '\n', 'utf8')
    return resultado
  }

  if (fila.length === 0) return fechar()

  try {
    const pw = playwright ?? createRequire(import.meta.url)('playwright')
    try {
      browser = await pw.chromium.launch({ headless: true })
    } catch (e) {
      ctx.bloqueio = 'navegador'
      resultados[0].estado = 'falhou'
      resultados[0].detalhe = `não consegui abrir o Chromium (${String(e?.message ?? e).split('\n')[0].slice(0, 200)}) — na VPS: npx playwright install chromium`
      return await fechar()
    }
    contexto = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', acceptDownloads: true, ...(sessaoGuardada ? { storageState: sessaoGuardada.storageState } : {}) })
    // A lista de hosts vale para NAVEGAÇÃO de página (principal): recurso de CDN, fonte e reCAPTCHA continuam livres, senão o
    // sistema nem desenha. Isto pega a PRIMEIRA navegação (o endereço pedido, o clique que leva a outro host). O Chromium NÃO
    // roteia os saltos de um redirecionamento (medido em 2026-10-25): esses são pegos por `exigirHostPermitido`, que olha a URL
    // em que a página parou antes e depois de cada passo. Este handler nunca lança: uma exceção aqui derrubaria o processo
    // (foi o que a nova aba fez: o pedido inicial de um popup ainda não tem frame) — sem frame, é navegação de topo.
    await contexto.route('**/*', (rota) => {
      try {
        const q = rota.request()
        if (q.isNavigationRequest()) {
          let principal = true
          try {
            principal = q.frame().parentFrame() === null
          } catch {
            principal = true
          }
          if (principal && !hostPermitido(q.url(), entrada.hosts).ok) {
            ctx.bloqueadas.push(mascararUrl(q.url(), ctx.segredos))
            return rota.abort('blockedbyclient')
          }
          if (principal) {
            ctx.navegacoes.add(q)
            ctx.navegacoesVistas++
          }
        }
        return rota.continue()
      } catch {
        return rota.continue().catch(() => {})
      }
    })
    const acompanhar = (p) => {
      // `newPage()` também dispara o evento 'page': sem esta guarda a primeira página era acompanhada duas vezes e a rede/console saíam em dobro.
      if (paginas.includes(p)) return
      paginas.push(p)
      pagina = p
      p.on('response', (r) => {
        if (eventosDeRede.length >= 3000) return
        const q = r.request()
        eventosDeRede.push({ metodo: q.method(), url: q.url(), status: r.status(), tipo: q.resourceType() })
        // O corpo é lido JÁ (depois de navegar, o Chromium pode descartar o de uma chamada da página anterior), com teto de tamanho.
        try {
          const tipo = q.resourceType()
          const conteudo = r.headers()['content-type'] ?? ''
          if ((tipo === 'fetch' || tipo === 'xhr') && /json/i.test(conteudo) && !RE_ROTA_DE_SESSAO.test(q.url()) && ctx.respostasDaApi.length < MAX_RESPOSTAS_DA_API) {
            const corpo = r.body().then((b) => b.subarray(0, MAX_BYTES_DA_RESPOSTA_NA_TELA).toString('utf8')).catch((e) => `(o corpo não pôde ser lido: ${String(e?.message ?? e).split('\n')[0].slice(0, 120)})`)
            ctx.respostasDaApi.push({ metodo: q.method(), url: q.url(), status: r.status(), corpo })
          }
        } catch {
          // uma resposta que não se deixa ler não derruba a prova
        }
      })
      p.on('requestfailed', (q) => {
        const erro = q.failure()?.errorText ?? 'falhou'
        // Requisição cancelada porque a página navegou/fechou não é falha do sistema: é o navegador arrumando a casa.
        if (/ERR_ABORTED/.test(erro) || eventosDeRede.length >= 3000) return
        eventosDeRede.push({ metodo: q.method(), url: q.url(), erro, tipo: q.resourceType() })
      })
      // O arquivo que a página entrega (PDF, XML, zip): recebido já, lido, e recolhido pelo passo em curso (`recolherDownloads`).
      p.on('download', (d) => ctx.baixando.push(receberDownload(ctx, d)))
      p.on('console', (m) => mensagensDeConsole.push({ tipo: m.type(), texto: m.text() }))
      p.on('pageerror', (e) => mensagensDeConsole.push({ tipo: 'pageerror', texto: String(e?.message ?? e) }))
      // Alerta/confirmação do sistema: aceitar e registrar. Em homologação o Jean liberou a escrita; o texto fica no console.txt.
      p.on('dialog', (d) => {
        mensagensDeConsole.push({ tipo: 'dialog', texto: `${d.type()}: ${d.message()}` })
        d.accept().catch(() => {})
      })
    }
    // O pedido de navegação terminou (página carregada, download entregue ou falha): sai da lista do que o passo espera.
    contexto.on('requestfinished', (q) => ctx.navegacoes.delete(q))
    contexto.on('requestfailed', (q) => ctx.navegacoes.delete(q))
    contexto.on('page', acompanhar)
    acompanhar(await contexto.newPage())

    // O teto da chamada inteira: estourou, o navegador fecha (os passos em andamento falham) e o resultado sai mesmo assim.
    let timer
    const estouro = new Promise((ok) => {
      timer = setTimeout(async () => {
        ctx.encerrado = true
        ctx.bloqueio ??= 'teto'
        await browser.close().catch(() => {})
        ok('teto')
      }, entrada.tetoMs)
    })
    const corrida = (async () => {
      // Login primeiro, e só depois os passos da Arquiteta.
      const doLogin = fila.filter((f) => f.fase === 'login').map((f) => ({ ...f, passo: comValores(f.passo, valores) }))
      if (doLogin.length) {
        const vistoNoLogin = async () => {
          for (const nome of await captchasDaPagina(ctx.atual())) ctx.captchaNoLogin.add(nome)
        }
        // O envio é o ÚLTIMO clique/tecla do login. Antes dele (e logo depois de abrir) anota o CAPTCHA da página; logo depois
        // dele, se há CAPTCHA, tira a foto — antes de o passo seguinte da ficha levar a outro endereço.
        const envio = doLogin.filter((f) => f.passo.acao === 'clicar' || f.passo.acao === 'teclar').at(-1)
        ctx.antesDoPasso = async (item) => {
          if (item.passo.acao === 'clicar' || item.passo.acao === 'teclar') await vistoNoLogin()
        }
        ctx.depoisDoPasso = async (item) => {
          if (item.passo.acao === 'abrir') await vistoNoLogin()
          if (item === envio && (ctx.captchaNoLogin.size > 0 || (await desafioAntiRoboVisivel(ctx.atual())))) {
            try {
              ctx.fotosDoLogin.push(await tirarFoto(ctx, 'login-apos-envio'))
            } catch {
              // sem foto: o resto da prova segue
            }
          }
        }
        const q = loginDeclarado.entrouQuando
        const conferirQueEntrou = async (prazoMs) => {
          let entrou = false
          let violacao = ''
          const fim = Date.now() + Math.min(prazoMs, ctx.restante())
          do {
            // O handoff do login pode terminar num host não declarado: a página é largada e o motivo é dito, sem ler o conteúdo.
            try {
              await exigirHostPermitido(ctx)
            } catch (e) {
              violacao = String(e.message)
              break
            }
            const pg = ctx.atual()
            try {
              // 25/10: o texto é lido mesmo quando a URL não bate — a ficha errada só é reconhecida ("o texto bateu e a URL não")
              // se os dois critérios forem medidos; a decisão de entrar continua sendo "os dois declarados batem".
              const visivel = q.texto ? await textoDe(pg, undefined).catch(() => '') : ''
              const urlOk = q.urlContem ? pg.url().includes(q.urlContem) : true
              const textoOk = q.texto ? norm(visivel).includes(norm(q.texto)) : true
              entrou = urlOk && textoOk
            } catch {
              entrou = false
            }
            if (entrou) break
            await dormir(300)
          } while (Date.now() < fim)
          return { entrou, violacao }
        }
        const ondeChegou = () => {
          try {
            const u = new URL(ctx.atual().url())
            return mascararTexto(`${u.origin}${u.pathname}`, ctx.segredos)
          } catch {
            return ''
          }
        }
        // A sessão guardada da atividade: abre onde o login deixou o navegador e confere que está dentro. Deu, pula o login.
        if (sessaoGuardada) {
          const inicioReuso = Date.now()
          let dentro = false
          try {
            await ctx.atual().goto(sessaoGuardada.urlDeEntrada, { waitUntil: 'load', timeout: Math.max(1000, Math.min(20_000, ctx.restante())) })
            await sossegar(ctx.atual())
            dentro = (await conferirQueEntrou(8000)).entrou
          } catch {
            dentro = false
          }
          if (dentro) {
            const doLoginNoResultado = resultados.filter((r) => r.fase === 'login')
            for (const r of doLoginNoResultado) Object.assign(r, { estado: 'ok', ms: 0 })
            if (doLoginNoResultado[0]) doLoginNoResultado[0].detalhe = 'login não refeito: a sessão desta atividade continua aberta'
            const chegouReuso = ondeChegou()
            Object.assign(resultados[indiceDaConferencia], { ms: Date.now() - inicioReuso, ...(chegouReuso ? { detalhe: `entrou em ${chegouReuso} (sessão da atividade) — abra as telas neste host` } : {}) })
            ctx.antesDoPasso = undefined
            ctx.depoisDoPasso = undefined
            const daProvaReuso = fila.filter((f) => f.fase === 'prova')
            return (await rodarOsPassos(ctx, daProvaReuso)) ? 'ok' : 'parou'
          }
          // A sessão caiu: esquece, limpa o que ela deixou e faz o login inteiro.
          esquecerSessao()
          await contexto.clearCookies().catch(() => {})
          await ctx.atual().evaluate(() => {
            try {
              localStorage.clear()
              sessionStorage.clear()
            } catch {
              // origem sem armazenamento
            }
          }).catch(() => {})
        }
        const loginRodou = await rodarOsPassos(ctx, doLogin)
        ctx.antesDoPasso = undefined
        ctx.depoisDoPasso = undefined
        if (!loginRodou) {
          // Um passo do login falhou. Só vira `captcha` se o desafio está NA TELA agora (o caso do `bframe` aberto); a falha de
          // um passo por outro motivo (campo que não existe) continua sendo a falha do passo, mesmo que a página tenha CAPTCHA.
          if (ctx.bloqueio === undefined && (await desafioAntiRoboVisivel(ctx.atual()))) {
            await vistoNoLogin()
            ctx.bloqueio = 'captcha'
            const falho = resultados.find((r) => r.estado === 'falhou')
            if (falho) falho.detalhe = `${falho.detalhe ?? ''} — ${detalheDeCaptchaNoLogin([...ctx.captchaNoLogin], ctx.fotosDoLogin)}`.trim()
          }
          return 'parou'
        }
        const indiceFinal = indiceDaConferencia
        const inicioConferencia = Date.now()
        const { entrou, violacao } = await conferirQueEntrou(ESPERA_DA_ENTRADA_MS)
        if (!entrou && violacao) {
          ctx.bloqueio = 'login'
          Object.assign(resultados[indiceFinal], { estado: 'falhou', ms: Date.now() - inicioConferencia, detalhe: violacao })
          return 'parou'
        }
        if (!entrou) {
          const pg = ctx.atual()
          // O login falhou. Tem CAPTCHA se a página de login tinha (visto durante os passos) ou se o desafio está na tela agora;
          // o invisível nunca aparece na tela, e é justamente o caso que antes saía como `login` genérico.
          const visivelAgora = await desafioAntiRoboVisivel(pg)
          if (visivelAgora) await vistoNoLogin()
          let textoFinal = ''
          try {
            textoFinal = String(await textoDe(pg, undefined))
          } catch {
            textoFinal = ''
          }
          // 25/10, primeira prova de tela da REIN: a URL bate e o texto não (ou o contrário) = a sessão provavelmente abriu e a
          // FICHA é que está errada. Um CAPTCHA que a página de login apenas TEM (o invisível) não decide nesse caso; o desafio
          // na tela agora, sim.
          const diag = diagnosticarEntrada(q, pg.url(), textoFinal, ctx.segredos)
          const captcha = visivelAgora || (ctx.captchaNoLogin.size > 0 && !diag.fichaSuspeita)
          const trecho = mascararTexto(textoFinal.replace(/\s+/g, ' ').trim(), ctx.segredos).slice(0, 240)
          let foto
          try {
            foto = await tirarFoto(ctx, 'falha-login')
          } catch {
            foto = undefined
          }
          ctx.bloqueio = captcha ? 'captcha' : 'login'
          Object.assign(resultados[indiceFinal], {
            estado: 'falhou',
            ms: Date.now() - inicioConferencia,
            detalhe: captcha
              ? `${detalheDeCaptchaNoLogin([...ctx.captchaNoLogin], [...ctx.fotosDoLogin, ...(foto ? [foto] : [])])}. Na tela no fim: ${JSON.stringify(trecho)}`
              : `${diag.detalhe}${!diag.fichaSuspeita && /captcha|rob[oô]|recaptcha/i.test(trecho) ? ' — parece verificação anti-robô, que esta ferramenta não contorna' : ''}${foto ? ` (foto: ${foto})` : ''}`
          })
          return 'parou'
        }
        // BP (AVALIACAO-FECHAMENTO-REIN, 30/10): onde o login deixou o navegador. Na REIN o login é no c5 e o sistema abre no cdn;
        // o plano disse c5 e a primeira prova da QA abriu a tela no host errado. Com a URL de chegada no resultado, a QA abre as
        // telas no host certo (sem a query: o código de handoff viaja nela).
        let chegou = ''
        try {
          const u = new URL(ctx.atual().url())
          chegou = mascararTexto(`${u.origin}${u.pathname}`, ctx.segredos)
        } catch {
          chegou = ''
        }
        Object.assign(resultados[indiceFinal], { estado: 'ok', ms: Date.now() - inicioConferencia, ...(chegou ? { detalhe: `entrou em ${chegou} — abra as telas neste host` } : {}) })
        // O login deu certo: o estado do navegador fica guardado para as próximas provas desta atividade (sem a query da URL).
        if (arquivoDaSessao) {
          try {
            const u = new URL(ctx.atual().url())
            const storageState = await contexto.storageState()
            mkdirSync(dirname(arquivoDaSessao), { recursive: true, mode: 0o700 })
            writeFileSync(arquivoDaSessao, JSON.stringify({ em: new Date().toISOString(), urlDeEntrada: `${u.origin}${u.pathname}`, storageState }), { mode: 0o600 })
          } catch {
            // sem guardar, a próxima prova faz o login inteiro, como antes
          }
        }
      }
      const daProva = fila.filter((f) => f.fase === 'prova')
      return (await rodarOsPassos(ctx, daProva)) ? 'ok' : 'parou'
    })()
    // Depois do teto o navegador já fechou: o que a corrida ainda tentar vai falhar, e essa falha não pode derrubar o processo.
    corrida.catch(() => {})
    try {
      if ((await Promise.race([corrida, estouro])) === 'teto') await dormir(300) // deixa o passo em andamento registrar a falha
    } catch (e) {
      // Qualquer exceção inesperada vira falha visível no primeiro passo ainda não executado, nunca silêncio.
      const pendente = resultados.find((r) => r.estado === 'nao-executado')
      if (pendente) Object.assign(pendente, { estado: 'falhou', detalhe: `erro inesperado do navegador: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}` })
      ctx.bloqueio ??= 'navegador'
    } finally {
      clearTimeout(timer)
    }
    return await fechar()
  } finally {
    // Fecha SEMPRE. Se o close travar, o processo do Chromium é morto na marra.
    if (browser) {
      await Promise.race([browser.close().catch(() => {}), dormir(5000)])
      try {
        browser.process?.()?.kill('SIGKILL')
      } catch {
        // já saiu
      }
    }
  }
}

// Execução direta: `node navegador.mjs <passos.json>`. Importado (pelo teste), não faz nada.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  let codigo = 0
  try {
    const entrada = JSON.parse(readFileSync(process.argv[2], 'utf8'))
    const r = await executarTela(entrada)
    process.stdout.write(`${JSON.stringify({ ok: r.ok, pasta: r.pasta, bloqueio: r.bloqueio })}\n`)
  } catch (e) {
    process.stderr.write(`${mascararTexto(String(e?.stack ?? e)).slice(0, 2000)}\n`)
    codigo = 1
  }
  // Sem `process.exit` um handle esquecido (timer, socket) seguraria o filho vivo depois do resultado.
  process.exit(codigo)
}
