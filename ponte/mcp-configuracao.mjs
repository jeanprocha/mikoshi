// Servidor MCP da Mikoshi: MUDAR a Configuração do projeto pela conversa do Claude Code (06/12/2026) — a branch base e as regras de
// um repositório, os itens do Azure acompanhados, e os testes de rede e de banco.
//
// Decisão do Jean (05/12): "o Claude Code precisa conseguir fazer tudo o que a Mikoshi permite dentro de cada projeto". Cada
// ferramenta chama a rota que a tela de Configuração já usa (`mikoshi-web/servidor/http.ts`, `ROTA_GIT` e `ROTA_TASKS_AZURE`), com
// a chave da conversa, e todas as que mudam alguma coisa pedem o cartão de permissão do Jean (`grava: true`).
//
// O que é daqui, e não da web:
//   - O CARTÃO MOSTRA A MUDANÇA, NÃO O ESTADO INTEIRO. As rotas de regras e de itens do Azure gravam o estado completo: campo que não
//     vem é APAGADO (mandar só `somenteLeitura` zeraria o "escrita só em" e o "merge do Jean" do Ctrl-e). Aqui a ferramenta recebe
//     só o que muda ("proteger este arquivo", "deixar de acompanhar este item"), lê o estado atual e monta o completo. Assim o que
//     o Jean lê no cartão é o que muda, e nada some calado.
//   - TROCAR A BASE NÃO ACONTECE COM ATIVIDADE EM ANDAMENTO no projeto. A web, depois de salvar a base, leva o clone para ela se
//     ele estiver limpo (`checkoutDaBase`, protecao.ts), e uma atividade entre dois commits está limpa: o clone trocaria de branch
//     debaixo dela.
//   - OS TESTES SOBEM A VPN (se estiver desligada) e a derrubam no fim; se já estava ligada, fica. Subir a VPN na VPS derruba a
//     conexão que o Jean tiver aberta com o mesmo perfil: por isso pedem cartão, mesmo sem gravar nada.
//   - O RESULTADO DOS TESTES NÃO REPETE ENDEREÇO DA REDE DO CLIENTE: o endereço vira "2 de 3" com a porta, e o erro do banco sai sem
//     o host e sem o usuário. É a mesma regra de ambientes_do_banco e de configuracao_do_projeto.

import { atividadesVivas, exigirProjeto } from './mcp-leitura.mjs'
import { criarChamadaAWeb } from './mcp-web.mjs'

// O porquê que o Jean lê no cartão de permissão (os mesmos tetos do responder_cartao).
const MIN_PORQUE = 30
const MAX_PORQUE = 600
// Um teste sobe a VPN, confere até 20 endereços (5 s cada) e a derruba; a troca de base faz fetch no remoto.
const ESPERA_LONGA_MS = 180_000
const MAX_BRANCHES_NA_LISTA = 200
const LIMITE_DE_BRANCH = 200
// Os tetos da web (`salvarConfigDeTasksDoAzure`, tasks-do-azure.ts): recusar aqui é recusar antes do cartão.
const MAX_ITENS_DO_AZURE = 20
const ITEM_DO_AZURE_MIN = 100
const ITEM_DO_AZURE_MAX = 999_999_999
// O nome de um repositório do projeto, como a rota das branches o aceita (vai no caminho da URL).
const NOME_DE_REPOSITORIO_RE = /^[A-Za-z0-9._-]{1,100}$/

const ehTexto = (v) => typeof v === 'string'
const soOQueTem = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))
const cortado = (t, max) => (t.length > max ? `${t.slice(0, max)}…` : t)
const nomeDaPasta = (p) => (ehTexto(p) ? p.replace(/\/+$/, '').split('/').pop() : undefined)
const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/** O caminho como a web o normaliza (`salvarRegrasRepositorio`): sem "./" na frente; a pasta, sem "/" no fim. */
const arquivoLimpo = (t) => t.trim().replace(/^\.?\//, '')
const pastaLimpa = (t) => arquivoLimpo(t).replace(/\/+$/, '')
/** Texto que veio do git ou do banco: sem credencial embutida em endereço, sem IP, sem o que mais for pedido, e curto. */
function textoSeguro(t, esconder = []) {
  let s = ehTexto(t) ? t : ''
  for (const [valor, rotulo] of esconder)
    if (ehTexto(valor) && valor.length >= 3) s = s.split(valor).join(rotulo)
  return cortado(
    s
      .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/gi, '$1')
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '(endereço)')
      .replace(/\s+/g, ' ')
      .trim(),
    300
  )
}

function exigirPorque(porque, oQue) {
  const razao = ehTexto(porque) ? porque.trim() : ''
  if (razao.length < MIN_PORQUE || razao.length > MAX_PORQUE)
    throw new Error(
      `porque: diga em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres) por que ${oQue}; é o que o Jean lê no cartão de permissão. Nada foi feito.`
    )
  return razao
}

function exigirNomeDeRepositorio(repositorio) {
  if (!ehTexto(repositorio) || !NOME_DE_REPOSITORIO_RE.test(repositorio))
    throw new Error(
      'repositorio: o nome do repositório, como configuracao_do_projeto o devolve (por exemplo "Ctrle7Api"). Nada foi feito.'
    )
  return repositorio
}

/** Uma lista de textos não vazios, ou `undefined` se o campo não veio. Lança se veio outra coisa. */
function listaDeTextos(v, campo) {
  if (v === undefined || v === null) return undefined
  if (!Array.isArray(v) || v.some((x) => !ehTexto(x) || !x.trim()))
    throw new Error(`${campo}: tem de ser uma lista de caminhos. Nada foi mudado.`)
  return v
}

/** Uma lista de números de work item do Azure, sem repetir, ou `undefined` se o campo não veio. */
function listaDeItens(v, campo) {
  if (v === undefined || v === null) return undefined
  if (
    !Array.isArray(v) ||
    !v.length ||
    v.some((n) => !Number.isInteger(n) || n < ITEM_DO_AZURE_MIN || n > ITEM_DO_AZURE_MAX) ||
    new Set(v).size !== v.length
  )
    throw new Error(
      `${campo}: uma lista de números de work item do Azure, sem repetir (por exemplo [22068]). Nada foi mudado.`
    )
  return v
}

/**
 * As ferramentas que mudam a Configuração do projeto. `fetchFn` (a rede) e `chaveDaConversa` só a suíte troca, como nas outras.
 */
export function ferramentasDaConfiguracao({ casa, fetchFn, chaveDaConversa }) {
  if (!ehTexto(casa) || !casa)
    throw new Error('ferramentasDaConfiguracao: falta a casa da plataforma')
  const chamarAWeb = criarChamadaAWeb({ casa, fetchFn, chaveDaConversa })
  const ler = (projeto, caminho, oQue) =>
    chamarAWeb(`/api/projetos/${projeto}/${caminho}`, null, {
      metodo: 'GET',
      oQue,
      comoConferir: 'tente de novo em instantes'
    })

  /** A configuração do projeto como a web a devolve (a mesma que configuracao_do_projeto lê). Lança se não veio. */
  async function configuracaoDe(projeto) {
    const r = await ler(projeto, 'configuracao', 'ler a configuração do projeto')
    if (!r.respondeu || !r.corpo || typeof r.corpo !== 'object' || !r.corpo.git)
      throw new Error(
        `A plataforma não devolveu a configuração de ${projeto}: ${r.mensagem ?? 'resposta sem o que se esperava'} Nada foi feito.`
      )
    return r.corpo
  }

  /** O repositório do projeto com esse nome, como está na ficha. Lança dizendo quais existem. */
  function repositorioDe(cfg, projeto, nome) {
    const todos = Array.isArray(cfg.git.repositorios) ? cfg.git.repositorios : []
    const achado = todos.find((r) => nomeDaPasta(r.pasta) === nome)
    if (!achado)
      throw new Error(
        `repositorio: "${nome}" não é um repositório de ${projeto}. Os que existem: ${todos.map((r) => `"${nomeDaPasta(r.pasta)}"`).join(', ') || '(nenhum)'}. Nada foi feito.`
      )
    return achado
  }

  /** A VPN do projeto está ligada agora? `undefined` se o projeto não usa VPN ou se a plataforma não soube dizer. */
  async function vpnLigada(projeto) {
    try {
      const r = await ler(projeto, 'vpn', 'ver a VPN do projeto')
      if (!r.respondeu || !r.corpo || r.corpo.tipo === 'nenhuma') return undefined
      return r.corpo.ligada === true
    } catch {
      return undefined
    }
  }

  /** O que aconteceu com a VPN num teste, em palavras, a partir de como ela estava antes e das etapas que a web devolve. */
  function oQueHouveComAVpn(usaVpn, ligadaAntes, etapas) {
    if (!usaVpn) return undefined
    if (ligadaAntes === true) return 'Já estava ligada e ficou como estava.'
    const naoSubiu = etapas.findIndex((e) => e?.ok === false && /não subiu\.$/.test(e.texto ?? ''))
    if (naoSubiu >= 0) {
      const motivo = etapas[naoSubiu - 1]?.texto
      return `Estava desligada e NÃO subiu: o teste parou aí.${motivo ? ` Última linha: ${textoSeguro(motivo)}` : ''}`
    }
    return 'Estava desligada: subiu para o teste e foi derrubada no fim.'
  }

  return [
    {
      name: 'branches_do_repositorio',
      description: `As branches que existem no remoto de um repositório do projeto (a plataforma pergunta ao GitHub ou ao Azure com a credencial do projeto) e qual delas é a branch base hoje. Só lê. Use antes de propor trocar a base, para não pedir ao Jean o ok de uma branch que não existe. Até ${MAX_BRANCHES_NA_LISTA} nomes; com \`filtro\`, só os que contêm o texto.`,
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          repositorio: {
            type: 'string',
            description: 'O nome do repositório, como configuracao_do_projeto o devolve.'
          },
          filtro: {
            type: 'string',
            description: 'Só as branches cujo nome contém este texto (sem diferenciar maiúsculas).'
          }
        },
        required: ['projeto', 'repositorio'],
        additionalProperties: false
      },
      async executar({ projeto, repositorio, filtro } = {}) {
        exigirProjeto(casa, projeto)
        exigirNomeDeRepositorio(repositorio)
        if (filtro !== undefined && !ehTexto(filtro)) throw new Error('filtro: tem de ser texto')
        const r = await ler(
          projeto,
          `repositorios/${repositorio}/branches`,
          'listar as branches do repositório'
        )
        if (!r.respondeu || !Array.isArray(r.corpo?.branches))
          throw new Error(
            `A plataforma não listou as branches de ${repositorio}: ${textoSeguro(r.mensagem)}`
          )
        const termo = ehTexto(filtro) ? filtro.trim().toLowerCase() : ''
        const nomes = r.corpo.branches.filter(
          (b) => ehTexto(b) && (!termo || b.toLowerCase().includes(termo))
        )
        return soOQueTem({
          projeto,
          repositorio,
          branchBase: r.corpo.base,
          totalNoRemoto: r.corpo.branches.length,
          filtro: termo || undefined,
          branches: nomes.slice(0, MAX_BRANCHES_NA_LISTA),
          cortado:
            nomes.length > MAX_BRANCHES_NA_LISTA
              ? `há ${nomes.length} branches com esse critério e vieram ${MAX_BRANCHES_NA_LISTA}: use \`filtro\``
              : undefined
        })
      }
    },
    {
      name: 'Mudar_Branch_Base',
      title: 'Mudar Branch Base',
      grava: true,
      description:
        'MUDA a branch base de um repositório do projeto, em nome do Jean e com o ok dele no cartão de permissão: é a branch de onde nascem as branches das próximas atividades e para onde vai o merge. Só quando ele pedir. A plataforma também leva o clone do repositório para a base nova, se ele não tiver mudança local. Por isso a ferramenta recusa enquanto houver atividade em andamento no projeto. A branch tem de existir no remoto: confira antes com branches_do_repositorio. `porque` diz em 1 a 3 frases para que trocar: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          repositorio: {
            type: 'string',
            description: 'O nome do repositório, como configuracao_do_projeto o devolve.'
          },
          branchBase: {
            type: 'string',
            description: 'A branch que passa a ser a base, como existe no remoto.'
          },
          porque: {
            type: 'string',
            description: `Para que trocar a base, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'repositorio', 'branchBase', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, repositorio, branchBase, porque } = {}) {
        exigirProjeto(casa, projeto)
        exigirNomeDeRepositorio(repositorio)
        const nova = ehTexto(branchBase) ? branchBase.trim() : ''
        if (!nova || nova.length > LIMITE_DE_BRANCH)
          throw new Error('branchBase: diga a branch que passa a ser a base. Nada foi mudado.')
        exigirPorque(porque, 'trocar a branch base')
        const cfg = await configuracaoDe(projeto)
        const repo = repositorioDe(cfg, projeto, repositorio)
        if (repo.branchBase === nova)
          throw new Error(`"${nova}" já é a branch base de ${repositorio}. Nada foi mudado.`)
        const vivas = atividadesVivas(casa, projeto)
        if (vivas.length)
          throw new Error(
            `Há atividade em andamento em ${projeto} (${vivas.map((a) => `"${a.titulo}"`).join(', ')}): trocar a base leva o clone para outra branch, debaixo dela. Espere ela fechar ou cancele-a antes. Nada foi mudado.`
          )
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/branch-base`,
          { repositorio, branchBase: nova },
          {
            oQue: 'trocar a branch base',
            comoConferir: 'veja com configuracao_do_projeto qual base ficou',
            esperaMs: ESPERA_LONGA_MS
          }
        )
        if (!r.ok)
          throw new Error(
            `A base de ${repositorio} não mudou: ${textoSeguro(r.mensagem)} Nada foi mudado.`
          )
        const cloneNaBase = r.corpo.checkout?.feito === true
        return soOQueTem({
          mudou: true,
          projeto,
          repositorio,
          de: repo.branchBase,
          para: nova,
          cloneNaBase,
          clone: r.corpo.checkout ? textoSeguro(r.corpo.checkout.mensagem) : undefined,
          autor: 'jean',
          oQueAconteceAgora: `As próximas atividades de ${repositorio} nascem de "${nova}".${cloneNaBase ? '' : ' O clone NÃO foi levado para a base nova: o motivo está em `clone`. Diga isso ao Jean.'}`
        })
      }
    },
    {
      name: 'Mudar_Regras_do_Repositorio',
      title: 'Mudar Regras do Repositório',
      grava: true,
      description:
        'MUDA as regras de um repositório do projeto, em nome do Jean e com o ok dele no cartão de permissão. Só quando ele pedir. Mande só o que muda: `somenteLeitura` (true: nada de commit, push, branch ou PR ali), `mergeDoJean` (true: a plataforma publica a branch e o merge é dele, por PR), `baseAndaSozinha` (true: a base recebe commits de fora da Mikoshi; se ela andar e o git juntar sem conflito, a plataforma faz um merge commit no ok do merge em vez de recusar; não vale com `somenteLeitura` nem com `mergeDoJean` sem `escritaSoEm`), `proteger` e `deixarDeProteger` (arquivos que os agentes não leem, não abrem e não citam; caminho relativo ao repositório), `escritaSoEm` (a lista INTEIRA das únicas pastas em que se escreve; lista vazia libera o repositório todo). O que você não mandar fica como está. Vale já para a atividade em andamento e para as próximas. Veja as regras de hoje com configuracao_do_projeto. `porque` diz em 1 a 3 frases para que mudar: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          repositorio: {
            type: 'string',
            description: 'O nome do repositório, como configuracao_do_projeto o devolve.'
          },
          somenteLeitura: { type: 'boolean', description: 'true: o repositório vira só leitura.' },
          mergeDoJean: {
            type: 'boolean',
            description: 'true: o merge na base é do Jean, por PR.'
          },
          baseAndaSozinha: {
            type: 'boolean',
            description:
              'true: a base deste repositório recebe commits de fora; se ela andar e juntar sem conflito, a plataforma faz um merge commit no ok do merge.'
          },
          proteger: {
            type: 'array',
            items: { type: 'string' },
            description: 'Arquivos que passam a ser protegidos (caminho relativo ao repositório).'
          },
          deixarDeProteger: {
            type: 'array',
            items: { type: 'string' },
            description: 'Arquivos que deixam de ser protegidos: os agentes voltam a poder lê-los.'
          },
          escritaSoEm: {
            type: 'array',
            items: { type: 'string' },
            description:
              'A lista inteira das pastas em que se escreve (ex.: ["api/v1"]). Vazia: o repositório todo.'
          },
          porque: {
            type: 'string',
            description: `Para que mudar as regras, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'repositorio', 'porque'],
        additionalProperties: false
      },
      async executar({
        projeto,
        repositorio,
        somenteLeitura,
        mergeDoJean,
        baseAndaSozinha,
        proteger,
        deixarDeProteger,
        escritaSoEm,
        porque
      } = {}) {
        exigirProjeto(casa, projeto)
        exigirNomeDeRepositorio(repositorio)
        for (const [campo, v] of [
          ['somenteLeitura', somenteLeitura],
          ['mergeDoJean', mergeDoJean],
          ['baseAndaSozinha', baseAndaSozinha]
        ])
          if (v !== undefined && v !== null && typeof v !== 'boolean')
            throw new Error(`${campo}: true ou false. Nada foi mudado.`)
        const aProteger = (listaDeTextos(proteger, 'proteger') ?? []).map(arquivoLimpo)
        const aLiberar = (listaDeTextos(deixarDeProteger, 'deixarDeProteger') ?? []).map(
          arquivoLimpo
        )
        const pastas = listaDeTextos(escritaSoEm, 'escritaSoEm')?.map(pastaLimpa)
        const nosDois = aProteger.filter((a) => aLiberar.includes(a))
        if (nosDois.length)
          throw new Error(
            `${nosDois.map((a) => `"${a}"`).join(', ')} está em proteger e em deixarDeProteger ao mesmo tempo. Nada foi mudado.`
          )
        exigirPorque(porque, 'mudar as regras do repositório')
        const cfg = await configuracaoDe(projeto)
        const repo = repositorioDe(cfg, projeto, repositorio)
        const antes = {
          somenteLeitura: repo.somenteLeitura === true,
          mergeDoJean: repo.mergeDoJean === true,
          baseAndaSozinha: repo.baseAndaSozinha === true,
          protegidos: Array.isArray(repo.protegidos) ? repo.protegidos : [],
          escritaSoEm: Array.isArray(repo.escritaSoEm) ? repo.escritaSoEm : []
        }
        // O cartão tem de dizer a verdade: proteger o que já está protegido, ou liberar o que não está, é um pedido que não muda nada.
        const jaProtegidos = aProteger.filter((a) => antes.protegidos.includes(a))
        if (jaProtegidos.length)
          throw new Error(
            `proteger: ${jaProtegidos.map((a) => `"${a}"`).join(', ')} já está protegido em ${repositorio}. Nada foi mudado.`
          )
        const naoProtegidos = aLiberar.filter((a) => !antes.protegidos.includes(a))
        if (naoProtegidos.length)
          throw new Error(
            `deixarDeProteger: ${naoProtegidos.map((a) => `"${a}"`).join(', ')} não está na lista de protegidos de ${repositorio} (${antes.protegidos.length} arquivo(s); veja com configuracao_do_projeto). Nada foi mudado.`
          )
        const depois = {
          somenteLeitura:
            typeof somenteLeitura === 'boolean' ? somenteLeitura : antes.somenteLeitura,
          mergeDoJean: typeof mergeDoJean === 'boolean' ? mergeDoJean : antes.mergeDoJean,
          baseAndaSozinha:
            typeof baseAndaSozinha === 'boolean' ? baseAndaSozinha : antes.baseAndaSozinha,
          protegidos: [...antes.protegidos.filter((a) => !aLiberar.includes(a)), ...aProteger],
          escritaSoEm: pastas ?? antes.escritaSoEm
        }
        // Só quando o pedido LIGA o campo: quem desliga uma combinação velha não deve ser barrado. Mesmas regras do `validarRepositorios` da ponte
        // (só leitura recusa) e a do PR: `mergeDoJean` sem pasta de escrita vence e a marca ficaria sem efeito (22577: dizer isso em vez de gravar à toa).
        if (baseAndaSozinha === true) {
          if (depois.somenteLeitura)
            throw new Error(
              `baseAndaSozinha não combina com somenteLeitura em ${repositorio}: um repositório só leitura não recebe merge. Nada foi mudado.`
            )
          if (depois.mergeDoJean && !depois.escritaSoEm.length)
            throw new Error(
              `baseAndaSozinha não vale com mergeDoJean sem escritaSoEm em ${repositorio}: o merge é do Jean, por PR, e a marca não teria efeito. Tire o mergeDoJean ou defina escritaSoEm. Nada foi mudado.`
            )
        }
        const mudaram = Object.keys(antes).filter((k) => !iguais(antes[k], depois[k]))
        if (!mudaram.length)
          throw new Error(
            `Nada a mudar: as regras de ${repositorio} já são essas. Diga o que muda (somenteLeitura, mergeDoJean, baseAndaSozinha, proteger, deixarDeProteger ou escritaSoEm).`
          )
        // A rota grava o estado INTEIRO: os cinco campos vão sempre, senão o que faltasse seria apagado.
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/repositorio-regras`,
          { repositorio, ...depois },
          {
            oQue: 'mudar as regras do repositório',
            comoConferir: 'veja com configuracao_do_projeto como as regras ficaram'
          }
        )
        if (!r.ok)
          throw new Error(
            `As regras de ${repositorio} não mudaram: ${textoSeguro(r.mensagem)} Nada foi mudado.`
          )
        const so = (estado) => Object.fromEntries(mudaram.map((k) => [k, estado[k]]))
        return soOQueTem({
          mudou: true,
          projeto,
          repositorio,
          antes: so(antes),
          depois: so(depois),
          notas:
            Array.isArray(r.corpo.notas) && r.corpo.notas.length
              ? r.corpo.notas.filter(ehTexto).map((n) => textoSeguro(n))
              : undefined,
          autor: 'jean',
          oQueAconteceAgora:
            'Vale já: a atividade em andamento relê as regras a cada retorno de ferramenta, e as próximas nascem com elas.'
        })
      }
    },
    {
      name: 'Mudar_Itens_do_Azure',
      title: 'Mudar Itens do Azure',
      grava: true,
      description: `MUDA quais itens do Azure DevOps a plataforma acompanha num projeto, em nome do Jean e com o ok dele no cartão de permissão. Só quando ele pedir. Mande só o que muda: \`acompanhar\` (números de work item que entram) e \`deixarDeAcompanhar\` (os que saem); os outros ficam. Cabem até ${MAX_ITENS_DO_AZURE}. Os cards dos itens novos chegam na próxima sincronização (Sincronizar_Azure traz agora). \`projetoNoAzure\` só vai quando o projeto ainda não tem nenhum item configurado. Conectar o Azure (o token) é na web. Veja os itens de hoje com configuracao_do_projeto. \`porque\` diz em 1 a 3 frases para que mudar: é o que ele lê no cartão.`,
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto na Mikoshi.' },
          acompanhar: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Números de work item que passam a ser acompanhados.'
          },
          deixarDeAcompanhar: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Números de work item que deixam de ser acompanhados.'
          },
          projetoNoAzure: {
            type: 'string',
            description:
              'O nome do projeto no Azure DevOps. Só na primeira vez, quando ainda não há item configurado.'
          },
          porque: {
            type: 'string',
            description: `Para que mudar os itens, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, acompanhar, deixarDeAcompanhar, projetoNoAzure, porque } = {}) {
        exigirProjeto(casa, projeto)
        const entram = listaDeItens(acompanhar, 'acompanhar') ?? []
        const saem = listaDeItens(deixarDeAcompanhar, 'deixarDeAcompanhar') ?? []
        if (!entram.length && !saem.length)
          throw new Error(
            'Diga o que muda: acompanhar (os itens que entram) ou deixarDeAcompanhar (os que saem). Nada foi mudado.'
          )
        const nosDois = entram.filter((n) => saem.includes(n))
        if (nosDois.length)
          throw new Error(
            `${nosDois.join(', ')} está em acompanhar e em deixarDeAcompanhar ao mesmo tempo. Nada foi mudado.`
          )
        if (projetoNoAzure !== undefined && (!ehTexto(projetoNoAzure) || !projetoNoAzure.trim()))
          throw new Error('projetoNoAzure: o nome do projeto no Azure DevOps. Nada foi mudado.')
        exigirPorque(porque, 'mudar os itens do Azure')
        const e = await ler(projeto, 'tasks-azure', 'ler os itens do Azure')
        if (!e.respondeu || !e.corpo || typeof e.corpo !== 'object')
          throw new Error(
            `A plataforma não devolveu os itens do Azure de ${projeto}: ${e.mensagem ?? 'sem resposta'} Nada foi mudado.`
          )
        if (e.corpo.conectado !== true)
          throw new Error(
            `O Azure DevOps de ${projeto} não está conectado. Conectar pede o token, e isso é na web da Mikoshi (Configuração → Git). Nada foi mudado.`
          )
        const atual = e.corpo.config ?? null
        const nomeNoAzure = atual?.projeto ?? (ehTexto(projetoNoAzure) ? projetoNoAzure.trim() : '')
        if (!nomeNoAzure)
          throw new Error(
            `${projeto} ainda não tem nenhum item do Azure configurado: mande também projetoNoAzure, o nome do projeto no Azure DevOps (pergunte ao Jean). Nada foi mudado.`
          )
        // Com a configuração feita, o nome do projeto no Azure não muda por aqui: o cartão mostraria um nome e valeria o outro.
        if (atual && ehTexto(projetoNoAzure) && projetoNoAzure.trim() !== atual.projeto)
          throw new Error(
            `projetoNoAzure: ${projeto} já acompanha o projeto "${atual.projeto}" no Azure. Trocar de projeto é na web da Mikoshi; aqui, tire esse campo. Nada foi mudado.`
          )
        const itensAntes = Array.isArray(atual?.itens) ? atual.itens : []
        const jaEstao = entram.filter((n) => itensAntes.includes(n))
        if (jaEstao.length)
          throw new Error(`acompanhar: ${jaEstao.join(', ')} já é acompanhado. Nada foi mudado.`)
        const naoEstao = saem.filter((n) => !itensAntes.includes(n))
        if (naoEstao.length)
          throw new Error(
            `deixarDeAcompanhar: ${naoEstao.join(', ')} não está entre os itens acompanhados (${itensAntes.join(', ') || 'nenhum'}). Nada foi mudado.`
          )
        const itens = [...itensAntes.filter((n) => !saem.includes(n)), ...entram]
        if (itens.length > MAX_ITENS_DO_AZURE)
          throw new Error(
            `Ficariam ${itens.length} itens, e cabem ${MAX_ITENS_DO_AZURE}: tire algum com deixarDeAcompanhar. Nada foi mudado.`
          )
        // A rota grava a configuração INTEIRA: o responsável que já estava vai junto, senão seria apagado.
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/tasks-azure`,
          { projeto: nomeNoAzure, itens, responsavel: atual?.responsavel ?? null },
          {
            oQue: 'mudar os itens do Azure',
            comoConferir: 'veja com configuracao_do_projeto quais itens ficaram'
          }
        )
        if (!r.ok)
          throw new Error(
            `Os itens do Azure de ${projeto} não mudaram: ${textoSeguro(r.mensagem)} Nada foi mudado.`
          )
        return soOQueTem({
          mudou: true,
          projeto,
          projetoNoAzure: nomeNoAzure,
          itensAntes,
          itensAgora: Array.isArray(r.corpo.config?.itens) ? r.corpo.config.itens : itens,
          autor: 'jean',
          oQueAconteceAgora: entram.length
            ? 'Os cards dos itens novos chegam na próxima sincronização: Sincronizar_Azure os traz agora (pede o ok do Jean).'
            : 'Os itens que saíram deixam de ser atualizados; os cards que já vieram continuam na consulta.'
        })
      }
    },
    {
      name: 'Testar_Rede',
      title: 'Testar Rede',
      grava: true,
      description:
        'TESTA a rede de um projeto, com o ok do Jean no cartão de permissão: confere se a VPN sobe e se cada endereço configurado responde. Não grava nada, mas MEXE NA VPN: se ela estiver desligada, o teste a liga e a derruba no fim, e ligar a VPN na VPS derruba a conexão que o Jean tiver aberta com o mesmo perfil no computador dele (diga isso antes de chamar). Se já estiver ligada, fica como está. Pode levar até uns 2 minutos. O resultado não repete os endereços: cada um vem como "2 de 3" com a porta. `porque` diz em 1 a 3 frases para que testar: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          porque: {
            type: 'string',
            description: `Para que testar a rede, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, porque } = {}) {
        exigirProjeto(casa, projeto)
        exigirPorque(porque, 'testar a rede')
        const cfg = await configuracaoDe(projeto)
        const alvos = Array.isArray(cfg.rede?.alvos) ? cfg.rede.alvos.filter(ehTexto) : []
        const usaVpn = ehTexto(cfg.rede?.tipo) && cfg.rede.tipo !== 'nenhuma'
        if (!usaVpn && !alvos.length)
          throw new Error(
            `${projeto} não tem VPN nem endereço configurado para testar. Isso se configura na web da Mikoshi (Configuração → Rede). Nada foi feito.`
          )
        const ligadaAntes = usaVpn ? await vpnLigada(projeto) : undefined
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/testar-rede`,
          {},
          {
            oQue: 'testar a rede',
            comoConferir: 'veja com estado_da_vpn como a VPN ficou',
            esperaMs: ESPERA_LONGA_MS
          }
        )
        if (!r.ok) throw new Error(`O teste da rede não rodou: ${textoSeguro(r.mensagem)}`)
        const etapas = Array.isArray(r.corpo.resultado?.etapas) ? r.corpo.resultado.etapas : []
        // A etapa de um endereço começa pelo próprio endereço ("host:porta responde"): é por ele que se acha, e ele não sai daqui.
        const enderecos = alvos.map((alvo, i) => {
          const etapa = etapas.find((e) => ehTexto(e?.texto) && e.texto.startsWith(`${alvo} `))
          return soOQueTem({
            endereco: `${i + 1} de ${alvos.length}`,
            porta: Number(alvo.slice(alvo.lastIndexOf(':') + 1)) || undefined,
            respondeu: etapa ? etapa.ok === true : undefined,
            naoTestado: etapa ? undefined : true
          })
        })
        return soOQueTem({
          projeto,
          passou: r.corpo.resultado?.ok === true,
          vpn: oQueHouveComAVpn(usaVpn, ligadaAntes, etapas),
          vpnLigadaAgora: usaVpn ? await vpnLigada(projeto) : undefined,
          enderecos: enderecos.length ? enderecos : undefined,
          semEnderecos: alvos.length
            ? undefined
            : 'Não há endereço configurado: o teste conferiu só a VPN.',
          ms: r.corpo.resultado?.ms
        })
      }
    },
    {
      name: 'Testar_Banco',
      title: 'Testar Banco',
      grava: true,
      description:
        'TESTA a conexão com o banco de um ambiente do projeto, com o ok do Jean no cartão de permissão: entra com as credenciais configuradas e diz a versão do banco e quantas tabelas a base tem. Não grava nada no banco, mas MEXE NA VPN: se o projeto usa VPN e ela estiver desligada, o teste a liga e a derruba no fim, e ligar a VPN na VPS derruba a conexão que o Jean tiver aberta com o mesmo perfil (diga isso antes de chamar). Se já estiver ligada, fica como está. Use quando uma consulta falhar por conexão ou depois de o Jean mudar as credenciais na web. O erro vem sem o host e sem o usuário. `porque` diz em 1 a 3 frases para que testar: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          ambiente: {
            type: 'string',
            description: 'O ambiente, como ambientes_do_banco o devolve (por exemplo "HML_").'
          },
          porque: {
            type: 'string',
            description: `Para que testar o banco, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'ambiente', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, ambiente, porque } = {}) {
        exigirProjeto(casa, projeto)
        exigirPorque(porque, 'testar o banco')
        const a = await ler(projeto, 'console-banco', 'ler os ambientes de banco do projeto')
        if (!a.ok)
          throw new Error(
            `A plataforma não listou os bancos de ${projeto}: ${a.mensagem} Nada foi feito.`
          )
        const ambientes = Array.isArray(a.corpo.ambientes) ? a.corpo.ambientes : []
        const alvo = ambientes.find((x) => x.prefixo === ambiente)
        if (!ehTexto(ambiente) || !alvo)
          throw new Error(
            `ambiente: ${JSON.stringify(ambiente)} não é um banco deste projeto. Os ambientes de ${projeto} são: ${ambientes.map((x) => `"${x.prefixo}"`).join(', ') || '(nenhum)'}. Nada foi feito.`
          )
        const usaVpn = ehTexto(a.corpo.vpn) && a.corpo.vpn !== 'nenhuma'
        const ligadaAntes = usaVpn ? await vpnLigada(projeto) : undefined
        // O host e o usuário do banco vêm na lista de ambientes e nas mensagens do teste: servem só para tirá-los do texto.
        const esconder = [
          [alvo.host, '(host)'],
          [alvo.usuario, '(usuário)']
        ]
        // Sem `tipo`: mandar um tipo diferente do configurado faria a rota GRAVAR a variável do tipo.
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/testar-banco`,
          { prefixo: ambiente },
          {
            oQue: 'testar o banco',
            comoConferir: 'veja com estado_da_vpn como a VPN ficou',
            esperaMs: ESPERA_LONGA_MS
          }
        )
        if (!r.ok)
          throw new Error(
            `O teste do banco "${ambiente}" não rodou: ${textoSeguro(r.mensagem, esconder)}`
          )
        const res = r.corpo.resultado ?? {}
        const etapas = Array.isArray(res.etapas) ? res.etapas : []
        const entrou = res.ok === true
        const falha = etapas.findLast?.(
          (e) => e?.ok === false && !/não subiu\.$/.test(e.texto ?? '')
        )
        return soOQueTem({
          projeto,
          ambiente,
          base: alvo.base,
          entrou,
          versao: entrou && ehTexto(res.versao) ? textoSeguro(res.versao, esconder) : undefined,
          tabelas: entrou && Number.isInteger(res.tabelas) ? res.tabelas : undefined,
          erro: entrou
            ? undefined
            : falha
              ? textoSeguro(falha.texto, esconder)
              : 'O teste não entrou no banco e a plataforma não disse o motivo.',
          vpn: oQueHouveComAVpn(usaVpn, ligadaAntes, etapas),
          vpnLigadaAgora: usaVpn ? await vpnLigada(projeto) : undefined,
          ms: res.ms
        })
      }
    }
  ]
}
