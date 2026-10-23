/**
 * O contexto do projeto que a Arquiteta recebe ao começar cada sessão
 * (2026-10-22, achados da fase 0 da REIN). Três partes, nesta ordem:
 *
 * 1. As regras do projeto — o `CLAUDE.md` da pasta do projeto. A sessão da
 *    Arquiteta não carrega `CLAUDE.md` nenhum (a ponte não passa
 *    `settingSources`), então na 0.1a ela planejou abrir o `.env` e
 *    escreveu o IP do proxy na SPEC: as duas regras estavam ali e ela nunca
 *    as tinha lido.
 * 2. As decisões em vigor — o que o Jean decidiu para o projeto e que muda
 *    como se lê um pedido ("por ora todo teste é com o usuário Suporte").
 *    Ele escreve na mikoshi-web (Configuração → Decisões em vigor), que
 *    grava `~/acessos/<apelido>/decisoes.json`. Sem isso, "com o suporte"
 *    virou "o time acompanhado pelo suporte" na 0.4c.
 * 3. As últimas atividades — título, data, estado e o primeiro parágrafo do
 *    "## Resultado" de cada uma, com a pasta para ler o resto. Na 0.3 ela
 *    gastou duas fases provando de novo o que a 0.2 tinha acabado de provar.
 *
 * Tudo com teto de tamanho: o bloco entra em TODO turno (é prompt de
 * sistema), e o custo fixo da Arquiteta já é a maior parte do custo dela.
 */
import { join } from 'path'

export type DecisaoDoProjeto = {
  id: string
  /** Uma frase, como o Jean escreveu. */
  texto: string
  /** AAAA-MM-DD. */
  desde: string
}

type Fs = {
  existsSync: (p: string) => boolean
  readFileSync: (p: string, enc: 'utf8') => string
  readdirSync: (p: string) => string[]
}

/** O `CLAUDE.md` de projeto tem até 80 linhas pelo padrão; 8 mil caracteres cobrem com folga. */
const LIMITE_REGRAS = 8000
const LIMITE_DECISAO = 400
const MAX_DECISOES = 20
const MAX_ATIVIDADES = 6
const LIMITE_RESULTADO = 600

/** As decisões gravadas pela mikoshi-web. Arquivo ausente ou estragado = nenhuma (nunca derruba a sessão). */
export function lerDecisoes(home: string, apelido: string, fs: Pick<Fs, 'existsSync' | 'readFileSync'>): DecisaoDoProjeto[] {
  const arq = join(home, 'acessos', apelido, 'decisoes.json')
  if (!fs.existsSync(arq)) return []
  try {
    const bruto = JSON.parse(fs.readFileSync(arq, 'utf8')) as { decisoes?: unknown }
    const lista = Array.isArray(bruto?.decisoes) ? bruto.decisoes : []
    return lista
      .filter(
        (d): d is DecisaoDoProjeto =>
          !!d && typeof (d as DecisaoDoProjeto).texto === 'string' && (d as DecisaoDoProjeto).texto.trim() !== ''
      )
      .map((d) => ({ id: String(d.id ?? ''), texto: d.texto.trim().slice(0, LIMITE_DECISAO), desde: String(d.desde ?? '') }))
      .slice(0, MAX_DECISOES)
  } catch {
    return []
  }
}

/**
 * O primeiro parágrafo do último "## Resultado" do histórico — é o resumo que a
 * própria Arquiteta escreveu ao fechar. Atividade cancelada fecha com
 * "## Cancelada", e o motivo também é evidência ("a premissa caiu").
 */
export function resultadoDoHistorico(historico: string): string {
  const partes = historico.split(/^## (?:Resultado|Cancelada)[^\n]*\n/m)
  if (partes.length < 2) return ''
  const corpo = partes[partes.length - 1]!.replace(/^\s+/, '')
  const paragrafo = corpo.split(/\n\s*\n|\n## /)[0]!.trim().replace(/\s+/g, ' ')
  return paragrafo.length > LIMITE_RESULTADO ? `${paragrafo.slice(0, LIMITE_RESULTADO)}…` : paragrafo
}

type AtividadeArquivada = { titulo: string; estado: string; quando: string; pasta: string; resultado: string }

/** As últimas atividades do projeto já arquivadas em `~/backlog`, da mais recente para a mais antiga. */
export function ultimasAtividades(home: string, apelido: string, fs: Fs): AtividadeArquivada[] {
  const backlog = join(home, 'backlog')
  if (!fs.existsSync(backlog)) return []
  const itens: AtividadeArquivada[] = []
  for (const nome of fs.readdirSync(backlog)) {
    if (!nome.startsWith(`${apelido}-`)) continue
    const pasta = join(backlog, nome)
    try {
      const a = JSON.parse(fs.readFileSync(join(pasta, 'atividade.json'), 'utf8')) as Record<string, unknown>
      if (a.apelido !== undefined && a.apelido !== apelido) continue
      const quando = String(a.concluidaEm ?? a.criadaEm ?? '')
      const historico = join(pasta, 'historico.md')
      itens.push({
        titulo: String(a.titulo ?? nome),
        estado: String(a.estado ?? '?'),
        quando,
        pasta,
        resultado: fs.existsSync(historico) ? resultadoDoHistorico(fs.readFileSync(historico, 'utf8')) : ''
      })
    } catch {
      // pasta sem atividade.json legível: não é uma atividade arquivada, fica de fora
    }
  }
  return itens.sort((x, y) => y.quando.localeCompare(x.quando)).slice(0, MAX_ATIVIDADES)
}

/**
 * O bloco do prompt de sistema. Vazio quando não há nada (projeto novo, sem
 * `CLAUDE.md`, sem decisão e sem histórico): o prompt fica igual ao de antes.
 */
export function blocoContextoDoProjeto(
  projeto: { apelido?: string; pasta?: string; repositorios?: { nome: string; pasta: string }[] } | null | undefined,
  home: string,
  fs: Fs
): string {
  if (!projeto?.apelido || !projeto.pasta) return ''
  const partes: string[] = []

  const claude = join(projeto.pasta, 'CLAUDE.md')
  if (fs.existsSync(claude)) {
    let regras = fs.readFileSync(claude, 'utf8').trim()
    if (regras.length > LIMITE_REGRAS) regras = `${regras.slice(0, LIMITE_REGRAS)}\n…(cortado: leia o resto em ${claude})`
    if (regras) {
      partes.push(
        `### As regras do projeto (\`${claude}\`)\n\nValem para tudo o que você escreve — SPEC, PLAN, registro, relato — e para tudo o que você manda fazer. Antes de pedir o ok da SPEC, confira o texto contra elas.\n\n${regras}`
      )
    }
  }

  const decisoes = lerDecisoes(home, projeto.apelido, fs)
  if (decisoes.length) {
    const linhas = decisoes.map((d) => `- ${d.desde ? `(${d.desde}) ` : ''}${d.texto}`).join('\n')
    partes.push(
      `### Decisões em vigor (o Jean registrou em Configuração → Decisões em vigor)\n\nValem até ele tirar da lista. Leia o pedido à luz delas: uma palavra do pedido que uma decisão explica não se reinterpreta. Pedido que contradiz uma decisão: pergunte antes de seguir. Decisão que diverge de uma regra do CLAUDE.md acima: vale a decisão (é do Jean e mais recente), e diga no registro qual regra ela deixou de lado. Se o Jean disser, numa resposta ou devolução, uma regra que vale além desta atividade, sugira que ele a registre ali — você não escreve nessa lista.\n\n${linhas}`
    )
  }

  const atividades = ultimasAtividades(home, projeto.apelido, fs)
  if (atividades.length) {
    const linhas = atividades
      .map((a) => `- **${a.titulo}** — ${a.estado}, ${a.quando.slice(0, 10)}. ${a.resultado || '(sem resultado registrado)'} Pasta: \`${a.pasta}\``)
      .join('\n')
    partes.push(
      `### As últimas atividades deste projeto\n\nO que elas provaram vale como evidência: não refaça uma conferência que uma delas acabou de fazer, cite-a (e leia o \`historico.md\` da pasta se precisar do detalhe). O que mudou depois dela, sim, se confere de novo.\n\n${linhas}`
    )
  }

  const mapas = mapasDeTeste(projeto, fs)
  if (mapas.length) {
    partes.push(
      `### O mapa de testes do projeto (por área do produto)\n\nUse para escolher o \`escopo_de_teste\` do plano: os argumentos vão no fim do comando de teste do repositório. A suíte inteira só quando a mudança atravessa o sistema.\n\n${mapas.join('\n')}`
    )
  }

  return partes.length ? `\n\n## Contexto do projeto ${projeto.apelido}\n\n${partes.join('\n\n')}` : ''
}

/**
 * O `mapaDeTestes` (2026-10-23) dos `ambientes.json` da raiz e de cada repositório, em linhas
 * "- repositório (ambiente) · área: argumentos". Lido cru, sem a validação de `ambientes.ts`: aqui é só para
 * mostrar, e um arquivo com defeito não pode derrubar o contexto.
 */
function mapasDeTeste(projeto: { pasta?: string; repositorios?: { nome: string; pasta: string }[] }, fs: Fs): string[] {
  const pastas = [{ nome: 'raiz', pasta: projeto.pasta ?? '' }, ...(projeto.repositorios ?? [])].filter((p) => p.pasta)
  const linhas: string[] = []
  for (const p of pastas) {
    for (const rel of ['docs/.IA/environment/ambientes.json', '.IA/environment/ambientes.json']) {
      const arq = join(p.pasta, rel)
      if (!fs.existsSync(arq)) continue
      try {
        const ambientes = JSON.parse(fs.readFileSync(arq, 'utf8')) as Record<string, { mapaDeTestes?: Record<string, unknown> }>
        for (const [amb, v] of Object.entries(ambientes)) {
          for (const [area, args] of Object.entries(v?.mapaDeTestes ?? {})) {
            if (typeof args === 'string') linhas.push(`- ${p.nome} (${amb}) · ${area}: \`${args}\``)
          }
        }
      } catch {
        // arquivo com defeito: fica de fora do contexto
      }
      break
    }
  }
  return linhas
}
