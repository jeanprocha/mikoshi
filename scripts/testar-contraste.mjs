/**
 * G.14 onda 1, item 1 (docs/G14-REVISAO-DO-FRONTEND.md §2 item 3,
 * docs/G14-AUDITORIA.md §1): a régua de contraste. Lê a paleta do
 * frontmatter do DESIGN.md — a fonte única dos tokens `--mk-*` — e mede cada
 * par texto/fundo da tabela da auditoria contra o WCAG: 4,5:1 para texto,
 * 3:1 só para rótulo ≥18px (ou ≥14px bold) e ícone. Os pares marcados
 * "corrigido" eram os REPROVA/falha da auditoria; ficam aqui para nunca mais
 * regredir — e os que já passavam ficam também, porque um ajuste de token
 * amanhã pode quebrar um par que ninguém está olhando.
 *
 * Fora desta régua, de propósito: o par Ferro/Tecla da tecla vazia
 * (G14-AUDITORIA achados #20/#21, 1,50:1) — não está na lista de contraste
 * da onda 1 (docs/G14-REVISAO-DO-FRONTEND.md pediu #18/#19, #22, #23, #24,
 * #26, #69, não #20/#21) e pertence à fileira de fases, território do
 * agente que refez o card FASES; a correção de verdade é a trilha de pontos
 * que não desenha mais teclas vazias, "resolve #20/#21 de graça"
 * (G14-AUDITORIA, "Ordem sugerida de ondas").
 *
 *   npm run test:contraste
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
// Checkout novo no Windows traz o DESIGN.md em CRLF, e o parser do frontmatter separa por \n.
const designMd = readFileSync(join(raiz, 'DESIGN.md'), 'utf8').replace(/\r\n/g, '\n')

// --- Um parser mínimo, só para o bloco `colors:` do frontmatter ----------
// Não puxamos `js-yaml` (dependência transitiva de outra ferramenta, nunca
// declarada pelo projeto) para ler um punhado de linhas `chave: "valor"`
// sempre no mesmo formato — um parser de árvore YAML de verdade seria mais
// código do que o problema pede.
function lerCores(md) {
  const frontmatter = md.match(/^---\n([\s\S]*?)\n---/)
  if (!frontmatter) throw new Error('DESIGN.md sem frontmatter')
  const linhas = frontmatter[1].split('\n')
  const inicio = linhas.findIndex((l) => l.trim() === 'colors:')
  if (inicio === -1) throw new Error('frontmatter do DESIGN.md sem bloco colors:')
  const cores = {}
  for (let i = inicio + 1; i < linhas.length; i++) {
    const linha = linhas[i]
    if (!/^ {2}\S/.test(linha)) break // saiu do bloco — próxima chave de topo (typography:, ...)
    const m = linha.match(/^ {2}([\w-]+):\s*"(.+)"\s*$/)
    if (m) cores[m[1]] = m[2]
  }
  return cores
}
const CORES = lerCores(designMd)

// Literais que vivem só em `components:` do frontmatter — fundos de estado
// que não têm token de cor próprio em `colors:` (o fundo de uma tecla-ok,
// por exemplo, nunca é reaproveitado fora dela). Mantidos IGUAIS ao
// DESIGN.md; se ele mudar, este arquivo precisa mudar junto — é o preço de
// não escrever um parser da árvore inteira por meia dúzia de hex.
const LITERAIS = {
  'tecla-ok-fundo': '#1d2a22',
  'tecla-curso-fundo': '#2e2913',
  'chave-primaria-texto': '#1a0d04',
  'chave-perigo-fundo': '#2a1a1a',
  'chave-perigo-texto': '#fca5a5',
  'chave-acao-texto': '#ffffff'
}

function cor(nome) {
  if (CORES[nome]) return CORES[nome]
  if (LITERAIS[nome]) return LITERAIS[nome]
  throw new Error(`testar-contraste: cor desconhecida "${nome}" (nem colors:, nem LITERAIS)`)
}

// --- WCAG: luminância relativa + razão de contraste -----------------------
function paraLinear(c) {
  c /= 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}
function hexParaRgb(hex) {
  const h = hex.replace('#', '')
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: 1
  }
}
function rgbaParaRgb(str) {
  const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/)
  if (!m) throw new Error(`testar-contraste: cor não reconhecida "${str}"`)
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] != null ? +m[4] : 1 }
}
function paraRgb(c) {
  return c.startsWith('#') ? hexParaRgb(c) : rgbaParaRgb(c)
}
function luminancia(rgb) {
  return 0.2126 * paraLinear(rgb.r) + 0.7152 * paraLinear(rgb.g) + 0.0722 * paraLinear(rgb.b)
}
function razao(corA, corB) {
  const la = luminancia(paraRgb(corA))
  const lb = luminancia(paraRgb(corB))
  const [maior, menor] = la > lb ? [la, lb] : [lb, la]
  return (maior + 0.05) / (menor + 0.05)
}
/** Compõe uma cor com alpha (rgba() do token, ou opacity do CSS) sobre um fundo sólido — o que o navegador pinta de verdade quando o texto/fundo não é 100% opaco. */
function sobre(corFg, opacidade, corBg) {
  const fg = paraRgb(corFg)
  const bg = paraRgb(corBg)
  const a = opacidade * fg.a
  const misturar = (cf, cb) => Math.round(cf * a + cb * (1 - a))
  return `#${[misturar(fg.r, bg.r), misturar(fg.g, bg.g), misturar(fg.b, bg.b)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`
}

// --- Os pares (G14-AUDITORIA.md §1) ---------------------------------------
// `fgOpacidade` só quando o texto em si é translúcido (Branco de Serigrafia
// a 0,8, `.mk-serigrafia`) — o rgba() de um token como `balao-fundo` já
// carrega o próprio alpha e não precisa do campo.
const PARES = [
  {
    rotulo: 'pin sobre painel (.mk-pin — turno, modelo, "há mm:ss")',
    fg: cor('cinza-rotulo'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'tabela §1 #1'
  },
  {
    rotulo: 'pin sobre cartão (.mk-pin dentro de .mk-cartao)',
    fg: cor('cinza-rotulo'),
    bg: cor('cartao'),
    minimo: 4.5,
    achado: 'tabela §1 #2'
  },
  {
    rotulo: 'Cinza Discreto sobre painel (só rótulo ≥18px/bold ou ícone — ex.: .mk-chave-fantasma)',
    fg: cor('cinza-discreto'),
    bg: cor('painel'),
    minimo: 3,
    achado: 'tabela §1 #3, exceção ícone/rótulo grande — achado #25'
  },
  {
    rotulo: 'placeholder do campo (.mk-campo::placeholder)',
    fg: cor('cinza-rotulo'),
    bg: cor('campo'),
    minimo: 4.5,
    achado: 'achado #18 — corrigido, era Cinza Ocioso (2,48:1, reprovava)'
  },
  {
    rotulo: 'aba inativa do espelho (.mk-espelho-aba — EXECUÇÃO/DOCUMENTO)',
    fg: cor('cinza-rotulo'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'achado #22 — corrigido, era Cinza Ocioso (2,25:1, reprovava)'
  },
  {
    rotulo: 'estado vazio do espelho (.mk-espelho-vazio)',
    fg: cor('cinza-rotulo'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'achado #22 — corrigido, era Cinza Ocioso'
  },
  {
    rotulo: 'linha estacionada do espelho (.mk-espelho-estacionado)',
    fg: cor('cinza-rotulo'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'achado #22 — corrigido, era Cinza Discreto (3,60:1, reprovava)'
  },
  {
    rotulo: 'aba de conversa/documento inativa (.mk-aba-titulo)',
    fg: cor('cinza-rotulo'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'achado #24 — corrigido, era Cinza Discreto (3,60:1, reprovava)'
  },
  {
    rotulo: 'aba de conversa/documento ATIVA (.mk-aba-ativa .mk-aba-titulo)',
    fg: cor('texto'),
    bg: cor('tecla'),
    minimo: 4.5,
    achado: 'achado #36 — corrigido, era Prata (ok, mas a régua fica explícita)'
  },
  {
    rotulo: '"AJUSTES" (.ilha-ajustes-titulo)',
    fg: cor('cinza-rotulo'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'achado #24 — corrigido, era Cinza Discreto (3,60:1, reprovava)'
  },
  {
    rotulo: 'título de seção serigrafado sobre painel (.mk-serigrafia — FASES, PENDÊNCIAS, MICROFONE, SISTEMA, ATIVIDADE...)',
    fg: cor('branco-serigrafia'),
    fgOpacidade: 0.8,
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'tabela §1 #8; achado #23 (MICROFONE/SISTEMA/ATIVIDADE/FASES passam a usar esta classe)'
  },
  {
    rotulo: 'título de seção serigrafado sobre cartão (.mk-serigrafia)',
    fg: cor('branco-serigrafia'),
    fgOpacidade: 0.8,
    bg: cor('cartao'),
    minimo: 4.5,
    achado: 'tabela §1 #9'
  },
  {
    rotulo: '"✗ negado" no chat (App.tsx, marcador de uma linha em PENDÊNCIAS)',
    fg: cor('branco-serigrafia'),
    fgOpacidade: 0.8,
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'achado #69 — corrigido e unificado, era Cinza Ocioso (2,03:1, reprovava)'
  },
  {
    rotulo: '"✗ negado" no cartão de confirmação (ToolCard.tsx)',
    fg: cor('branco-serigrafia'),
    fgOpacidade: 0.8,
    bg: cor('cartao'),
    minimo: 4.5,
    achado: 'achado #69 — já estava certo; unificado com o do chat'
  },
  {
    rotulo: 'número de página do pdf (.mk-documento-pdf-numero)',
    fg: cor('cinza-rotulo'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'achado #26 — corrigido, era Cinza Discreto (3,60:1, reprovava)'
  },
  {
    rotulo: 'chave (.mk-chave — texto Prata sobre o corpo Tecla)',
    fg: cor('prata'),
    bg: cor('tecla'),
    minimo: 4.5,
    achado: 'tabela §1 #7'
  },
  {
    rotulo: 'chave-perigo (interromper/encerrar — texto sobre o fundo vermelho-escuro)',
    fg: cor('chave-perigo-texto'),
    bg: cor('chave-perigo-fundo'),
    minimo: 4.5,
    achado: 'tabela §1 #10'
  },
  {
    rotulo: 'chave-primaria (PERMITIR — texto escuro sobre Laranja de Espera)',
    fg: cor('chave-primaria-texto'),
    bg: cor('laranja-espera'),
    minimo: 4.5,
    achado: 'tabela §1 #11'
  },
  {
    rotulo: 'tecla-ok (fase concluída — Verde sobre o próprio fundo)',
    fg: cor('verde-feito'),
    bg: cor('tecla-ok-fundo'),
    minimo: 4.5,
    achado: 'tabela §1 #12'
  },
  {
    rotulo: 'tecla-curso (fase em curso — Dourado sobre o próprio fundo)',
    fg: cor('dourado-trabalho'),
    bg: cor('tecla-curso-fundo'),
    minimo: 4.5,
    achado: 'tabela §1 #13'
  },
  {
    rotulo: 'chave-acao (Enviar — branco sobre Ciano Sólido)',
    fg: cor('chave-acao-texto'),
    bg: cor('ciano-solido'),
    minimo: 4.5,
    achado: 'tabela §1 #14'
  },
  {
    rotulo: 'balão do Jean (balao-texto sobre o fundo translúcido do balão, sobre o painel)',
    fg: cor('balao-texto'),
    // O fundo do balão já é ele mesmo um composto (rgba sobre o painel) —
    // resolvido aqui, não no campo `fgOpacidade` (que é para o TEXTO).
    bg: sobre(cor('balao-fundo'), 1, cor('painel')),
    minimo: 4.5,
    achado: 'tabela §1 #15'
  },
  {
    rotulo: 'serigrafia laranja sobre painel (nome da ferramenta no ToolCard, opacity:1 — não usa o 0,8 do .mk-serigrafia)',
    fg: cor('laranja-espera'),
    bg: cor('painel'),
    minimo: 4.5,
    achado: 'tabela §1 #16'
  },
  {
    rotulo: 'serigrafia laranja sobre cartão',
    fg: cor('laranja-espera'),
    bg: cor('cartao'),
    minimo: 4.5,
    achado: 'tabela §1 #16'
  },
  {
    rotulo: 'Ciano de Sinal sobre painel (ícone ativo da dock — só ícone)',
    fg: cor('ciano-sinal'),
    bg: cor('painel'),
    minimo: 3,
    achado: 'tabela §1 #17, exceção ícone'
  }
]

let total = 0
let falhou = 0
for (const par of PARES) {
  total++
  const corTexto =
    par.fgOpacidade != null && par.fgOpacidade < 1 ? sobre(par.fg, par.fgOpacidade, par.bg) : par.fg
  const r = razao(corTexto, par.bg)
  const ok = r >= par.minimo
  if (!ok) falhou++
  console.log(
    `${ok ? 'OK    ' : 'FALHOU'} ${r.toFixed(2)}:1 (mínimo ${par.minimo}:1) — ${par.rotulo} [${par.achado}]`
  )
}

console.log(`\n${total - falhou}/${total} pares passaram`)
if (falhou) process.exit(1)
