// Spike: sentir a dinâmica de uma conversa fala-para-fala (OpenAI Realtime API)
// com a persona da Mikoshi, FORA do app, sem ferramenta nenhuma.
//
// O que este servidor faz:
//   GET  /        serve a página com microfone (pagina.html)
//   POST /sessao  cria um segredo efêmero na OpenAI com a persona já embutida,
//                 para a página falar direto com a OpenAI por WebRTC. A chave
//                 real (OPENAI_API_KEY) nunca sai daqui.
//
// A chave vem do ambiente ou, no Windows, da variável de usuário no registro
// (a mesma que o teste de TTS usou). A persona é a viva (~/Mikoshi/persona.md).
//
// Rodar:  node scripts/spike-realtime/servidor.mjs   e abrir http://localhost:8787
import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const PORTA = Number(process.env.PORTA || 8787)
const MODELO = process.env.SPIKE_MODELO || 'gpt-realtime-2.1'
const VOZ = process.env.SPIKE_VOZ || 'marin'

function chaveOpenai() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY
  if (process.platform === 'win32') {
    try {
      const v = execSync(
        `powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('OPENAI_API_KEY','User')"`,
        { encoding: 'utf8' },
      ).trim()
      if (v) return v
    } catch {}
  }
  return ''
}

function persona() {
  const vivo = join(homedir(), 'Mikoshi', 'persona.md')
  const semente = join(AQUI, '..', '..', 'ponte', 'persona.md')
  const caminho = existsSync(vivo) ? vivo : semente
  return { caminho, texto: readFileSync(caminho, 'utf8') }
}

// Vozes aceitas pela Realtime API (referência client_secrets, 2026-09). marin e
// cedar são as mais novas e mais naturais; as outras vêm da geração anterior.
const VOZES = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse']

// Preços por 1M de tokens (developers.openai.com/api/docs/pricing, 2026-09-15).
// A página usa isto para somar o custo de cada resposta a partir do `usage`
// que a própria API devolve em response.done.
const MODELOS = {
  'gpt-realtime-2.1': { textoIn: 4, textoCache: 0.4, textoOut: 24, audioIn: 32, audioCache: 0.4, audioOut: 64 },
  'gpt-realtime-2.1-mini': { textoIn: 0.6, textoCache: 0.06, textoOut: 2.4, audioIn: 10, audioCache: 0.3, audioOut: 20 },
}

function instrucoes(textoPersona) {
  return [
    'Você é a Mikoshi, a assistente pessoal do Jean, numa conversa POR VOZ, em tempo real.',
    'Fale sempre em português do Brasil, com sotaque brasileiro natural.',
    'Responda como quem fala, não como quem escreve: frases curtas, sem listas, sem markdown, sem enumerar.',
    'Nesta conversa você NÃO tem ferramentas nem acesso a nada. Se ele pedir algo que exija agir, diga em uma frase o que faria e siga a conversa; não finja que fez.',
    'Pode interromper-se e retomar se ele falar por cima. Pode reagir curto ("hm", "tá", "entendi") quando fizer sentido.',
    '',
    'A seguir, o documento que define o seu jeito de falar. Siga-o:',
    '',
    textoPersona,
  ].join('\n')
}

const CHAVE = chaveOpenai()
if (!CHAVE) {
  console.error('OPENAI_API_KEY ausente (ambiente e registro do usuário).')
  process.exit(2)
}
const PERSONA = persona()
const INSTRUCOES = instrucoes(PERSONA.texto)

/**
 * O estilo (timbre, sotaque, ritmo) não é parâmetro da API: vai como texto
 * nas instruções e o modelo interpreta ao falar. Por isso a página também
 * consegue trocá-lo no meio da conversa (session.update) — a voz, não: essa
 * só muda numa sessão nova.
 */
export function comCamadas(base, { personalidade, estilo }) {
  let texto = base
  const p = (personalidade || '').trim()
  const e = (estilo || '').trim()
  if (p) {
    texto +=
      '\n\nCAMADA DE PERSONALIDADE pedida pelo Jean. Vale ACIMA do documento da persona onde os dois conflitarem ' +
      '(por exemplo na dose de humor e no tom): ' + p +
      '\nContinua valendo o que não conflita: falar curto por voz, não fingir sentimento, não narrar tentativa, relato honesto.'
  }
  if (e) texto += '\n\nESTILO DE VOZ pedido pelo Jean (vale acima de tudo no jeito de FALAR, não muda o que dizer): ' + e
  return texto
}

async function criarSessao({ voz, modelo, personalidade, estilo }) {
  const vozEscolhida = VOZES.includes(voz) ? voz : VOZ
  const modeloEscolhido = MODELOS[modelo] ? modelo : MODELO
  const r = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${CHAVE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session: {
        type: 'realtime',
        model: modeloEscolhido,
        instructions: comCamadas(INSTRUCOES, { personalidade, estilo }),
        output_modalities: ['audio'],
        // Poda automática do histórico: quando a conversa passa do contexto,
        // a API descarta os turnos mais velhos em vez de cobrar tudo de novo.
        truncation: { type: 'retention_ratio', retention_ratio: 0.6 },
        audio: {
          input: {
            transcription: { model: 'gpt-4o-mini-transcribe', language: 'pt' },
            turn_detection: { type: 'semantic_vad', eagerness: 'medium', create_response: true, interrupt_response: true },
          },
          output: { voice: vozEscolhida },
        },
      },
    }),
  })
  const corpo = await r.text()
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${corpo}`)
  const json = JSON.parse(corpo)
  // instrucoesBase volta para a página poder recompor (base + estilo novo) no session.update.
  return {
    segredo: json.value,
    expira: json.expires_at,
    modelo: modeloEscolhido,
    precos: MODELOS[modeloEscolhido],
    voz: vozEscolhida,
    instrucoesBase: INSTRUCOES,
  }
}

function lerJson(req) {
  return new Promise((resolve) => {
    let dados = ''
    req.on('data', (c) => (dados += c))
    req.on('end', () => { try { resolve(JSON.parse(dados || '{}')) } catch { resolve({}) } })
  })
}

const PAGINA = readFileSync(join(AQUI, 'pagina.html'), 'utf8')

createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(PAGINA)
    }
    if (req.method === 'GET' && req.url === '/vozes') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ vozes: VOZES, padrao: VOZ, modelos: Object.keys(MODELOS), modeloPadrao: MODELO }))
    }
    if (req.method === 'POST' && req.url === '/sessao') {
      const pedido = await lerJson(req)
      const s = await criarSessao(pedido)
      console.log(
        `sessão criada (${s.modelo}, voz ${s.voz}` +
          (pedido.personalidade ? `, personalidade: ${String(pedido.personalidade).slice(0, 60)}…` : '') +
          (pedido.estilo ? `, estilo: ${pedido.estilo}` : '') + ')',
      )
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(s))
    }
    res.writeHead(404)
    res.end('não encontrado')
  } catch (e) {
    console.error(e.message)
    res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ erro: e.message }))
  }
}).listen(PORTA, '127.0.0.1', () => {
  console.log(`spike realtime em http://localhost:${PORTA}`)
  console.log(`modelo ${MODELO}, voz ${VOZ}, persona: ${PERSONA.caminho} (${PERSONA.texto.length} chars)`)
})
