/**
 * O modelo dos três ambientes do DKT (docs/G8.8-AMBIENTE-DKT.md,
 * docs/G8.8-LEVANTAMENTO.md) — Fase 2 do plano G.8.8a.
 *
 * Dois arquivos vivem na VPS, dentro do projeto DKT, os dois FORA do git:
 *
 * - `.IA/environment/ambientes.json` — sem segredo, legível pela agente.
 *   Descreve homologação e produção: onde ficam (`host` do `~/.ssh/config`,
 *   `pasta`), qual branch é a base, e (quando existe) o NOME da credencial de
 *   banco a procurar em `.env.ambientes`. `banco` ausente é o caso de
 *   produção: sem consulta SQL direta.
 * - `.env.ambientes` — segredos, escritos só pelo Jean (nunca pela agente).
 *   `VPN_USUARIO`/`VPN_SENHA` e `HOMOLOGACAO_DB_*`. O regex de segredo do
 *   piso do envelope (`\.env\b`) já casa este nome — quem lê os VALORES é o
 *   script da ponte que implementa a ferramenta `consultar_ambiente`, um
 *   processo fora da sessão sandboxed; esta função só existe para ele chamar.
 *
 * Os valores REAIS de `host`/`pasta` ainda não existem (docs/G8.8-LEVANTAMENTO
 * .md §4/§6): faltam os aliases SSH e a autorização de chave nos servidores da
 * DKT. Isso não bloqueia este arquivo — aqui os valores só aparecem em
 * fixtures de teste (`scripts/testar-ambientes.mjs`).
 */
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { tokenizar } from './comando'
import { decidir, type Decisao } from './envelope'
import { pastaIA } from './pastaIA'
import type { PassoDaFichaAposOMerge, PlanoDaFichaAposOMerge, ConferenciaDaFichaAposOMerge, PublicacaoDaFicha } from './receitaDePublicacao'
export type { PublicacaoDaFicha } from './receitaDePublicacao'
// A costura única da instância do executor (recusas e `nomes-do-ambiente.json`): `ponte/ambiente.mjs` só importa deste bundle.
export * from './instanciaDoExecutor'
// B3b: o que a CLI da VPS (`ponte/ambiente-b3b.mjs`) divide com as ferramentas de envio, dados de teste e legado; só funções e tipos.
export * from './escritasNaVps'

export type Ambiente = {
  /** Alias do `~/.ssh/config` da VPS. */
  host: string
  /** Pasta do projeto naquele servidor. */
  pasta: string
  /** Branch que aquele ambiente reflete (`develop`, `master`). */
  branchBase: string
  /**
   * Ausente = sem consulta SQL direta (produção). Presente = nome da chave em
   * `.env.ambientes` que guarda `HOST/PORT/NAME/USER/PASS` daquele banco.
   */
  banco?: { credencial: string }
  /** Raízes adicionais de LEITURA fora de `pasta` (ex.: `/var/log/nginx`). */
  leituraExtra?: string[]
  /**
   * Comandos que ESTE projeto aceita como "rodar os testes" (G23 §2,
   * docs/G23-REVIEW-AVALIADO-E-TESTES.md), além dos corredores comuns que
   * `src/main/comandosDeTeste.ts` já reconhece (`npm test`, `pytest`, etc.).
   * Aceito por IGUALDADE EXATA do comando normalizado, ou com argumentos simples no fim quando ele termina num corredor comum (2026-10-22, `argumentosParaCorredor`) —
   * então serve para o comando de teste peculiar de um projeto (ex.: um
   * script próprio que não bate nenhum corredor comum). Opcional: ausente é
   * "nenhum extra", e os corredores comuns continuam valendo do mesmo jeito.
   */
  comandosDeTeste?: string[]
  /**
   * Comandos de VERIFICAÇÃO que o revisor do review final também pode rodar (2026-10-25): typecheck, lint, contagem de
   * exceções, conferência de telas — o que não é "a suíte" mas é checagem do projeto. Nos reviews de 24/10 o revisor
   * escreveu "types:check / lint / excecoes:contar / conferir:telas fora do escopo aprovado": o escopo de teste do plano
   * só nomeia testes, e a verificação declarada aqui ficava sem dono. Mesma regra de `comandosDeTeste` (igualdade do texto
   * normalizado, ou argumentos simples no fim quando termina num corredor comum, sem cauda de shell). Opcional: ausente é
   * "nenhuma verificação declarada", e nada muda. Desde o G.29 (bloco 1, 27/10) o harness também os roda ANTES e DEPOIS de
   * cada fase do techlead, como linha de base e cobrança em `julgar_fase`: declare só o que é barato e não reescreve
   * arquivos (nada de `eslint --fix`).
   */
  comandosDeVerificacao?: string[]
  /**
   * O mapa de testes do projeto por área do produto (2026-10-23): "cliente" → "--filter=Cliente", "arquitetura" →
   * "--testsuite=Arquitetura". A Arquiteta lê no contexto do projeto e escolhe por área o escopo da fase de teste
   * (`escopo_de_teste` do plano). Opcional.
   */
  mapaDeTestes?: Record<string, string>
  /**
   * O `.env` de TESTE do repositório, gerado pela PLATAFORMA (decisão do Jean, 2026-10-25) — ver `src/main/envDeTeste.ts`.
   * O caso real: a suíte da Api (Laravel) rodava sem `.env` e "passava" com ~1.240 avisos em 1.273 testes, onde os erros
   * reais se perdiam; os agentes não podem criar `.env` (piso do envelope, e está certo). Aqui o projeto declara de onde
   * copiar (`base`, um arquivo versionado no repositório, em geral `.env.example`) e o que sobrescrever (`valores`); o
   * `APP_KEY` vazio do base ganha uma chave aleatória. SEM SEGREDO: só valor de teste (sqlite em memória, driver `array`…).
   * Opcional: ausente é "a plataforma não cria `.env`", como sempre.
   */
  envDeTeste?: { base: string; valores?: Record<string, string> }
  /**
   * Como este PROJETO nomeia branch — texto curto, em prosa, para a arquiteta
   * ler (G.8.8a, ajuste do nome fixo `mikoshi/<slug>`). Ex.: "feat/<slug> para
   * funcionalidade, fix/<slug> para correção, slug em kebab-case".
   *
   * Opcional: ausente é o comportamento de sempre — `criarBranchDaAtividade`
   * (arquiteta.ts) usa `mikoshi/<slug>` como antes, e o laboratório e os evals
   * que não declaram este campo não mudam de comportamento. Presente, a
   * criação da branch passa a EXIGIR que `iniciar_atividade` tenha recebido o
   * nome escolhido pela arquiteta seguindo esta convenção — ver o comentário
   * de `criarBranchDaAtividade`.
   */
  convencaoBranch?: string
  /**
   * ESCRITA no ambiente (2026-10-21, decisão do Jean para a 0.2 da REIN: "pela
   * Mikoshi, com o meu ok em cada passo de escrita no servidor"). Ausente ou
   * `false`: o ambiente é só leitura, como sempre — produção e o DKT nunca
   * ganham isto por omissão. `true`: a ferramenta `executar_no_ambiente` da
   * Arquiteta pode rodar comando de escrita, um por vez, e só depois do ok do
   * Jean naquele comando exato.
   */
  escrita?: boolean
  /** Raízes onde a escrita pode cair além de `pasta` (ex.: a pasta do site). A leitura extra não vale para escrever. */
  escritaExtra?: string[]
  /** 04/11: decisão do Jean: neste ambiente de teste, o plano de publicação fica aprovado no ok do plano da atividade, sem cartão próprio. */
  publicaNoOkDoPlano?: boolean
  /**
   * A RECEITA de publicação deste ambiente, como dado (PENDENCIAS-V3 1.31, 30/10): os passos em prosa que o Jean ditava em
   * cartão a cada atividade, mais as regras duras que a plataforma aplica sozinha — build obrigatório antes de publicar
   * (`build`), git do servidor intocável (`git: 'nunca'`), um backup por publicação (`backup`), o que não se toca (`naoTocar`)
   * e o comando que só o Jean roda (`reload`). Entra no plano desde o gate e no pacote da fase de ambiente. Opcional: ausente,
   * a Arquiteta planeja a publicação como antes (e o Jean dita de novo).
   */
  publicacao?: PublicacaoDaFicha
  /**
   * 14/11 (ponto 2 da avaliação da semana): o KIT DE PROVA deste ambiente — os scripts e corpos que toda atividade reescrevia (leitura e
   * escrita assinada na api/v1 do legado, corpos válidos de cliente J e F). `pasta` é relativa à `environment/` da `.IA` do projeto (não
   * versionada). A plataforma copia o kit para `provas/kit-<ambiente>/` da atividade e o anuncia no estado; o `LEIA.md` da pasta diz o uso.
   */
  kitDeProva?: KitDeProva
  /**
   * 14/11 (ponto 6 da avaliação da semana, docs/AVALIACAO-PONTO-6-LEGADO.md): consultas de LEITURA fixas dos parâmetros do legado que mudam
   * regra (obrigatórios, CADASTROCNPJ, INFADIC_…). A plataforma as roda uma vez por atividade e as põe na abertura da PO e da Arquiteta do
   * plano: na semana de 09/11, 4 fatos de parâmetro chegaram tarde (9 fases, 12 triagens). Cada uma passa pela mesma guarda do SQL.
   */
  leiturasDoLegado?: { rotulo: string; sql: string }[]
}

/**
 * O kit de prova do ambiente. `base` e `raiz` (14/11, ponto 6) são a URL da `api/v1/index.php` e a pasta da `api/v1` no servidor, que o
 * `ler-api.php` recebe: com elas a plataforma monta o GET assinado sozinha (`ler_legado`), sem o agente adivinhar o endereço — duas
 * triagens da 7.5 foram por não achar a URL.
 */
export type KitDeProva = { pasta: string; descricao?: string; base?: string; raiz?: string }

export type Ambientes = Record<string, Ambiente>

/**
 * Lê e valida `.IA/environment/ambientes.json` dentro da pasta do projeto.
 *
 * Falha com mensagem clara em PT-BR quando o arquivo não existe ou o schema
 * está errado — a agente nunca deveria seguir com um ambiente meio-lido.
 */
export function lerAmbientes(pastaProjeto: string): Ambientes {
  const caminho = join(pastaIA(pastaProjeto), 'environment', 'ambientes.json')
  if (!existsSync(caminho)) {
    throw new Error(
      `não encontrei ${caminho} — crie o arquivo descrevendo os ambientes (homologação/produção) antes de consultar`
    )
  }

  let bruto: unknown
  try {
    bruto = JSON.parse(readFileSync(caminho, 'utf8'))
  } catch (erro) {
    throw new Error(`${caminho} não é um JSON válido: ${(erro as Error).message}`)
  }

  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    throw new Error(`${caminho} precisa ser um objeto com um ambiente por chave (ex.: "homologacao")`)
  }

  const ambientes: Ambientes = {}
  for (const [nome, valor] of Object.entries(bruto as Record<string, unknown>)) {
    ambientes[nome] = validarAmbiente(caminho, nome, valor)
  }
  return ambientes
}

function validarAmbiente(caminho: string, nome: string, valor: unknown): Ambiente {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new Error(`${caminho}: o ambiente "${nome}" precisa ser um objeto`)
  }
  const v = valor as Record<string, unknown>

  for (const campo of ['host', 'pasta', 'branchBase'] as const) {
    if (typeof v[campo] !== 'string' || !v[campo].trim()) {
      throw new Error(`${caminho}: o ambiente "${nome}" precisa do campo "${campo}" (string não vazia)`)
    }
  }

  let banco: Ambiente['banco']
  if (v.banco !== undefined) {
    const b = v.banco
    if (typeof b !== 'object' || b === null || typeof (b as Record<string, unknown>).credencial !== 'string') {
      throw new Error(`${caminho}: o ambiente "${nome}".banco precisa ter "credencial" (string)`)
    }
    banco = { credencial: (b as Record<string, unknown>).credencial as string }
  }

  let leituraExtra: string[] | undefined
  if (v.leituraExtra !== undefined) {
    if (!Array.isArray(v.leituraExtra) || v.leituraExtra.some((x) => typeof x !== 'string')) {
      throw new Error(`${caminho}: o ambiente "${nome}".leituraExtra precisa ser uma lista de strings`)
    }
    leituraExtra = v.leituraExtra as string[]
  }

  let comandosDeTeste: string[] | undefined
  if (v.comandosDeTeste !== undefined) {
    if (!Array.isArray(v.comandosDeTeste) || v.comandosDeTeste.some((x) => typeof x !== 'string')) {
      throw new Error(`${caminho}: o ambiente "${nome}".comandosDeTeste precisa ser uma lista de strings`)
    }
    comandosDeTeste = v.comandosDeTeste as string[]
  }

  let comandosDeVerificacao: string[] | undefined
  if (v.comandosDeVerificacao !== undefined) {
    if (!Array.isArray(v.comandosDeVerificacao) || v.comandosDeVerificacao.some((x) => typeof x !== 'string')) {
      throw new Error(`${caminho}: o ambiente "${nome}".comandosDeVerificacao precisa ser uma lista de strings`)
    }
    comandosDeVerificacao = v.comandosDeVerificacao as string[]
  }

  let mapaDeTestes: Record<string, string> | undefined
  if (v.mapaDeTestes !== undefined) {
    const m = v.mapaDeTestes as Record<string, unknown>
    if (!m || typeof m !== 'object' || Array.isArray(m) || Object.values(m).some((x) => typeof x !== 'string')) {
      throw new Error(`${caminho}: o ambiente "${nome}".mapaDeTestes precisa ser um objeto área → argumentos (texto)`)
    }
    mapaDeTestes = m as Record<string, string>
  }

  let envDeTeste: Ambiente['envDeTeste']
  if (v.envDeTeste !== undefined) {
    const e = v.envDeTeste as Record<string, unknown> | null
    if (!e || typeof e !== 'object' || Array.isArray(e) || typeof e.base !== 'string' || !e.base.trim()) {
      throw new Error(`${caminho}: o ambiente "${nome}".envDeTeste precisa ser um objeto com "base" (caminho do arquivo no repositório, ex.: ".env.example")`)
    }
    let valores: Record<string, string> | undefined
    if (e.valores !== undefined) {
      const val = e.valores as Record<string, unknown> | null
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        throw new Error(`${caminho}: o ambiente "${nome}".envDeTeste.valores precisa ser um objeto chave → valor (texto)`)
      }
      for (const [chave, valor] of Object.entries(val)) {
        // Chave de variável de ambiente e valor de UMA linha: é o que garante que o `.env` gerado não ganha linha escondida.
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(chave) || typeof valor !== 'string' || /[\r\n]/.test(valor)) {
          throw new Error(`${caminho}: o ambiente "${nome}".envDeTeste.valores."${chave}" precisa ser um nome de variável com valor de texto numa linha só`)
        }
      }
      valores = val as Record<string, string>
    }
    envDeTeste = { base: e.base, ...(valores ? { valores } : {}) }
  }

  let convencaoBranch: string | undefined
  if (v.convencaoBranch !== undefined) {
    if (typeof v.convencaoBranch !== 'string' || !v.convencaoBranch.trim()) {
      throw new Error(`${caminho}: o ambiente "${nome}".convencaoBranch precisa ser uma string não vazia`)
    }
    convencaoBranch = v.convencaoBranch
  }

  if (v.escrita !== undefined && typeof v.escrita !== 'boolean') {
    throw new Error(`${caminho}: o ambiente "${nome}".escrita precisa ser true ou false`)
  }
  let escritaExtra: string[] | undefined
  if (v.escritaExtra !== undefined) {
    if (!Array.isArray(v.escritaExtra) || v.escritaExtra.some((x) => typeof x !== 'string')) {
      throw new Error(`${caminho}: o ambiente "${nome}".escritaExtra precisa ser uma lista de strings`)
    }
    escritaExtra = v.escritaExtra as string[]
  }

  let kitDeProva: KitDeProva | undefined
  if (v.kitDeProva !== undefined) {
    const k = v.kitDeProva as Record<string, unknown> | null
    const pastaDoKit = typeof k?.pasta === 'string' ? k.pasta.trim().replace(/\\/g, '/') : ''
    if (!k || typeof k !== 'object' || !pastaDoKit || pastaDoKit.startsWith('/') || /^[a-z]:/i.test(pastaDoKit) || pastaDoKit.split('/').includes('..')) {
      throw new Error(`${caminho}: o ambiente "${nome}".kitDeProva precisa ser { "pasta": "<pasta dentro de environment/>", "descricao"?: "…" }, sem caminho absoluto nem ".."`)
    }
    const base = typeof k.base === 'string' ? k.base.trim() : ''
    const raiz = typeof k.raiz === 'string' ? k.raiz.trim() : ''
    if ((base && !/^https?:\/\/\S+$/.test(base)) || (raiz && (!raiz.startsWith('/') || raiz.includes('..')))) {
      throw new Error(`${caminho}: o ambiente "${nome}".kitDeProva.base precisa ser a URL (http/https) da api/v1/index.php e .raiz a pasta absoluta da api/v1 no servidor, sem ".."`)
    }
    kitDeProva = {
      pasta: pastaDoKit,
      ...(typeof k.descricao === 'string' && k.descricao.trim() ? { descricao: k.descricao.trim() } : {}),
      ...(base ? { base } : {}),
      ...(raiz ? { raiz } : {})
    }
  }

  // 14/11 (ponto 6): as leituras fixas dos parâmetros do legado — cada SQL passa pela guarda já aqui (ficha errada falha cedo).
  let leiturasDoLegado: { rotulo: string; sql: string }[] | undefined
  if (v.leiturasDoLegado !== undefined) {
    const lista = v.leiturasDoLegado as unknown
    const onde = `${caminho}: o ambiente "${nome}".leiturasDoLegado`
    if (!Array.isArray(lista) || lista.some((x) => !x || typeof x !== 'object' || typeof (x as { rotulo?: unknown }).rotulo !== 'string' || typeof (x as { sql?: unknown }).sql !== 'string')) {
      throw new Error(`${onde} precisa ser uma lista de { "rotulo": "…", "sql": "SELECT … LIMIT n" }`)
    }
    if (/prod/i.test(nome)) throw new Error(`${onde}: leitura na abertura nunca num ambiente de produção`)
    leiturasDoLegado = (lista as { rotulo: string; sql: string }[]).map((x) => ({ rotulo: x.rotulo.trim(), sql: x.sql.trim() }))
  }

  let publicacao: PublicacaoDaFicha | undefined
  if (v.publicacao !== undefined) {
    const p = v.publicacao as Record<string, unknown> | null
    const onde = `${caminho}: o ambiente "${nome}".publicacao`
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error(`${onde} precisa ser um objeto com "receita" (lista de passos em texto)`)
    if (!Array.isArray(p.receita) || !p.receita.length || p.receita.some((x) => typeof x !== 'string' || !x.trim())) {
      throw new Error(`${onde}.receita precisa ser uma lista de passos em texto, na ordem, com ao menos um`)
    }
    if (p.build !== undefined) {
      const b = p.build as Record<string, unknown> | null
      if (!b || typeof b !== 'object' || Array.isArray(b) || Object.values(b).some((x) => typeof x !== 'string' || !String(x).trim())) {
        throw new Error(`${onde}.build precisa ser um objeto repositório → comando de build (texto)`)
      }
    }
    if (p.naoTocar !== undefined && (!Array.isArray(p.naoTocar) || p.naoTocar.some((x) => typeof x !== 'string'))) throw new Error(`${onde}.naoTocar precisa ser uma lista de caminhos (texto)`)
    if (p.git !== undefined && p.git !== 'nunca') throw new Error(`${onde}.git só aceita "nunca" (o git do servidor não se toca); sem a regra, omita o campo`)
    if (p.reload !== undefined && (typeof p.reload !== 'string' || !p.reload.trim())) throw new Error(`${onde}.reload precisa ser o comando exato que o Jean roda (texto)`)
    if (p.backup !== undefined && (typeof p.backup !== 'string' || !p.backup.trim())) throw new Error(`${onde}.backup precisa ser o sufixo do backup (texto, ex.: ".pub<NN>")`)
    if (p.repositorios !== undefined && (!Array.isArray(p.repositorios) || p.repositorios.some((x) => typeof x !== 'string' || !x.trim()))) {
      throw new Error(`${onde}.repositorios precisa ser a lista dos repositórios do projeto que este ambiente serve (nomes, texto)`)
    }
    // 15/11 (etapa 3b): o plano depois do merge, como dado. Passo é `comando` ou `enviar`; o build vem de `build` (a plataforma o acrescenta).
    let aposMerge: PlanoDaFichaAposOMerge | undefined
    if (p.aposMerge !== undefined) {
      const m = p.aposMerge as Record<string, unknown> | null
      const onde2 = `${onde}.aposMerge`
      if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error(`${onde2} precisa ser um objeto com "passos" e "conferir"`)
      // 15/11 (ajuste final da 3b): `repositorio` do item tem de ser um dos que o ambiente serve; senão o filtro por mergeado nunca o pegaria (erro de digitação some em silêncio).
      const servidos = Array.isArray(p.repositorios) ? (p.repositorios as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.trim()) : []
      const repoDe = (o: Record<string, unknown>, rotulo: string): { repositorio?: string } => {
        if (o.repositorio === undefined) return {}
        const r = typeof o.repositorio === 'string' ? o.repositorio.trim() : ''
        if (!r || !servidos.includes(r)) throw new Error(`${rotulo}.repositorio "${String(o.repositorio)}" não é um dos \`publicacao.repositorios\` (${servidos.join(', ') || 'nenhum declarado'})`)
        return { repositorio: r }
      }
      const passosDe = (lista: unknown, campo: string): PassoDaFichaAposOMerge[] => {
        if (!Array.isArray(lista) || !lista.length) throw new Error(`${onde2}.${campo} precisa ser uma lista de passos (ao menos um)`)
        return lista.map((x, i) => {
          const o = x as Record<string, unknown> | null
          if (o && o.tipo === 'comando' && typeof o.comando === 'string' && o.comando.trim()) return { tipo: 'comando' as const, comando: o.comando, ...repoDe(o, `${onde2}.${campo}[${i}]`) }
          if (o && o.tipo === 'enviar' && typeof o.origem === 'string' && o.origem.trim() && typeof o.destino === 'string' && o.destino.trim()) return { tipo: 'enviar' as const, origem: o.origem, destino: o.destino, ...repoDe(o, `${onde2}.${campo}[${i}]`) }
          throw new Error(`${onde2}.${campo}[${i}] precisa ser {tipo:'comando', comando} ou {tipo:'enviar', origem, destino}`)
        })
      }
      const conferir = m.conferir === undefined ? [] : m.conferir
      if (!Array.isArray(conferir) || conferir.some((c) => !c || typeof c !== 'object' || (typeof (c as Record<string, unknown>).comando !== 'string' && typeof (c as Record<string, unknown>).url !== 'string'))) {
        throw new Error(`${onde2}.conferir precisa ser uma lista de conferências, cada uma com "comando" ou "url"`)
      }
      ;(conferir as Record<string, unknown>[]).forEach((c, i) => repoDe(c, `${onde2}.conferir[${i}]`))
      aposMerge = { passos: passosDe(m.passos, 'passos'), conferir: conferir as ConferenciaDaFichaAposOMerge[], ...(m.voltar !== undefined ? { voltar: passosDe(m.voltar, 'voltar') } : {}) }
    }
    publicacao = {
      receita: p.receita as string[],
      ...(aposMerge ? { aposMerge } : {}),
      ...(p.build ? { build: p.build as Record<string, string> } : {}),
      ...(p.naoTocar ? { naoTocar: p.naoTocar as string[] } : {}),
      ...(p.git === 'nunca' ? { git: 'nunca' as const } : {}),
      ...(p.reload ? { reload: p.reload as string } : {}),
      // Produção nunca, nem por engano na ficha: a régua é a mesma de `provaSemCartao` (o nome contém "prod").
      ...(p.reload && p.reloadAutomatico === true && !/prod/i.test(nome) ? { reloadAutomatico: true } : {}),
      ...(p.backup ? { backup: p.backup as string } : {}),
      ...(Array.isArray(p.repositorios) && p.repositorios.length ? { repositorios: (p.repositorios as string[]).map((x) => x.trim()) } : {})
    }
  }

  return {
    host: v.host as string,
    pasta: v.pasta as string,
    branchBase: v.branchBase as string,
    ...(banco ? { banco } : {}),
    ...(leituraExtra ? { leituraExtra } : {}),
    ...(comandosDeTeste ? { comandosDeTeste } : {}),
    ...(comandosDeVerificacao ? { comandosDeVerificacao } : {}),
    ...(mapaDeTestes ? { mapaDeTestes } : {}),
    ...(envDeTeste ? { envDeTeste } : {}),
    ...(convencaoBranch ? { convencaoBranch } : {}),
    ...(v.escrita === true ? { escrita: true } : {}),
    ...(escritaExtra ? { escritaExtra } : {}),
    // Produção nunca, nem por engano na ficha: a régua é a mesma de `provaSemCartao` (o nome contém "prod").
    ...(v.publicaNoOkDoPlano === true && !/prod/i.test(nome) ? { publicaNoOkDoPlano: true } : {}),
    ...(publicacao ? { publicacao } : {}),
    ...(kitDeProva ? { kitDeProva } : {}),
    ...(leiturasDoLegado ? { leiturasDoLegado } : {})
  }
}

/**
 * Lê `.env.ambientes` (segredos, escritos só pelo Jean) da RAIZ do projeto —
 * não de dentro de `.IA` (que guarda só o que é seguro ler).
 *
 * NUNCA loga valor: quem chama esta função é responsável por não imprimir o
 * retorno em lugar nenhum (log, saída de teste, espelho).
 */
export function lerCredenciais(pastaProjeto: string): Record<string, string> {
  const caminho = join(pastaProjeto, '.env.ambientes')
  if (!existsSync(caminho)) {
    throw new Error(
      `não encontrei ${caminho} — o Jean precisa criar esse arquivo com as credenciais (a agente não escreve segredo)`
    )
  }
  const texto = readFileSync(caminho, 'utf8')
  const credenciais: Record<string, string> = {}
  for (const linhaBruta of texto.split(/\r?\n/)) {
    const linha = linhaBruta.trim()
    if (!linha || linha.startsWith('#')) continue
    const igual = linha.indexOf('=')
    if (igual === -1) continue
    const chave = linha.slice(0, igual).trim()
    if (!chave) continue
    const valor = linha
      .slice(igual + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '')
    credenciais[chave] = valor
  }
  return credenciais
}

/**
 * Tamanho máximo de uma consulta (em caracteres). Decisão de 2026-09-07
 * (G8.8-AMBIENTE-DKT.md): a credencial de homologação usada por
 * `consultar_ambiente` (`SFA_HML`) é `db_owner` — escrita plena — porque é a
 * mesma que a própria aplicação usa. O servidor não impede escrita nenhuma;
 * só esta guarda (e a cópia dela em `ponte/consulta.php`) impede. Por isso o
 * teto é apertado: 4000 caracteres é generoso para uma consulta de leitura
 * legítima (várias colunas, vários JOINs) e pequeno o bastante para tornar
 * inviável esconder uma carga útil grande dentro de uma consulta "válida"
 * (encoding, união de centenas de literais, etc.).
 */
const LIMITE_TAMANHO_SQL = 4000

/**
 * Palavras que nunca podem aparecer numa consulta — cobre escrita (INSERT/
 * UPDATE/DELETE/DROP/ALTER/TRUNCATE/MERGE), permissão (GRANT/REVOKE/DENY),
 * administração do servidor (BACKUP/RESTORE/SHUTDOWN/RECONFIGURE/DBCC/KILL),
 * side-channel de tempo (WAITFOR) e acesso a outra fonte de dados
 * (OPENROWSET/OPENQUERY/OPENDATASOURCE/BULK) — um SELECT pode ler de outro
 * servidor via essas funções, o que foge de "banco de homologação, leitura".
 * `CREATE`/`USE`/`EXEC`/`EXECUTE` fecham o resto do espaço de escrita e de
 * troca de contexto.
 */
const PALAVRAS_PROIBIDAS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'MERGE',
  'GRANT',
  'REVOKE',
  'DENY',
  'BACKUP',
  'RESTORE',
  'SHUTDOWN',
  'RECONFIGURE',
  'DBCC',
  'KILL',
  'WAITFOR',
  'OPENROWSET',
  'OPENQUERY',
  'OPENDATASOURCE',
  'BULK',
  'CREATE',
  'USE',
  'EXEC',
  'EXECUTE'
]

/** SQL Server (o DKT, pelo `.env.ambientes`) ou MariaDB/MySQL (a ficha da tela). */
export type DialetoSql = 'sqlserver' | 'mariadb'

/**
 * As funções do MariaDB/MySQL que um SELECT aceita mas que não são leitura de
 * dado: arquivo do servidor, conexão presa, trava. `INTO OUTFILE`/`DUMPFILE`
 * já caem no `INTO`, e `FOR UPDATE` no `UPDATE`.
 */
const PALAVRAS_PROIBIDAS_MARIADB = ['LOAD_FILE', 'SLEEP', 'BENCHMARK', 'GET_LOCK', 'RELEASE_LOCK', 'RELEASE_ALL_LOCKS', 'LOCK']

/**
 * Profundidade de parênteses em cada posição de `q` — usado só para achar o
 * SELECT de nível 0 (fora de qualquer parêntese), que é o que de fato
 * determina quantas linhas voltam. Um `TOP` dentro de uma CTE ou de uma
 * subconsulta não limita a consulta inteira; só o TOP do SELECT final conta.
 */
function profundidadeParenteses(q: string): number[] {
  const prof: number[] = new Array(q.length)
  let d = 0
  for (let i = 0; i < q.length; i++) {
    const c = q[i]
    if (c === '(') {
      prof[i] = d
      d++
    } else if (c === ')') {
      d--
      prof[i] = d
    } else {
      prof[i] = d
    }
  }
  return prof
}

/** Índice de início do último `SELECT` que está no nível 0 de parênteses. */
function indiceSelectFinal(q: string): number {
  const prof = profundidadeParenteses(q)
  const re = /\bSELECT\b/gi
  let m: RegExpExecArray | null
  let ultimo = 0
  while ((m = re.exec(q))) {
    if (prof[m.index] === 0) ultimo = m.index
  }
  return ultimo
}

/**
 * Barra invertida fora de aspas: o cliente `mariadb` a lê como comando DELE (shell, leitura de arquivo, reconexão), antes de o
 * servidor ver a consulta, e nenhuma palavra proibida a pega. Lê dos dois jeitos (com e sem `NO_BACKSLASH_ESCAPES`) porque o
 * cliente segue o modo do servidor, que a guarda não sabe qual é. Dentro de crases a barra nunca escapa. Comentário não entra na
 * conta: a guarda já o recusou antes.
 */
function barraForaDeAspas(q: string): boolean {
  return [true, false].some((barraEscapa) => {
    let aspas = ''
    for (let i = 0; i < q.length; i++) {
      const c = q[i]
      if (!aspas) {
        if (c === '\\') return true
        if (c === "'" || c === '"' || c === '`') aspas = c
      } else if (c === '\\' && barraEscapa && aspas !== '`') i++
      else if (c === aspas) aspas = ''
    }
    return false
  })
}

/**
 * A guarda de consulta SQL da ferramenta `consultar_ambiente`: uma instrução
 * só, começando com `SELECT` ou `WITH`, sem `;`, sem comentário, sem `INTO`,
 * sem palavra de escrita/execução/administração, com limite de tamanho e com
 * `TOP` obrigatório no SELECT final. Só de leitura — é o desenho inteiro do
 * G8.8-AMBIENTE-DKT (ferramenta read-only sobre um banco compartilhado onde,
 * desde 2026-09-07, a credencial em si TEM permissão de escrita — ver
 * `LIMITE_TAMANHO_SQL` acima).
 *
 * Cada recusa devolve um motivo específico: quem lê é a arquiteta, que
 * precisa saber exatamente o que corrigir na consulta, não só que ela foi
 * recusada.
 *
 * `dialeto` (2026-10-21): o banco da REIN é MariaDB, vindo da ficha da tela
 * (Configuração → Base de dados). Lá o limite é `LIMIT n` no fim (não há
 * TOP), `#` também é comentário, e algumas funções fazem o que um SELECT não
 * devia: ler arquivo do servidor (`LOAD_FILE`), segurar a conexão (`SLEEP`,
 * `BENCHMARK`), travar (`GET_LOCK`, `LOCK IN SHARE MODE`). O esquema `mysql`
 * guarda o hash das senhas dos usuários do banco: fica fora.
 */
/** 14/11 (ponto 6): o que, num `key_id` da `configuracao` do legado, tem cara de segredo. */
const CHAVE_COM_CARA_DE_SEGREDO = /SEGREDO|SECRET|TOKEN|SENHA|PASS|CHAVE|KEY|AUTH|CREDENC|CERT|PRIVAD/i

/**
 * 14/11 (ponto 6 da avaliação da semana, docs/AVALIACAO-PONTO-6-LEGADO.md): o segredo que assina a api/v1 do Ctrl-e mora na tabela
 * `configuracao` do legado (`key_id = API_CTRLE2_SEGREDO`, coluna `valor`), e os tokens de sessão em `api_sessao.token` e
 * `api_handoff.codigo_hash`. A guarda do SQL de leitura só barrava escrita: um `SELECT valor FROM configuracao` devolvia o segredo. Agora:
 * - `api_sessao`/`api_handoff`: nada de `token`, `codigo_hash` nem `*` (o `COUNT(*)` vale);
 * - `configuracao` lendo `valor` ou `*`: só com `key_id = '<literal>'` ou `key_id IN ('<literal>', …)`, nenhum com cara de segredo, e sem
 *   `UNION`, `OR`, `LIKE`, `REGEXP` nem subconsulta (cada um abriria o filtro).
 * Pura; `null` quando passa.
 */
export function segredoNaConsulta(query: string): string | null {
  const q = query.replace(/\s+/g, ' ')
  const semContagem = q.replace(/\bCOUNT\s*\(\s*\*\s*\)/gi, 'COUNT(1)')
  const temEstrela = /(^|[\s,.(])\*(?=[\s,)]|$)/.test(semContagem)
  if (/\b(api_sessao|api_handoff)\b/i.test(q) && (/\b(token|codigo_hash)\b/i.test(q) || temEstrela)) {
    return 'lê token de sessão da api/v1 (api_sessao.token, api_handoff.codigo_hash ou "*" nessas tabelas) — recusado: é credencial. Conte ou filtre sem trazer a coluna do token.'
  }
  if (/\bconfiguracao\b/i.test(q) && (/\bvalor\b/i.test(q) || temEstrela)) {
    const literais = [...q.matchAll(/'([^']*)'/g)].map((m) => m[1] ?? '')
    const filtroFechado = /\bkey_id\s*(=|IN\s*\()/i.test(q) && literais.length > 0
    const abre = /\b(UNION|OR|LIKE|REGEXP|RLIKE)\b/i.test(q) || (q.match(/\bSELECT\b/gi) ?? []).length > 1
    if (!filtroFechado || abre) {
      return 'lê "valor" (ou "*") da tabela configuracao sem filtro fechado — recusado: o segredo da api/v1 mora nela. Use key_id = \'<CHAVE>\' (ou key_id IN (…)) com as chaves que precisa, sem UNION, OR, LIKE nem subconsulta.'
    }
    const secreta = literais.find((l) => CHAVE_COM_CARA_DE_SEGREDO.test(l))
    if (secreta) return `pede a chave "${secreta}" da configuracao, com cara de segredo — recusado. Parâmetro de regra (CADASTROCNPJ, INFADIC_…) pode; credencial, não.`
  }
  return null
}

/**
 * 14/11 (ponto 6): defesa em profundidade na SAÍDA do SQL — o valor de coluna com nome de credencial e sequência hexadecimal longa (o token da
 * api/v1 é hex de 64) viram "[mascarado]". A guarda acima é a trava; isto pega o que escapar dela.
 */
export function mascararSegredosNaSaida(saida: string): string {
  return saida
    .replace(/("(?:token|segredo|secret|senha|password|passwd|codigo_hash|api_key|apikey)"\s*:\s*)"[^"]*"/gi, '$1"[mascarado]"')
    .replace(/\b[0-9a-f]{40,}\b/gi, '[mascarado]')
}

export function guardaSql(
  query: string,
  dialeto: DialetoSql = 'sqlserver'
): { ok: true } | { ok: false; motivo: string } {
  const q = query.trim()
  if (!q) return { ok: false, motivo: 'consulta vazia' }
  const segredo = segredoNaConsulta(q)
  if (segredo) return { ok: false, motivo: segredo }
  if (q.length > LIMITE_TAMANHO_SQL) {
    return {
      ok: false,
      motivo: `consulta longa demais (${q.length} caracteres, limite ${LIMITE_TAMANHO_SQL}) — encurte ou quebre em consultas menores`
    }
  }
  if (q.includes(';')) {
    return { ok: false, motivo: 'só uma instrução por consulta — sem ";" em posição nenhuma' }
  }
  if (q.includes('--')) {
    return { ok: false, motivo: 'usa comentário de linha ("--") — recusada, comentário esconde carga útil da análise' }
  }
  if (q.includes('/*') || q.includes('*/')) {
    return { ok: false, motivo: 'usa comentário de bloco ("/* */") — recusada, comentário esconde carga útil da análise' }
  }
  if (dialeto === 'mariadb' && q.includes('#')) {
    return { ok: false, motivo: 'usa "#" — no MariaDB/MySQL é comentário de linha, recusado como os outros comentários' }
  }
  if (dialeto === 'mariadb' && barraForaDeAspas(q)) {
    return { ok: false, motivo: 'usa "\\" fora de texto entre aspas — o cliente do MariaDB/MySQL a lê como comando dele (roda shell, lê arquivo, reconecta); recusado' }
  }
  if (!/^(?:SELECT|WITH)\b/i.test(q)) {
    return { ok: false, motivo: 'só SELECT ou WITH — a consulta é sempre de leitura' }
  }
  if (/\bINTO\b/i.test(q)) {
    return { ok: false, motivo: 'usa INTO — "SELECT ... INTO tabela" cria tabela, isso é escrita, não leitura' }
  }
  for (const palavra of PALAVRAS_PROIBIDAS) {
    if (new RegExp(`\\b${palavra}\\b`, 'i').test(q)) {
      return { ok: false, motivo: `usa palavra proibida de escrita/administração ("${palavra}") — recusada` }
    }
  }
  if (dialeto === 'mariadb') {
    for (const palavra of PALAVRAS_PROIBIDAS_MARIADB) {
      if (new RegExp(`\\b${palavra}\\b`, 'i').test(q)) {
        return { ok: false, motivo: `usa "${palavra}" — no MariaDB/MySQL lê arquivo, segura a conexão ou trava linha; recusado` }
      }
    }
    if (/(?:\bmysql\b|`mysql`)\s*\./i.test(q)) {
      return { ok: false, motivo: 'lê o esquema "mysql" (usuários e hash de senha do banco) — recusado' }
    }
    if (!/\bLIMIT\s+\d+(?:\s*,\s*\d+|\s+OFFSET\s+\d+)?\s*$/i.test(q)) {
      return {
        ok: false,
        motivo: 'sem LIMIT no fim — toda consulta precisa de um limite de linhas explícito no fim (ex.: "... LIMIT 100")'
      }
    }
    return { ok: true }
  }
  if (/\bsp_\w*/i.test(q)) {
    return { ok: false, motivo: 'chama stored procedure (prefixo "sp_") — recusada, procedure pode escrever' }
  }
  if (/\bxp_\w*/i.test(q)) {
    return { ok: false, motivo: 'chama procedure estendida (prefixo "xp_") — recusada, pode executar fora do banco' }
  }
  const inicioFinal = indiceSelectFinal(q)
  const trechoFinal = q.slice(inicioFinal)
  if (!/^SELECT\s+(?:DISTINCT\s+|ALL\s+)?TOP\s+\d+\b/i.test(trechoFinal)) {
    return {
      ok: false,
      motivo: 'sem TOP no SELECT final — toda consulta precisa de um limite de linhas explícito nesse SELECT (ex.: "SELECT TOP 100 ...")'
    }
  }
  return { ok: true }
}

/**
 * Decide se um comando remoto (SSH num dos servidores do DKT) pode rodar,
 * reaproveitando o MESMO envelope da sessão de trabalho (§5 de
 * G8-MIKOSHI-SERVIDOR.md): chão = `ambiente.pasta`, raízes extras de leitura =
 * `ambiente.leituraExtra`, e `somenteLeitura: true` sempre — homologação e
 * produção são ambientes compartilhados, nunca chão de escrita da Mikoshi.
 *
 * `comandosDeTeste` do ambiente entra junto (G23 §2): mesma trava do
 * revisor (`envelope.ts`, `ctx.somenteLeitura`), então o comando de teste
 * que este ambiente declara passa por aqui igual.
 */
/**
 * O comando de ESCRITA da ferramenta `executar_no_ambiente` (2026-10-21). Antes
 * de perguntar ao Jean, e de novo antes de rodar:
 *  - o ambiente precisa ter `escrita: true`;
 *  - um passo por ok: sem `;`, `&&`, `||` nem quebra de linha — o Jean aprova o
 *    que lê, e uma corrente esconderia o segundo passo atrás do primeiro;
 *  - o MESMO envelope de sempre, sem a trava de só leitura: o piso continua
 *    (segredo, `sudo`/`systemctl`, `chown`, publicação na base…) e o chão vira
 *    `pasta` + `escritaExtra`.
 * O ok do Jean é da ferramenta (arquiteta.ts), não daqui: esta função só diz se
 * o comando PODE ser oferecido a ele.
 */
export function comandoRemotoDeEscrita(ambiente: Ambiente, comando: string): Decisao {
  if (ambiente.escrita !== true) {
    return { acao: 'estacionar', motivo: 'este ambiente não aceita escrita (falta "escrita": true no ambientes.json, decisão do Jean)' }
  }
  if (/[;\n]|&&|\|\|/.test(comando)) {
    return { acao: 'estacionar', motivo: 'um passo por ok: sem ";", "&&", "||" nem quebra de linha — peça cada comando numa chamada' }
  }
  return decidir(
    'Bash',
    { command: comando },
    { raiz: ambiente.pasta, raizesExtras: ambiente.escritaExtra }
  )
}

/**
 * Os caminhos RELATIVOS que um `mv`/`cp`/`rm`/`ln` de um PLANO DE PUBLICAÇÃO usaria num ambiente com `escritaExtra`.
 *
 * Por que existe (26/10, REIN, publicação do Web em homologação): os comandos rodam com `cd '<pasta do ambiente>' && …`, e a
 * pasta do Web é `escritaExtra`, não `pasta`. A Arquiteta mandou `mv 6.6.0 6.6.0.anterior` querendo o site, e o caminho
 * relativo cairia em `<pasta>/6.6.0` — falharia no passo 2, DEPOIS do ok do Jean e do envio do passo 1. Checar se o caminho
 * existe em `<pasta>` custaria um SSH (e a VPN) antes do cartão; então, quando o ambiente tem `escritaExtra` (há mais de um
 * lugar possível), o plano exige caminho ABSOLUTO nesses quatro comandos. Sem `escritaExtra` o relativo só pode cair em
 * `pasta` e continua valendo. `ln`: só o NOME do link (último argumento) é resolvido a partir do `cd`; o alvo de um link
 * simbólico relativo (`ln -sfn 6.6.0.novo atual`) é relativo ao próprio link e não conta. Não decide nada sozinha: devolve a
 * lista, e quem chama (`avaliarPlano`, em ambiente.mjs) recusa o plano com o motivo.
 */
export function caminhosRelativosDeEscrita(ambiente: Ambiente, comando: string): string[] {
  if (!ambiente.escritaExtra?.length) return []
  const achados: string[] = []
  for (const seg of tokenizar(comando)) {
    const nome = seg.nome.replace(/^.*[\\/]/, '')
    if (nome !== 'mv' && nome !== 'cp' && nome !== 'rm' && nome !== 'ln') continue
    const soltos: string[] = []
    let fimDasOpcoes = false
    for (const a of seg.argumentos) {
      if (/^[A-Za-z_]\w*=/.test(a)) continue // `VAR=x mv …`: atribuição de prefixo
      if (!fimDasOpcoes && a === '--') {
        fimDasOpcoes = true
        continue
      }
      if (!fimDasOpcoes && a.startsWith('-')) continue
      soltos.push(a)
    }
    const alvos = nome === 'ln' ? (soltos.length >= 2 ? soltos.slice(-1) : []) : soltos
    // `~` e `$VAR` não são relativos: o shell os expande para um lugar que não depende do `cd`.
    for (const a of alvos) if (!/^[/~$]/.test(a)) achados.push(a)
  }
  return achados
}

export function comandoRemotoPermitido(ambiente: Ambiente, comando: string): Decisao {
  return decidir(
    'Bash',
    { command: comando },
    {
      raiz: ambiente.pasta,
      raizesExtras: ambiente.leituraExtra,
      somenteLeitura: true,
      // Só muda o texto da recusa: até 2026-10-21 a Arquiteta ouvia "esta sessão é de REVISÃO".
      papel: 'ambiente',
      comandosDeTeste: ambiente.comandosDeTeste
    }
  )
}
