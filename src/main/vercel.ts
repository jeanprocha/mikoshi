/**
 * Cliente REST mínimo da Vercel (G.22 fase 4/5, docs/G22-INTEGRACOES-E-ACESSOS.md
 * §2.5 item 3): a Vercel não tem MCP oficial utilizável numa VPS sem
 * navegador (só `mcp.vercel.com`, OAuth, clientes aprovados por eles — o
 * Agent SDK não é um deles). A alternativa aqui é `fetch` direto em
 * `api.vercel.com`, DENTRO do processo da ponte — nunca a CLI `vercel`: a
 * CLI puxaria `--token` para o `argv` do processo filho, legível por `ps`
 * pelo executor (mesmo usuário Unix, sem isolamento — §2.5 item 3 e §2.5
 * item 6).
 *
 * O TOKEN nunca é guardado em variável de módulo nem em `process.env`: quem
 * chama `criarClienteVercel` passa `lerToken`, uma função que ESTE arquivo
 * invoca DE NOVO a cada requisição — o valor vive só durante a chamada de
 * `fetch`, nunca sobrevive entre chamadas. Quem monta `lerToken` de verdade
 * (a ponte) lê `~/acessos/_contas/<conta>.env` na hora.
 *
 * Rotas usadas (conferidas em vercel.com/docs/rest-api, 2026-09-13 — a
 * versão de cada endpoint é parte do path, como a Vercel documenta):
 *  - GET  /v10/projects                                  → projetos()
 *  - GET  /v7/deployments                                → deploys()
 *  - GET  /v13/deployments/{idOrUrl}                      → deployDetalhe() (estado)
 *  - GET  /v3/deployments/{idOrUrl}/events                → deployDetalhe() (eventos de build)
 *  - GET  /v10/projects/{idOrName}/env                    → envNomes()
 *  - POST /v10/projects/{idOrName}/env                    → envDefinir()
 *  - POST /v13/deployments (com `deploymentId`)           → redeploy()
 *  - POST /v10/projects/{projectId}/promote/{deploymentId} → promover()
 *  - POST /v1/projects/{projectId}/rollback/{deploymentId} → rollback()
 *  - POST /v10/projects/{idOrName}/domains                → dominioAdicionar()
 *  - POST /v11/projects                                   → criarProjeto()
 *
 * Time (`slug`) por query string, não `teamId` — o Jean só nos deu o slug
 * (`jeanprochas-projects`, docs/G22... §0/§7); a Vercel aceita os dois.
 */

const BASE_URL = 'https://api.vercel.com'
/** Tamanho de corte para texto de evento de build — evidência é para ler, não para despejar um log inteiro no contexto do modelo. */
const LIMITE_TEXTO_EVENTO = 4000

export type AlvoVercel = 'production' | 'preview' | 'development'

export type ClienteVercelOpcoes = {
  /** Lida NA HORA de cada chamada — nunca guardada aqui. */
  lerToken: () => string
  /** Injetável para teste — produção usa o `fetch` global do Node. */
  fetchFn?: typeof fetch
  /** Slug do time — Jean usa só um: `jeanprochas-projects` (docs/G22 §0/§7). */
  time?: string
}

/**
 * Extrai a mensagem de erro do CORPO da resposta da Vercel (nunca do
 * cabeçalho — cabeçalho pode carregar detalhe de infraestrutura que não é
 * para o modelo ver) e monta uma mensagem em PT-BR com o status HTTP.
 */
async function erroDaResposta(res: Response): Promise<Error> {
  let mensagem = res.statusText || '(sem detalhe)'
  try {
    const corpo = (await res.json()) as { error?: { message?: string; code?: string } }
    if (corpo?.error?.message) mensagem = corpo.error.message
  } catch {
    // corpo não é JSON (ou já foi consumido) — fica com statusText
  }
  return new Error(`a Vercel respondeu ${res.status}: ${mensagem}`)
}

function truncar(t: string, limite = LIMITE_TEXTO_EVENTO): string {
  return t.length > limite ? `${t.slice(0, limite)}\n… (truncado, ${t.length} caracteres no total)` : t
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- o retorno é o objeto literal grande logo abaixo; `ClienteVercel` (no fim do arquivo) É o `ReturnType` desta função, então anotar aqui seria circular.
export function criarClienteVercel(opcoes: ClienteVercelOpcoes) {
  const fetchFn = opcoes.fetchFn ?? fetch
  const time = opcoes.time ?? 'jeanprochas-projects'

  /**
   * Chamada crua — o TOKEN é lido aqui, no instante da chamada, e usado só
   * neste escopo de função (nunca atribuído a nada fora dele).
   */
  async function chamar<T>(
    caminho: string,
    { method = 'GET', body, query }: { method?: string; body?: unknown; query?: Record<string, string> } = {}
  ): Promise<T> {
    const token = opcoes.lerToken()
    const params = new URLSearchParams({ slug: time, ...(query ?? {}) })
    const url = `${BASE_URL}${caminho}?${params.toString()}`
    const res = await fetchFn(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    })
    if (!res.ok) throw await erroDaResposta(res)
    // Alguns endpoints (rollback, promote) respondem 200 sem corpo JSON útil.
    const texto = await res.text()
    if (!texto) return {} as T
    try {
      return JSON.parse(texto) as T
    } catch {
      return {} as T
    }
  }

  return {
    /** GET /v10/projects — lista os projetos do time. */
    async projetos(): Promise<Array<{ id: string; name: string; framework: string | null }>> {
      const r = await chamar<{ projects?: Array<{ id: string; name: string; framework: string | null }> }>(
        '/v10/projects'
      )
      return r.projects ?? []
    },

    /**
     * GET /v9/projects/{idOrName} + GET /v7/deployments?projectId= — deploys de
     * um projeto, mais recentes primeiro. O projeto é resolvido ANTES: com
     * `app=<nome>` um nome errado devolve lista vazia em vez de 404 (visto no
     * teste na VPS, 2026-09-13), e "nenhum deploy" seria lido como fato.
     */
    async deploys(
      projeto: string,
      limite = 10
    ): Promise<
      Array<{ uid: string; url: string; state: string; created: number; target: string | null; commit: string | null }>
    > {
      const p = await chamar<{ id: string }>(`/v9/projects/${encodeURIComponent(projeto)}`)
      const r = await chamar<{
        deployments?: Array<{
          uid: string
          url: string
          state: string
          created: number
          target: string | null
          meta?: { githubCommitSha?: string }
        }>
      }>('/v7/deployments', { query: { projectId: p.id, limit: String(limite) } })
      // `commit` (G.22): o sha do deploy vindo do Git — é por ele que
      // `concluir_atividade` confere que o merge da atividade chegou ao ar.
      return (r.deployments ?? []).map(({ uid, url, state, created, target, meta }) => ({
        uid,
        url,
        state,
        created,
        target: target ?? null,
        commit: meta?.githubCommitSha ?? null
      }))
    },

    /**
     * Estado + eventos de build de um deploy — a evidência que a arquiteta
     * lê para saber se "ficou verde" (G.22 §2.4). Texto de cada evento
     * truncado: é para ler o suficiente, não para despejar log inteiro.
     */
    async deployDetalhe(
      idOuUrl: string
    ): Promise<{ estado: string; url: string; eventos: Array<{ tipo: string; texto: string }> }> {
      const detalhe = await chamar<{ readyState?: string; state?: string; url?: string }>(
        `/v13/deployments/${encodeURIComponent(idOuUrl)}`
      )
      const eventosBrutos = await chamar<Array<{ type?: string; text?: string; payload?: { text?: string } }>>(
        `/v3/deployments/${encodeURIComponent(idOuUrl)}/events`
      )
      const eventos = (Array.isArray(eventosBrutos) ? eventosBrutos : []).map((e) => ({
        tipo: e.type ?? '(sem tipo)',
        texto: truncar(String(e.text ?? e.payload?.text ?? ''))
      }))
      return {
        estado: detalhe.readyState ?? detalhe.state ?? '(desconhecido)',
        url: detalhe.url ?? idOuUrl,
        eventos
      }
    },

    /**
     * GET /v10/projects/{idOrName}/env — SÓ nomes e alvos (§2.5 item 3: "só
     * nomes e alvos, nunca valores"). `value` é descartado aqui dentro, antes
     * de qualquer retorno — mesmo que a API mande o campo (ela não manda por
     * padrão sem `?decrypt=true`, que esta função nunca pede).
     */
    async envNomes(
      projeto: string
    ): Promise<Array<{ key: string; target: string[]; type: string }>> {
      const r = await chamar<{
        envs?: Array<{ key: string; target?: string[]; type: string; value?: string }>
      }>(`/v10/projects/${encodeURIComponent(projeto)}/env`)
      return (r.envs ?? []).map(({ key, target, type }) => ({ key, target: target ?? [], type }))
    },

    /** POST /v10/projects/{idOrName}/env — define (cria/atualiza) uma variável. */
    async envDefinir(
      projeto: string,
      key: string,
      value: string,
      targets: AlvoVercel[]
    ): Promise<{ ok: true }> {
      await chamar(`/v10/projects/${encodeURIComponent(projeto)}/env`, {
        method: 'POST',
        // `upsert=true`: sem isso a Vercel recusa com ENV_ALREADY_EXISTS quando a
        // chave já existe no alvo — "definir" tem que servir para atualizar.
        query: { upsert: 'true' },
        body: { key, value, type: 'encrypted', target: targets }
      })
      return { ok: true }
    },

    /**
     * POST /v13/deployments com `deploymentId` — a forma documentada de
     * "redeploy": busca o deploy original primeiro (para herdar nome/alvo,
     * campos exigidos pelo endpoint de criação) e cria um novo a partir dele.
     */
    async redeploy(deployId: string): Promise<{ uid: string; url: string }> {
      const original = await chamar<{ name?: string; target?: string | null }>(
        `/v13/deployments/${encodeURIComponent(deployId)}`
      )
      const r = await chamar<{ id?: string; uid?: string; url?: string }>('/v13/deployments', {
        method: 'POST',
        body: {
          name: original.name ?? deployId,
          deploymentId: deployId,
          target: original.target ?? undefined
        }
      })
      return { uid: r.id ?? r.uid ?? '', url: r.url ?? '' }
    },

    /** POST /v10/projects/{projectId}/promote/{deploymentId} — aponta produção para este deploy. */
    async promover(projeto: string, deployId: string): Promise<{ ok: true }> {
      await chamar(`/v10/projects/${encodeURIComponent(projeto)}/promote/${encodeURIComponent(deployId)}`, {
        method: 'POST',
        body: {}
      })
      return { ok: true }
    },

    /** POST /v1/projects/{projectId}/rollback/{deploymentId} — volta produção para um deploy anterior. */
    async rollback(projeto: string, deployId: string): Promise<{ ok: true }> {
      await chamar(`/v1/projects/${encodeURIComponent(projeto)}/rollback/${encodeURIComponent(deployId)}`, {
        method: 'POST',
        body: {}
      })
      return { ok: true }
    },

    /** POST /v10/projects/{idOrName}/domains — associa um domínio já existente ao projeto (nunca compra). */
    async dominioAdicionar(projeto: string, dominio: string): Promise<{ ok: true }> {
      await chamar(`/v10/projects/${encodeURIComponent(projeto)}/domains`, {
        method: 'POST',
        body: { name: dominio }
      })
      return { ok: true }
    },

    /** POST /v11/projects — cria um projeto novo ligado a um repositório do GitHub. */
    async criarProjeto(
      nome: string,
      opts: { repo: string; framework?: string; rootDirectory?: string }
    ): Promise<{ id: string; name: string }> {
      const r = await chamar<{ id: string; name: string }>('/v11/projects', {
        method: 'POST',
        body: {
          name: nome,
          gitRepository: { type: 'github', repo: opts.repo },
          ...(opts.framework ? { framework: opts.framework } : {}),
          ...(opts.rootDirectory ? { rootDirectory: opts.rootDirectory } : {})
        }
      })
      return r
    }
  }
}

export type ClienteVercel = ReturnType<typeof criarClienteVercel>
