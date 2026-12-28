// Servidor MCP da Mikoshi: o AMBIENTE e a CONFIGURAÇÃO do projeto pela conversa do Claude Code — a VPN e o banco (05/12/2026), e
// os cards do Azure, as decisões em vigor e a leitura da Configuração e da ficha de QA (06/12).
//
// Decisão do Jean (05/12): "o Claude Code precisa conseguir fazer tudo o que a Mikoshi permite dentro de cada projeto". A VPN e o
// banco só existiam na web (o botão da atividade e a gaveta Banco). Aqui nada é feito por conta própria: cada ferramenta chama a
// rota que a web já tem (`mikoshi-web/servidor/console-banco.ts`), com a chave da conversa, então valem as MESMAS regras de lá:
// a guarda do SQL, a transação só de leitura, o corte de linhas, a senha que nunca sai, o registro de cada consulta.
//
// O que é daqui, e não da web:
//   - LIGAR E DESLIGAR A VPN pedem o cartão de permissão do Jean (`grava: true`). Não gravam dado, mas mexem na rede dele: a VPN
//     é do perfil, e subi-la na VPS derruba a conexão que ele tiver aberta com o mesmo perfil no computador.
//   - A CONSULTA NÃO LIGA A VPN. Na web, a primeira consulta sobe a VPN sozinha (a tela mostra); aqui isso aconteceria sem ele ver.
//     Com a VPN desligada a ferramenta recusa e manda ligar antes, que é o passo com cartão. (Entre a conferência e a consulta a
//     VPN pode cair e a web a religaria: é uma janela de milissegundos, aceita para não mudar a rota da web.)
//   - A CONSULTA SÓ LÊ: consultar_banco recusa o que não começa por SELECT ou WITH ANTES de chamar a web, porque lá uma escrita sem
//     `gravar` já roda como prévia.
//   - A ESCRITA (06/12) anda em dois passos, como na web, nos bancos principais DEV_ e HML_ e num segundo banco deles (como HML_CORE_) em que o Jean ligou a escrita na web (quem decide é a marca `escrita` que a web devolve). previa_no_banco roda a instrução numa transação que a
//     plataforma desfaz e devolve quantas linhas mudariam: não pede cartão porque nada fica. Gravar_no_Banco pede o cartão do Jean e
//     leva o número de linhas da prévia (`linhasEsperadas`): antes do COMMIT ele roda a prévia DE NOVO e só grava se o número de
//     agora for o que o cartão dizia. Assim o que o Jean aprova no cartão ("muda 3 linhas") é o que é gravado, e a ferramenta não
//     depende da memória de prévias da web (10 minutos, perdida se o serviço reinicia).
//   - A PRÉVIA SÓ RODA ONDE DESFAZ. Em tabela sem transação (MyISAM, no MariaDB) o ROLLBACK não desfaz e a "prévia" gravaria de
//     verdade, sem cartão. Antes de toda prévia a ferramenta lê quais tabelas da base não são InnoDB e recusa a instrução que cita
//     alguma. Não vê o que um gatilho ou uma visão alcançam por trás: protege do engano comum, não de tudo.
//   - A resposta é cortada para caber na conversa: o cliente descarta resposta grande demais sem dizer o porquê.
//   - A LEITURA DA CONFIGURAÇÃO (06/12) devolve menos do que a tela mostra, de propósito: nenhum valor de variável (nem o das que não
//     são segredo: host, usuário), nenhum endereço da rede do cliente, nem o texto livre da ficha de acessos, nem o que se digita
//     nos passos de um login da ficha de QA. A tela mostra isso a quem está olhando; a conversa guarda tudo o que recebe.

import { assuntoDaDificuldade, atividadesVivas, exigirProjeto, normalizarTextoDoCartao } from './mcp-leitura.mjs'
import { criarChamadaAWeb } from './mcp-web.mjs'
import { repositoriosDoProjeto } from './repositorios-do-projeto.mjs'

// O porquê que o Jean lê no cartão de permissão (os mesmos tetos do responder_cartao).
const MIN_PORQUE = 30
const MAX_PORQUE = 600
/** Quantas linhas a consulta devolve se a sessão não pedir outro tanto, e o teto que ela pode pedir (a web devolve até 500). */
const LINHAS_PADRAO = 50
const LINHAS_MAX = 200
/** Uma célula maior que isto chega cortada: é o que mais incha a resposta (um JSON guardado, um texto longo). */
const TETO_DA_CELULA = 600
/** O tamanho do resultado em texto: passou disso, as linhas que sobram ficam de fora e a resposta diz quantas. */
const TETO_DO_RESULTADO = 40_000
const MAX_TABELAS_NA_LISTA = 400
const MAX_TABELAS_DETALHADAS = 12
const LIMITE_SQL = 20_000
// Os mesmos tetos da web (`mikoshi-web/servidor/decisoes.ts`): o que passa disso seria cortado no prompt dos agentes.
const LIMITE_DA_DECISAO = 400
const MAX_DECISOES = 20
const umaLinha = (s) => s.replace(/\s+/g, ' ').trim()
// O que a escrita do console aceita (`guardaDoConsole`, mikoshi-web/servidor/console-banco.ts). O resto da guarda (comentário,
// palavra proibida, REPLACE fora do MariaDB) fica com a web, que recusa antes de executar.
const ESCRITA_RE = /^(?:INSERT|UPDATE|DELETE|REPLACE)\b/i
const semWhere = (q) => /^(?:UPDATE|DELETE)\b/i.test(q) && !/\bWHERE\b/i.test(q)
// As tabelas da base em que o ROLLBACK não desfaz. Passa pela guarda de leitura da web (um SELECT só, sem palavra proibida).
const SQL_TABELAS_SEM_TRANSACAO =
  "SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE <> 'VIEW' AND (ENGINE IS NULL OR ENGINE <> 'InnoDB')"

// A leitura da Configuração (06/12). Uma regra da política maior que isto não é um valor simples: fica de fora.
const LIMITE_DE_REGRA = 200
const MAX_VARIAVEIS_NA_LISTA = 200
// O que cada nível de git quer dizer, nas palavras da tela (mikoshi-web/web/src/ConfigGit.tsx).
const NIVEIS_DE_GIT = {
  'so-local': 'Commit na branch da atividade, sem push.',
  'branch-da-atividade': 'Push só da branch da atividade. PR e merge são do Jean.',
  'abre-pr': 'Publica a branch e abre o pull request. O merge é do Jean.',
  'merge-autonomo':
    'Abre o PR e faz o merge na base depois da revisão. Onde o merge publica sozinho, isto é deploy autônomo.'
}

const ehTexto = (v) => typeof v === 'string'
const soOQueTem = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))
const cortado = (t, max) => (t.length > max ? `${t.slice(0, max)}…` : t)
/** Um instante que a web manda em milissegundos, como data ISO (ou nada, se não for um número). */
const quando = (ms) =>
  typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
// O endereço de um remoto ou de uma tela pode vir com usuário e senha embutidos (https://usuario:token@host): nunca saem.
const semCredencialNaUrl = (u) =>
  ehTexto(u) && u ? u.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/i, '$1') : undefined
const nomeDaPasta = (p) => (ehTexto(p) ? p.replace(/\/+$/, '').split('/').pop() : undefined)
// Ficha escrita à mão pode ter qualquer coisa. Uma chave da política com cara de segredo não tem o valor repassado (só o nome),
// e onde a ficha de QA devia NOMEAR uma variável só passa o que tem forma de nome de variável.
const PARECE_SEGREDO_RE = /senha|token|secret|segredo|password|chave|key|pat$/i
const NOME_DE_VARIAVEL_RE = /^[A-Z][A-Z0-9_]*$/
const soNomesDeVariavel = (s) => {
  if (!s || typeof s !== 'object') return undefined
  const nomes = Object.fromEntries(
    Object.entries(s).filter(([, v]) => ehTexto(v) && NOME_DE_VARIAVEL_RE.test(v))
  )
  return Object.keys(nomes).length ? nomes : undefined
}

// Os passos de um roteiro saem inteiros para a sessão colar na prova de tela em vez de remontar o caminho por tentativa. A ficha
// pode ter sido escrita à mão: só passa inteiro o passo de ação de tela e sem chave fora das que um passo tem (é o que barra um
// `senha` ou `token` enfiado no passo). Os passos de LOGIN não passam por aqui: deles sai só o nome da ação.
// Cópia à mão de `src/main/navegador.ts` (este módulo é solto, não importa o bundle): as ações são `ACOES_DE_TELA` e as chaves são as
// do tipo `PassoDeTela`, mais `repetir`, que `validarPassos` aceita em `digitar`. São o que um roteiro da ficha pode ter; a lista de
// ações cuja falha conta como erro de roteiro é outra coisa. `test:mcp` confere a paridade das ações.
export const ACOES_DO_PASSO_INTEIRO = [
  'abrir',
  'clicar',
  'digitar',
  'escolher',
  'teclar',
  'esperar',
  'ler',
  'foto',
  'conferir',
  'resposta',
  'janela',
  'medir',
  'confirmar',
  'mapa'
]
const CHAVES_DO_PASSO_INTEIRO = [
  'acao',
  'largura',
  'altura',
  'propriedades',
  'limite',
  'oculto',
  'pagina',
  'arquivo',
  'semRolagem',
  'url',
  'alvo',
  'texto',
  'opcao',
  'tecla',
  'ms',
  'nome',
  'exato',
  'ausente',
  'repetir'
]
// O que se digita num campo de senha é segredo mesmo com chaves normais. Mais estreito que PARECE_SEGREDO_RE de propósito:
// "chave" também é a chave de acesso de uma nota, que um roteiro busca.
const CAMPO_DE_SENHA_RE = /senha|password|secret|segredo|token/i
const valorSimples = (v) => v === null || typeof v !== 'object'
// Endereço de roteiro pode ter sido copiado do navegador com a credencial junto: antes do `@` do host, ou num parâmetro depois do
// `?` ou do `#` (rota de hash inclusive). Basta o NOME do parâmetro parecer segredo: resumir à toa só custa montar o passo à mão.
const PARAMETRO_DE_SEGREDO_RE =
  /token|senha|password|secret|segredo|key|chave|assinatura|signature|auth/i
const enderecoComSegredo = (v) => {
  const url = String(v ?? '')
  if (/\/\/[^/?#]*@/.test(url)) return true
  return url
    .split(/[?#&;]/)
    .slice(1)
    .some((par) => par.includes('=') && PARAMETRO_DE_SEGREDO_RE.test(par.split('=')[0]))
}
const valorDoPasso = (chave, v) => {
  if (chave === 'repetir')
    return Object.entries(v ?? {}).every(
      ([c, x]) => ['texto', 'vezes'].includes(c) && valorSimples(x)
    )
  if (chave === 'propriedades') return Array.isArray(v) && v.every((x) => typeof x === 'string')
  return valorSimples(v) && !(chave === 'url' && enderecoComSegredo(v))
}
const passoDeRoteiro = (p) => {
  const inteiro =
    ACOES_DO_PASSO_INTEIRO.includes(p?.acao) &&
    Object.entries(p).every(
      ([chave, v]) => CHAVES_DO_PASSO_INTEIRO.includes(chave) && valorDoPasso(chave, v)
    ) &&
    !(p.acao === 'digitar' && CAMPO_DE_SENHA_RE.test(String(p.alvo ?? '')))
  if (inteiro) return p
  // Sem `alvo` nem `texto`, o passo resumido é recusado se for colado como está: não anda errado calado.
  return {
    acao: ehTexto(p?.acao) ? p.acao : '?',
    resumido: 'passo resumido: tem ação, chave ou campo que não sai pela conversa; monte-o à mão'
  }
}

/** O roteiro pedido pelo nome, com os passos. Lança se não houver: nome errado não pode parecer "ficha sem passos". */
function roteiroDaFicha(projeto, ficha, nome) {
  const roteiros = Array.isArray(ficha.roteiros) ? ficha.roteiros : []
  if (!roteiros.length)
    throw new Error(`roteiro: a ficha de QA de ${projeto} não tem nenhum roteiro de tela.`)
  const normal = (t) => (ehTexto(t) ? t.trim().toLowerCase() : '')
  const t = roteiros.find((r) => normal(r.nome) && normal(r.nome) === normal(nome))
  if (!t)
    throw new Error(
      `roteiro: "${nome}" não está na ficha de QA de ${projeto}. Os roteiros que existem: ${roteiros.map((r) => `"${r.nome}"`).join(', ')}.`
    )
  return soOQueTem({
    nome: t.nome,
    para: t.para,
    nota: t.nota,
    passos: (Array.isArray(t.passos) ? t.passos : []).map(passoDeRoteiro)
  })
}

/** A instrução de escrita como a web a normaliza: a prévia e o gravar têm de mandar a MESMA. Lança se não for uma escrita. */
function exigirEscrita(sql, ferramenta) {
  if (!ehTexto(sql) || !sql.trim()) throw new Error('sql: escreva a instrução. Nada foi executado.')
  const q = sql.trim().replace(/;\s*$/, '').trim()
  if (q.length > LIMITE_SQL)
    throw new Error(
      `sql: longa demais (${q.length} caracteres; o limite é ${LIMITE_SQL}). Nada foi executado.`
    )
  if (!ESCRITA_RE.test(q))
    throw new Error(
      `${ferramenta} é para INSERT, UPDATE ou DELETE (e REPLACE no MariaDB). Para ler, use consultar_banco; DROP, ALTER, TRUNCATE e CREATE ficam fora em qualquer ambiente. Nada foi executado.`
    )
  if (q.includes(';'))
    throw new Error('sql: uma instrução por vez, sem ";" no meio. Nada foi executado.')
  return q
}

/** O nome da tabela aparece na instrução como palavra inteira (com ou sem crase, com ou sem esquema na frente)? */
const citaATabela = (sql, nome) =>
  new RegExp(`(?<![\\w$])${nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`, 'i').test(sql)

function exigirPorque(porque, oQue) {
  const razao = ehTexto(porque) ? porque.trim() : ''
  if (razao.length < MIN_PORQUE || razao.length > MAX_PORQUE)
    throw new Error(
      `porque: diga em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres) por que ${oQue}; é o que o Jean lê no cartão de permissão. Nada foi feito.`
    )
  return razao
}

/** O estado da VPN como a web o devolve, em palavras: de quem ela é e quando cai muda o que a sessão diz ao Jean. */
function retratoDaVpn(projeto, v) {
  if (v?.tipo === 'nenhuma' || !v)
    return {
      projeto,
      temVpn: false,
      oQueIssoQuerDizer: 'Este projeto não usa VPN: o banco e os hosts dele respondem direto.'
    }
  return soOQueTem({
    projeto,
    temVpn: true,
    nome: v.nome,
    ligada: v.ligada === true,
    deQuem: !v.ligada
      ? undefined
      : v.nossa
        ? 'da plataforma: cai sozinha depois de um tempo sem uso'
        : 'ligada por fora do botão (uma atividade em curso ou o terminal): a plataforma não a derruba por inatividade',
    caiEm: v.caiEm,
    erro: v.erro,
    desligadaPorInatividadeEm: v.desligadaPorInatividadeEm,
    // 13/12: a opção do projeto e o desligar à mão com atividade viva (a web devolve os dois no estado).
    ligaQuandoAAtividadeAbre: v.ligaNaAbertura === true ? true : undefined,
    desligadaAMao: v.desligadaAMao
      ? `o Jean a desligou à mão${v.desligadaAMao.quando ? ` (${v.desligadaAMao.quando})` : ''} com atividade viva (${(v.desligadaAMao.atividades ?? []).join(', ')}): nada a religa sozinho até ele religar ou a atividade acabar`
      : undefined
  })
}

const ROTA_DA_CONSULTA = (projeto) => `/api/projetos/${projeto}/console-banco/consulta`

/**
 * O que se confere antes de tocar no banco: VPN, ambiente e transação. Fora das ferramentas porque a linha de comando dos dados de
 * teste (`dados-de-teste.mjs`) grava sem cartão e tem de passar pelas MESMAS travas, não por uma cópia delas.
 */
export function conferenciasDoBanco(chamarAWeb) {
  async function lerVpn(projeto) {
    const r = await chamarAWeb(`/api/projetos/${projeto}/vpn`, null, {
      metodo: 'GET',
      oQue: 'ver a VPN do projeto',
      comoConferir: 'tente de novo em instantes'
    })
    if (!r.respondeu)
      throw new Error(`A plataforma não informou a VPN de ${projeto}: ${r.mensagem}`)
    return r.corpo
  }

  /** O ambiente pedido, conferido contra os que o projeto tem, e a VPN de pé se ele usa uma. Lança com o que fazer. */
  async function ambientePronto(projeto, ambiente, paraQue) {
    const r = await chamarAWeb(`/api/projetos/${projeto}/console-banco`, null, {
      metodo: 'GET',
      oQue: 'ler os ambientes de banco do projeto',
      comoConferir: 'tente de novo em instantes'
    })
    if (!r.ok) throw new Error(`A plataforma não listou os bancos de ${projeto}: ${r.mensagem}`)
    const ambientes = Array.isArray(r.corpo.ambientes) ? r.corpo.ambientes : []
    const nomes =
      ambientes.map((a) => `"${a.prefixo}"`).join(', ') ||
      '(nenhum: falta configurar em Configuração → Base de dados)'
    const alvo = ambientes.find((a) => a.prefixo === ambiente)
    if (!ehTexto(ambiente) || !alvo)
      throw new Error(
        `ambiente: ${JSON.stringify(ambiente)} não é um banco deste projeto. Os ambientes de ${projeto} são: ${nomes}. Veja com ambientes_do_banco.`
      )
    if (!alvo.pronto)
      throw new Error(
        `O ambiente "${ambiente}" de ${projeto} não está pronto: ${alvo.motivo ?? 'falta configuração'}. Isso se acerta na web da Mikoshi (Configuração → Base de dados).`
      )
    if (r.corpo.vpn && r.corpo.vpn !== 'nenhuma') {
      const v = await lerVpn(projeto)
      if (v?.ligada !== true)
        throw new Error(
          `A VPN de ${projeto} está desligada, e ${paraQue} não a liga sozinha. Diga ao Jean e chame Ligar_VPN (pede o ok dele no cartão); depois repita.`
        )
    }
    return alvo
  }

  /**
   * Recusa a prévia que NÃO seria desfeita. A plataforma roda a prévia numa transação e dá ROLLBACK; em tabela sem transação
   * (MyISAM e afins, no MariaDB) o ROLLBACK não desfaz nada e a "prévia" gravaria de verdade, sem o cartão do Jean. No SQL Server
   * toda tabela tem transação.
   */
  async function exigirTransacao(projeto, alvo, instrucao) {
    if (alvo.tipo !== 'mariadb') return
    const r = await chamarAWeb(
      ROTA_DA_CONSULTA(projeto),
      { prefixo: alvo.prefixo, sql: SQL_TABELAS_SEM_TRANSACAO },
      { oQue: 'conferir as tabelas do banco', comoConferir: 'é só leitura: pode repetir' }
    )
    const res = r.corpo?.resultado
    // Sem a lista não há como saber se a prévia desfaz: na dúvida, não roda.
    if (!r.ok || !res || res.escrita || res.cortado || !Array.isArray(res.linhas))
      throw new Error(
        `Não deu para conferir se as tabelas de "${alvo.prefixo}" desfazem uma prévia${r.ok ? '' : `: ${r.mensagem}`}. Sem essa conferência a prévia não roda. Nada foi executado.`
      )
    const citadas = res.linhas.filter(([nome]) => ehTexto(nome) && citaATabela(instrucao, nome))
    if (citadas.length)
      throw new Error(
        `A instrução cita ${citadas.map(([nome, motor]) => `"${nome}" (motor ${motor ?? 'desconhecido'})`).join(', ')}, que não tem transação: a prévia não seria desfeita, gravaria de verdade. Por aqui não dá para escrever nessa tabela. Nada foi executado.`
      )
  }

  return { lerVpn, ambientePronto, exigirTransacao }
}

/**
 * As ferramentas da VPN e do banco do projeto. `fetchFn` (a rede) e `chaveDaConversa` só a suíte troca, como nas que gravam.
 */
export function ferramentasDoAmbiente({ casa, fetchFn, chaveDaConversa }) {
  if (!ehTexto(casa) || !casa) throw new Error('ferramentasDoAmbiente: falta a casa da plataforma')
  const chamarAWeb = criarChamadaAWeb({ casa, fetchFn, chaveDaConversa })

  const { lerVpn, ambientePronto, exigirTransacao } = conferenciasDoBanco(chamarAWeb)

  const decisoesDe = (corpo) =>
    (Array.isArray(corpo?.decisoes) ? corpo.decisoes : [])
      .filter((d) => d && ehTexto(d.id) && ehTexto(d.texto))
      .map((d) => soOQueTem({ id: d.id, texto: d.texto, desde: d.desde }))
  /** As decisões em vigor do projeto, pela web: o arquivo mora no cofre de acessos, que este servidor não abre. */
  async function lerDecisoes(projeto) {
    const r = await chamarAWeb(`/api/projetos/${projeto}/decisoes`, null, {
      metodo: 'GET',
      oQue: 'ler as decisões em vigor',
      comoConferir: 'tente de novo em instantes'
    })
    if (!r.respondeu)
      throw new Error(`A plataforma não informou as decisões de ${projeto}: ${r.mensagem}`)
    return decisoesDe(r.corpo)
  }

  /** O ambiente pronto para ESCRITA: existe, tem a VPN de pé e é um dos que a plataforma deixa gravar (os principais DEV_ e HML_, e o segundo banco deles em que o Jean ligou a escrita). */
  async function ambienteDeEscrita(projeto, ambiente, paraQue) {
    const alvo = await ambientePronto(projeto, ambiente, paraQue)
    if (alvo.escrita !== true)
      throw new Error(
        `O ambiente "${ambiente}" de ${projeto} é só leitura: gravar vale nos bancos principais de desenvolvimento e de homologação (DEV_ e HML_) e, num segundo banco deles (como HML_CORE_), só depois que o Jean liga a escrita na web da Mikoshi (Configuração → Base de dados). Nada foi executado.`
      )
    return alvo
  }

  /** Roda a instrução como PRÉVIA (a plataforma a desfaz) e devolve o que ela mudaria. Lança se a plataforma não a tratou como prévia. */
  async function rodarPrevia(projeto, alvo, instrucao) {
    const r = await chamarAWeb(
      ROTA_DA_CONSULTA(projeto),
      { prefixo: alvo.prefixo, sql: instrucao },
      { oQue: 'rodar a prévia da escrita', comoConferir: 'a prévia é desfeita: pode repetir' }
    )
    if (!r.ok)
      throw new Error(`A prévia não rodou em "${alvo.prefixo}": ${r.mensagem} Nada foi gravado.`)
    const res = r.corpo.resultado ?? {}
    if (res.escrita?.modo !== 'previa')
      throw new Error(
        `A plataforma não tratou a instrução como PRÉVIA (${res.escrita?.modo ?? 'respondeu como leitura'}). Avise o Jean agora, antes de qualquer outra chamada ao banco.`
      )
    return {
      afetadas: Number.isInteger(res.escrita.afetadas) ? res.escrita.afetadas : null,
      tabela: ehTexto(res.escrita.tabela) ? res.escrita.tabela : undefined,
      semWhere: res.escrita.semWhere === true,
      ms: res.ms
    }
  }

  return [
    {
      name: 'estado_da_vpn',
      description:
        'A VPN de um projeto, agora: se ele usa VPN, se ela está ligada, de quem é (da plataforma, que a derruba sem uso, ou de uma atividade em curso) e quando cai. Só lê, e ler não conta como uso. Use antes de consultar o banco ou quando o Jean perguntar da VPN. A VPN é do PERFIL: projetos do mesmo perfil (a REIN e a Reforma Tributária) dividem uma só.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto (veja com `projetos`).' }
        },
        required: ['projeto'],
        additionalProperties: false
      },
      async executar({ projeto } = {}) {
        exigirProjeto(casa, projeto)
        return retratoDaVpn(projeto, await lerVpn(projeto))
      }
    },
    {
      name: 'Ligar_VPN',
      title: 'Ligar VPN',
      grava: true,
      description:
        'LIGA a VPN de um projeto na VPS, com o ok do Jean no cartão de permissão. Só chame quando ele pedir, ou quando uma consulta ao banco recusou por causa da VPN e ele quer seguir. ANTES de chamar, diga a ele na mesma fala: a VPN é do perfil, e ligá-la na VPS DERRUBA a conexão que ele tiver aberta com o mesmo perfil no computador dele. Se já estava de pé, a plataforma só a assume. Ligada por aqui, ela cai sozinha cerca de 10 minutos depois do último uso (cada consulta conta), salvo se uma atividade em curso a segura. `porque` diz em 1 a 3 frases para que ligar: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          porque: {
            type: 'string',
            description: `Para que ligar a VPN agora, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, porque } = {}) {
        exigirProjeto(casa, projeto)
        exigirPorque(porque, 'ligar a VPN')
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/vpn/ligar`,
          {},
          {
            oQue: 'ligar a VPN',
            comoConferir: 'veja com estado_da_vpn se ela subiu'
          }
        )
        if (!r.respondeu) throw new Error(`A VPN de ${projeto} não foi ligada: ${r.mensagem}`)
        return {
          ...retratoDaVpn(projeto, r.corpo),
          oQueAconteceAgora:
            'A VPN está de pé na VPS. Ela cai sozinha depois de um tempo sem uso; Desligar_VPN a derruba antes.'
        }
      }
    },
    {
      name: 'Desligar_VPN',
      title: 'Desligar VPN',
      grava: true,
      description:
        'DESLIGA a VPN de um projeto na VPS (seja de quem for), com o ok do Jean no cartão de permissão. Só chame quando ele pedir. A VPN é do perfil: uma atividade em curso neste projeto, ou em outro do mesmo perfil, perde o acesso ao banco e aos hosts no meio do trabalho. A ferramenta confere isso e recusa quando há, a não ser com `mesmoComAtividadeViva: true`, que você só manda se o Jean disse que é para derrubar assim mesmo. Derrubada assim, a plataforma não a religa sozinha até ele religar (Ligar_VPN ou o botão) ou a atividade acabar. `porque` diz em 1 a 3 frases por que desligar: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          porque: {
            type: 'string',
            description: `Por que desligar a VPN agora, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          },
          mesmoComAtividadeViva: {
            type: 'boolean',
            description:
              'true só se o Jean mandou desligar sabendo que há atividade correndo que usa esta VPN.'
          }
        },
        required: ['projeto', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, porque, mesmoComAtividadeViva } = {}) {
        exigirProjeto(casa, projeto)
        exigirPorque(porque, 'desligar a VPN')
        // A VPN é do perfil: quem a perde é toda atividade correndo num projeto que usa a MESMA VPN (a REIN e a Reforma Tributária
        // dividem uma). 06/12 (primeiro uso): o aviso citava qualquer atividade de qualquer projeto, e o Laboratório, que nem tem
        // VPN, apareceu como possível prejudicado. Agora a plataforma diz qual VPN cada projeto usa, e só a mesma conta.
        const minha = await lerVpn(projeto)
        const vpnDe = new Map([[projeto, minha]])
        const presas = []
        const semConferir = []
        for (const a of atividadesVivas(casa)) {
          if (!vpnDe.has(a.projeto)) vpnDe.set(a.projeto, await lerVpn(a.projeto).catch(() => null))
          const v = vpnDe.get(a.projeto)
          if (
            a.projeto === projeto ||
            (v && v.tipo !== 'nenhuma' && ehTexto(v.nome) && v.nome === minha?.nome)
          )
            presas.push(a)
          else if (v === null) semConferir.push(a)
        }
        // As do próprio projeto primeiro: é por elas que o Jean começa a ler.
        presas.sort((a, b) => Number(a.projeto !== projeto) - Number(b.projeto !== projeto))
        if (presas.length && mesmoComAtividadeViva !== true)
          throw new Error(
            `Há atividade correndo que usa esta VPN (${presas.map((a) => `${a.projeto}: ${a.atividade}, ${a.estado}`).join('; ')}): desligar agora tira dela o banco e os hosts. Nada foi feito. Diga isso ao Jean; se ele quiser derrubar assim mesmo, chame de novo com mesmoComAtividadeViva: true.`
          )
        // 13/12: a web também confere (é ela que grava a marca "desligada à mão", que impede a plataforma de religar até o Jean
        // religar ou a atividade acabar); a confirmação dele vai junto, senão ela recusa o que esta ferramenta já confirmou.
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/vpn/desligar`,
          { mesmoComAtividadeViva: mesmoComAtividadeViva === true },
          {
            oQue: 'desligar a VPN',
            comoConferir: 'veja com estado_da_vpn se ela caiu'
          }
        )
        if (!r.respondeu) throw new Error(`A VPN de ${projeto} não foi desligada: ${r.mensagem}`)
        return soOQueTem({
          ...retratoDaVpn(projeto, r.corpo),
          atividadesQueFicaramSemAVpn: presas.length
            ? presas.map((a) => `${a.projeto}: ${a.atividade}`)
            : undefined,
          naoDeuParaConferir: semConferir.length
            ? `não consegui saber a VPN de ${[...new Set(semConferir.map((a) => a.projeto))].join(', ')}, que tem atividade correndo: avise o Jean`
            : undefined
        })
      }
    },
    {
      name: 'ambientes_do_banco',
      description:
        'Os bancos de dados de um projeto, um por ambiente (os que o Jean configurou em Configuração → Base de dados): o nome do ambiente (é o que as outras ferramentas pedem em `ambiente`, por exemplo "HML_"), o tipo do banco, a base, se está pronto para consultar e, se não, o que falta. Diz também se o projeto usa VPN. Só lê, e não mostra host, usuário nem senha. Comece por aqui quando o Jean pedir algo do banco.',
      inputSchema: {
        type: 'object',
        properties: { projeto: { type: 'string', description: 'O apelido do projeto.' } },
        required: ['projeto'],
        additionalProperties: false
      },
      async executar({ projeto } = {}) {
        exigirProjeto(casa, projeto)
        const r = await chamarAWeb(`/api/projetos/${projeto}/console-banco`, null, {
          metodo: 'GET',
          oQue: 'ler os ambientes de banco do projeto',
          comoConferir: 'tente de novo em instantes'
        })
        if (!r.ok) throw new Error(`A plataforma não listou os bancos de ${projeto}: ${r.mensagem}`)
        const ambientes = (Array.isArray(r.corpo.ambientes) ? r.corpo.ambientes : []).map((a) =>
          soOQueTem({
            ambiente: a.prefixo,
            tipo: a.tipo,
            base: a.base,
            pronto: a.pronto === true,
            oQueFalta: a.pronto ? undefined : a.motivo,
            aceitaEscrita: a.escrita === true ? true : undefined
          })
        )
        return soOQueTem({
          projeto,
          usaVpn: r.corpo.vpn !== 'nenhuma',
          ambientes,
          semBanco: ambientes.length
            ? undefined
            : 'Este projeto não tem banco configurado: isso se faz na web da Mikoshi (Configuração → Base de dados).',
          comoConsultar: ambientes.length
            ? 'esquema_do_banco mostra tabelas e colunas; consultar_banco roda um SELECT. Onde `aceitaEscrita` vem, previa_no_banco e Gravar_no_Banco escrevem. Se o projeto usa VPN, ela tem de estar ligada (estado_da_vpn).'
            : undefined
        })
      }
    },
    {
      name: 'esquema_do_banco',
      description: `As tabelas de um ambiente de banco do projeto. Sem \`tabelas\`, devolve só os NOMES (com \`filtro\`, os que contêm o texto), até ${MAX_TABELAS_NA_LISTA}. Com \`tabelas\` (até ${MAX_TABELAS_DETALHADAS} nomes exatos), devolve as colunas de cada uma: nome, tipo, se aceita nulo e a chave. Só lê. Use antes de escrever um SELECT, para não chutar nome de tabela nem de coluna. Se o projeto usa VPN e ela está desligada, a ferramenta recusa e diz para ligar: ela não liga sozinha.`,
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          ambiente: {
            type: 'string',
            description: 'O ambiente, como ambientes_do_banco o devolve (por exemplo "HML_").'
          },
          filtro: {
            type: 'string',
            description: 'Só os nomes de tabela que contêm este texto (sem diferenciar maiúsculas).'
          },
          tabelas: {
            type: 'array',
            items: { type: 'string' },
            description: `Os nomes exatos das tabelas de que você quer as colunas (até ${MAX_TABELAS_DETALHADAS}).`
          }
        },
        required: ['projeto', 'ambiente'],
        additionalProperties: false
      },
      async executar({ projeto, ambiente, filtro, tabelas } = {}) {
        exigirProjeto(casa, projeto)
        if (
          tabelas !== undefined &&
          (!Array.isArray(tabelas) || tabelas.some((t) => !ehTexto(t) || !t.trim()))
        )
          throw new Error('tabelas: tem de ser uma lista de nomes de tabela')
        if (Array.isArray(tabelas) && tabelas.length > MAX_TABELAS_DETALHADAS)
          throw new Error(
            `tabelas: no máximo ${MAX_TABELAS_DETALHADAS} por chamada (vieram ${tabelas.length})`
          )
        if (filtro !== undefined && !ehTexto(filtro)) throw new Error('filtro: tem de ser texto')
        await ambientePronto(projeto, ambiente, 'a leitura do esquema')
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/console-banco/esquema`,
          { prefixo: ambiente },
          {
            oQue: 'ler o esquema do banco',
            comoConferir: 'tente de novo em instantes'
          }
        )
        if (!r.ok) throw new Error(`O banco não devolveu o esquema de "${ambiente}": ${r.mensagem}`)
        const todas = Array.isArray(r.corpo.tabelas) ? r.corpo.tabelas : []
        if (Array.isArray(tabelas) && tabelas.length) {
          const pedidas = tabelas.map((t) => t.trim().toLowerCase())
          const achadas = todas.filter((t) => pedidas.includes(String(t.nome).toLowerCase()))
          const faltam = pedidas.filter(
            (p) => !achadas.some((t) => String(t.nome).toLowerCase() === p)
          )
          return soOQueTem({
            projeto,
            ambiente,
            tabelas: achadas.map((t) => ({
              nome: t.nome,
              tipo: t.tipo,
              colunas: (t.colunas ?? []).map((c) =>
                soOQueTem({
                  nome: c.nome,
                  tipo: c.tipo,
                  nula: c.nula === true ? true : undefined,
                  chave: c.chave
                })
              )
            })),
            naoAchadas: faltam.length ? faltam : undefined
          })
        }
        const termo = ehTexto(filtro) ? filtro.trim().toLowerCase() : ''
        const nomes = todas
          .filter((t) => !termo || String(t.nome).toLowerCase().includes(termo))
          .map((t) => (t.tipo === 'visao' ? `${t.nome} (visão)` : t.nome))
        return soOQueTem({
          projeto,
          ambiente,
          totalNoBanco: todas.length,
          filtro: termo || undefined,
          tabelas: nomes.slice(0, MAX_TABELAS_NA_LISTA),
          cortado:
            nomes.length > MAX_TABELAS_NA_LISTA
              ? `há ${nomes.length} tabelas com esse critério e vieram ${MAX_TABELAS_NA_LISTA}: use \`filtro\``
              : undefined
        })
      }
    },
    {
      name: 'consultar_banco',
      description: `Roda UMA consulta de LEITURA (SELECT ou WITH) num ambiente de banco do projeto e devolve as linhas. Quem guarda é a plataforma: uma instrução só, sem comentário, dentro de uma transação só de leitura, e cada consulta fica registrada. Devolve ${LINHAS_PADRAO} linhas por padrão (\`limite\` até ${LINHAS_MAX}); célula longa e resultado grande chegam cortados, e a resposta diz. Peça só as colunas de que precisa e filtre no WHERE: o dado é do cliente e vai para a conversa. NÃO grava: INSERT, UPDATE e DELETE são recusados aqui (para isso há previa_no_banco e Gravar_no_Banco). Se o projeto usa VPN e ela está desligada, a ferramenta recusa e diz para ligar: ela não liga sozinha. Confira nomes de tabela e coluna com esquema_do_banco antes. Em ambiente de produção, só consulte o que o Jean pediu.`,
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          ambiente: {
            type: 'string',
            description: 'O ambiente, como ambientes_do_banco o devolve (por exemplo "HML_").'
          },
          sql: {
            type: 'string',
            description: 'A consulta: um SELECT ou WITH, uma instrução só, sem comentário.'
          },
          limite: {
            type: 'integer',
            minimum: 1,
            maximum: LINHAS_MAX,
            description: `Quantas linhas devolver (padrão ${LINHAS_PADRAO}, até ${LINHAS_MAX}).`
          }
        },
        required: ['projeto', 'ambiente', 'sql'],
        additionalProperties: false
      },
      async executar({ projeto, ambiente, sql, limite } = {}) {
        exigirProjeto(casa, projeto)
        if (!ehTexto(sql) || !sql.trim()) throw new Error('sql: escreva a consulta')
        const consulta = sql.trim()
        if (consulta.length > LIMITE_SQL)
          throw new Error(
            `sql: longa demais (${consulta.length} caracteres; o limite é ${LIMITE_SQL})`
          )
        // Antes de chamar a web: lá, uma escrita em DEV ou HML sem `gravar` já RODA, como prévia.
        if (!/^(?:SELECT|WITH)\b/i.test(consulta))
          throw new Error(
            'consultar_banco só lê: a instrução tem de começar por SELECT ou WITH. Para INSERT, UPDATE ou DELETE (nos bancos principais DEV_ e HML_, ou num segundo banco deles com a escrita ligada na web da Mikoshi), rode previa_no_banco e depois Gravar_no_Banco, que pede o ok do Jean. Nada foi executado.'
          )
        const maximo = limite === undefined ? LINHAS_PADRAO : limite
        if (!Number.isInteger(maximo) || maximo < 1 || maximo > LINHAS_MAX)
          throw new Error(`limite: um número inteiro de 1 a ${LINHAS_MAX}`)
        const alvo = await ambientePronto(projeto, ambiente, 'a consulta')
        const r = await chamarAWeb(
          ROTA_DA_CONSULTA(projeto),
          { prefixo: ambiente, sql: consulta },
          {
            oQue: 'consultar o banco',
            comoConferir: 'é só leitura: pode repetir a consulta'
          }
        )
        if (!r.ok) throw new Error(`A consulta não rodou em "${ambiente}": ${r.mensagem}`)
        const res = r.corpo.resultado ?? {}
        // Não deveria acontecer (a instrução é de leitura), mas se a web disser que escreveu, a conversa precisa saber.
        if (res.escrita)
          throw new Error(
            `A plataforma tratou a instrução como ESCRITA (${res.escrita.modo}). Avise o Jean agora: consultar_banco não deveria escrever.`
          )
        const recebidas = Array.isArray(res.linhas) ? res.linhas : []
        let celulasCortadasAqui = 0
        const linhas = []
        let tamanho = 0
        for (const l of recebidas.slice(0, maximo)) {
          const linha = l.map((v) => {
            if (ehTexto(v) && v.length > TETO_DA_CELULA) {
              celulasCortadasAqui++
              return `${v.slice(0, TETO_DA_CELULA)}…`
            }
            return v
          })
          tamanho += JSON.stringify(linha).length
          if (tamanho > TETO_DO_RESULTADO && linhas.length) break
          linhas.push(linha)
        }
        const cortes = [
          res.cortado ? `o banco tinha mais de ${res.max ?? 500} linhas` : null,
          recebidas.length > linhas.length
            ? `vieram ${recebidas.length} linhas do banco e ${linhas.length} cabem aqui (peça menos colunas, filtre, ou suba o \`limite\` até ${LINHAS_MAX})`
            : null,
          celulasCortadasAqui || res.celulasCortadas
            ? `${celulasCortadasAqui + (res.celulasCortadas ?? 0)} célula(s) longa(s) chegaram cortadas`
            : null
        ].filter(Boolean)
        return soOQueTem({
          projeto,
          ambiente,
          // O rótulo que a web devolve (`res.alvo`) traz o host do banco: aqui vai só a base, como em ambientes_do_banco.
          base: alvo.base,
          colunas: res.colunas ?? [],
          linhas,
          devolvidas: linhas.length,
          cortado: cortes.length ? cortes.join('; ') : undefined,
          ms: res.ms
        })
      }
    },
    {
      name: 'previa_no_banco',
      description:
        'Roda a PRÉVIA de UMA escrita (INSERT, UPDATE ou DELETE; REPLACE no MariaDB) num banco de desenvolvimento ou de homologação do projeto: a plataforma executa a instrução numa transação e a DESFAZ, e devolve quantas linhas ela mudaria. Nada fica gravado, por isso não pede cartão. É o passo obrigatório antes de Gravar_no_Banco, que pede o número de linhas que esta prévia devolveu. Só nos ambientes em que ambientes_do_banco diz `aceitaEscrita`; produção é só leitura. Recusa a instrução que cita tabela sem transação (lá a prévia gravaria de verdade). Se o projeto usa VPN e ela está desligada, recusa e diz para ligar. Antes, confira com consultar_banco quais linhas o WHERE alcança: a prévia diz QUANTAS, não QUAIS.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          ambiente: {
            type: 'string',
            description:
              'O ambiente, como ambientes_do_banco o devolve (por exemplo "HML_"): só os que aceitam escrita.'
          },
          sql: {
            type: 'string',
            description:
              'A instrução: um INSERT, UPDATE ou DELETE, uma só, sem comentário. A mesma que depois vai a Gravar_no_Banco.'
          }
        },
        required: ['projeto', 'ambiente', 'sql'],
        additionalProperties: false
      },
      async executar({ projeto, ambiente, sql } = {}) {
        exigirProjeto(casa, projeto)
        const instrucao = exigirEscrita(sql, 'previa_no_banco')
        const alvo = await ambienteDeEscrita(projeto, ambiente, 'a prévia')
        await exigirTransacao(projeto, alvo, instrucao)
        const previa = await rodarPrevia(projeto, alvo, instrucao)
        return soOQueTem({
          projeto,
          ambiente,
          base: alvo.base,
          previa: true,
          sql: instrucao,
          tabela: previa.tabela,
          linhasQueMudaria: previa.afetadas,
          semWhere: previa.semWhere
            ? 'ATENÇÃO: a instrução não tem WHERE e alcança a tabela inteira.'
            : undefined,
          nadaFoiGravado: 'A instrução rodou numa transação e foi desfeita.',
          comoGravar:
            previa.afetadas === null
              ? 'A plataforma não soube dizer quantas linhas mudariam: Gravar_no_Banco não aceita gravar sem esse número. Diga isso ao Jean.'
              : previa.afetadas === 0
                ? 'A instrução não muda nenhuma linha: não há o que gravar. Confira o WHERE com consultar_banco.'
                : `Mostre ao Jean a instrução e que ela muda ${previa.afetadas} linha(s). Só com o pedido dele, chame Gravar_no_Banco com a MESMA instrução e linhasEsperadas: ${previa.afetadas} (pede o ok dele no cartão).`,
          ms: previa.ms
        })
      }
    },
    {
      name: 'Gravar_no_Banco',
      title: 'Gravar no Banco',
      grava: true,
      description:
        'GRAVA no banco de desenvolvimento ou de homologação do projeto UMA instrução (INSERT, UPDATE ou DELETE; REPLACE no MariaDB), em nome do Jean e com o ok dele no cartão de permissão. Só quando ele pedir, e só depois de previa_no_banco com a MESMA instrução. `linhasEsperadas` é o número que a prévia devolveu: a ferramenta roda a prévia de novo e só grava se a instrução ainda mudar exatamente esse tanto; se o dado mudou no meio, recusa e nada é gravado. UPDATE ou DELETE sem WHERE só com `tabelaInteira: true`. `porque` diz em 1 a 3 frases para que gravar: é o que ele lê no cartão. Escreva a instrução e o número de linhas na fala antes de chamar. Gravado, fica: não há desfazer. Produção é só leitura.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          ambiente: {
            type: 'string',
            description:
              'O ambiente, como ambientes_do_banco o devolve (por exemplo "HML_"): só os que aceitam escrita.'
          },
          sql: {
            type: 'string',
            description: 'A instrução, igual à que passou por previa_no_banco.'
          },
          linhasEsperadas: {
            type: 'integer',
            minimum: 1,
            description: 'Quantas linhas a prévia disse que a instrução muda.'
          },
          tabelaInteira: {
            type: 'boolean',
            description:
              'Só para UPDATE ou DELETE sem WHERE: true confirma que é para alcançar a tabela inteira.'
          },
          porque: {
            type: 'string',
            description: `Para que gravar, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'ambiente', 'sql', 'linhasEsperadas', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, ambiente, sql, linhasEsperadas, tabelaInteira, porque } = {}) {
        exigirProjeto(casa, projeto)
        const instrucao = exigirEscrita(sql, 'Gravar_no_Banco')
        if (!Number.isInteger(linhasEsperadas) || linhasEsperadas < 1)
          throw new Error(
            'linhasEsperadas: o número de linhas que previa_no_banco devolveu para esta instrução (um inteiro a partir de 1). Rode a prévia antes. Nada foi gravado.'
          )
        if (tabelaInteira !== undefined && typeof tabelaInteira !== 'boolean')
          throw new Error('tabelaInteira: true ou false. Nada foi gravado.')
        const naTabelaInteira = semWhere(instrucao)
        if (naTabelaInteira && tabelaInteira !== true)
          throw new Error(
            'A instrução não tem WHERE e alcança a tabela inteira. Se é isso mesmo que o Jean pediu, chame com tabelaInteira: true (ele vê no cartão). Nada foi gravado.'
          )
        // O cartão que diz "tabela inteira" numa instrução com WHERE mostraria ao Jean uma coisa e gravaria outra.
        if (!naTabelaInteira && tabelaInteira === true)
          throw new Error(
            'tabelaInteira: só vai em UPDATE ou DELETE sem WHERE, e esta instrução não é isso. Tire o campo. Nada foi gravado.'
          )
        exigirPorque(porque, 'gravar no banco')
        const alvo = await ambienteDeEscrita(projeto, ambiente, 'a gravação')
        await exigirTransacao(projeto, alvo, instrucao)
        // A prévia de AGORA: o cartão que o Jean aprovou dizia `linhasEsperadas`, e o dado pode ter mudado desde a prévia da conversa.
        const previa = await rodarPrevia(projeto, alvo, instrucao)
        if (previa.afetadas !== linhasEsperadas)
          throw new Error(
            `A instrução mudaria ${previa.afetadas === null ? 'um número de linhas que a plataforma não soube dizer' : `${previa.afetadas} linha(s)`} agora, e o cartão que o Jean aprovou dizia ${linhasEsperadas}. Nada foi gravado: mostre a ele o número de agora e, se ele confirmar, chame de novo.`
          )
        if (previa.semWhere && tabelaInteira !== true)
          throw new Error(
            'A plataforma diz que a instrução não tem WHERE e alcança a tabela inteira. Nada foi gravado: confirme com o Jean e chame com tabelaInteira: true.'
          )
        const r = await chamarAWeb(
          ROTA_DA_CONSULTA(projeto),
          { prefixo: alvo.prefixo, sql: instrucao, gravar: true },
          {
            oQue: 'gravar no banco',
            comoConferir:
              'NÃO repita às cegas: confira antes com consultar_banco se a mudança entrou'
          }
        )
        if (!r.ok)
          throw new Error(
            `Não gravou em "${ambiente}": ${r.mensagem} A prévia foi desfeita e nada ficou gravado.`
          )
        const res = r.corpo.resultado ?? {}
        if (res.escrita?.modo !== 'gravada')
          throw new Error(
            `A plataforma respondeu sem confirmar a gravação (${res.escrita?.modo ?? 'sem a marca de escrita'}). NÃO repita: confira com consultar_banco se a mudança entrou e avise o Jean.`
          )
        const gravadas = Number.isInteger(res.escrita.afetadas) ? res.escrita.afetadas : null
        return soOQueTem({
          gravado: true,
          projeto,
          ambiente,
          base: alvo.base,
          sql: instrucao,
          tabela: ehTexto(res.escrita.tabela) ? res.escrita.tabela : previa.tabela,
          linhasGravadas: gravadas,
          linhasEsperadas,
          atencao:
            gravadas === linhasEsperadas
              ? undefined
              : `ATENÇÃO: gravou ${gravadas ?? 'um número de linhas não informado'}, e a prévia de instantes antes dizia ${linhasEsperadas}: o dado mudou no meio. Avise o Jean agora.`,
          autor: 'jean',
          oQueAconteceAgora:
            'Ficou gravado (COMMIT): não há desfazer. Confira o resultado com consultar_banco.',
          ms: res.ms
        })
      }
    },
    {
      name: 'Sincronizar_Azure',
      title: 'Sincronizar Azure',
      grava: true,
      description:
        'SINCRONIZA agora os cards do Azure DevOps de um projeto, com o ok do Jean no cartão de permissão: lê no Azure os cards dos itens que ele marcou para acompanhar e atualiza a cópia de consulta da plataforma (a que consultar_card lê). Só LÊ o Azure, nunca escreve lá, e card não vira task. A plataforma já faz isso sozinha de tempos em tempos: chame quando o Jean pedir. Para ver UM card como está agora, mesmo um ainda não conhecido, use consultar_card com `agora: true`, sem cartão. `porque` diz em 1 a 3 frases para que sincronizar agora: é o que ele lê no cartão.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          porque: {
            type: 'string',
            description: `Para que sincronizar agora, em 1 a 3 frases (de ${MIN_PORQUE} a ${MAX_PORQUE} caracteres).`
          }
        },
        required: ['projeto', 'porque'],
        additionalProperties: false
      },
      async executar({ projeto, porque } = {}) {
        exigirProjeto(casa, projeto)
        exigirPorque(porque, 'sincronizar o Azure')
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/tasks-azure/sincronizar`,
          {},
          {
            oQue: 'sincronizar o Azure',
            comoConferir: 'é só leitura do Azure: pode repetir'
          }
        )
        if (!r.ok) throw new Error(`O Azure de ${projeto} não foi sincronizado: ${r.mensagem}`)
        return soOQueTem({
          projeto,
          sincronizado: true,
          cardsLidos: r.corpo.cards,
          tasksAntigasAtualizadas:
            Array.isArray(r.corpo.atualizadas) && r.corpo.atualizadas.length
              ? r.corpo.atualizadas
              : undefined,
          oQueAconteceAgora:
            'A cópia de consulta dos cards está atualizada: consultar_card já lê o que veio.'
        })
      }
    },
    {
      name: 'decisoes_em_vigor',
      description: `As decisões em vigor de um projeto: as regras que o Jean registrou e que valem além de uma conversa ("por ora todo teste da homologação é logado no usuário Suporte"). A PO e a Arquiteta as leem no começo de toda atividade do projeto, e cada uma vale até ele tirar. Devolve o texto, desde quando vale e o \`id\` (Retirar_Decisao pede o id e o texto, este em \`assunto\`). Só lê. Cabem até ${MAX_DECISOES} por projeto.`,
      inputSchema: {
        type: 'object',
        properties: { projeto: { type: 'string', description: 'O apelido do projeto.' } },
        required: ['projeto'],
        additionalProperties: false
      },
      async executar({ projeto } = {}) {
        exigirProjeto(casa, projeto)
        const decisoes = await lerDecisoes(projeto)
        return { projeto, total: decisoes.length, maximo: MAX_DECISOES, decisoes }
      }
    },
    {
      name: 'Registrar_Decisao',
      title: 'Registrar Decisão',
      grava: true,
      description: `GRAVA em nome do Jean uma decisão em vigor do projeto: uma regra que ele disse nesta conversa e que vale além dela. A PO e a Arquiteta passam a lê-la no começo de toda atividade do projeto, até ele tirar. Só registre o que o Jean mandou registrar, numa frase com as palavras dele (até ${LIMITE_DA_DECISAO} caracteres); ideia sua não vira decisão dele. Escreva o texto na fala antes de chamar. Veja antes com decisoes_em_vigor se ela já não está lá.`,
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          texto: {
            type: 'string',
            description: `A decisão, numa frase, nas palavras do Jean (até ${LIMITE_DA_DECISAO} caracteres).`
          }
        },
        required: ['projeto', 'texto'],
        additionalProperties: false
      },
      async executar({ projeto, texto } = {}) {
        exigirProjeto(casa, projeto)
        const decisao = ehTexto(texto) ? umaLinha(texto) : ''
        if (!decisao)
          throw new Error(
            'texto: escreva a decisão, numa frase, nas palavras do Jean. Nada foi gravado.'
          )
        if (decisao.length > LIMITE_DA_DECISAO)
          throw new Error(
            `texto: uma decisão vai até ${LIMITE_DA_DECISAO} caracteres (tem ${decisao.length}): é uma frase, não um documento. Nada foi gravado.`
          )
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/decisoes`,
          { acao: 'adicionar', texto: decisao },
          {
            oQue: 'registrar decisão',
            comoConferir: 'veja com decisoes_em_vigor se ela entrou'
          }
        )
        if (!r.ok) throw new Error(`A decisão não foi registrada: ${r.mensagem} Nada foi gravado.`)
        const lista = decisoesDe(r.corpo)
        return soOQueTem({
          gravado: true,
          projeto,
          decisao: lista.find((d) => d.texto === decisao) ?? { texto: decisao },
          total: lista.length,
          autor: 'jean',
          oQueAconteceAgora:
            'Vale a partir da próxima atividade aberta no projeto: a que já está correndo leu a lista antes.'
        })
      }
    },
    {
      name: 'Marcar_Dificuldade',
      title: 'Marcar Dificuldade',
      grava: true,
      description:
        'MARCA, em nome do Jean, o estado de um grupo do registro de dificuldades do projeto: resolvida (com o commit que a resolveu), de-proposito (trava de segurança, não se conserta), do-projeto (vira documentação) ou aberta de novo. Só quando ele pedir, com o `grupo` e o `assunto` como a ferramenta dificuldades os devolve (a plataforma confere o assunto) e o porquê nas palavras dele. Marcar de novo desfaz.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: { type: 'string', description: 'O problema do grupo, COPIADO de `assunto` em dificuldades: a plataforma o confere e recusa se mudar.' },
          categoria: { type: 'string', enum: ['defeito', 'falta', 'trava', 'falha', 'acesso', 'fluxo', 'projeto', 'outro'], description: 'Corrige a categoria do grupo, se estiver errada.' },
          commit: { type: 'string', description: 'O commit (ou PR) que resolveu; para o estado resolvida.' },
          estado: { type: 'string', enum: ['aberta', 'resolvida', 'de-proposito', 'do-projeto'], description: 'O novo estado do grupo.' },
          grupo: { type: 'string', description: 'O id do grupo, como a ferramenta dificuldades o devolve.' },
          porque: { type: 'string', description: 'O porquê, nas palavras do Jean (de 10 a 400 caracteres).' },
          projeto: { type: 'string', description: 'O apelido do projeto.' }
        },
        required: ['assunto', 'estado', 'grupo', 'porque', 'projeto'],
        additionalProperties: false
      },
      // 24/12/2026: a sessão aberta antes do `assunto` chama sem ele; entra vazio só para passar os obrigatórios e a conferência é dispensada.
      adaptar(argumentos) {
        if (argumentos === null || typeof argumentos !== 'object' || argumentos.assunto !== undefined) return { argumentos }
        return { argumentos: { ...argumentos, assunto: '' }, formatoAntigo: true }
      },
      async executar({ assunto, projeto, grupo, estado, commit, categoria, porque } = {}, { formatoAntigo = false } = {}) {
        exigirProjeto(casa, projeto)
        const { marcar, lerRegistro } = await import('./dificuldades.mjs')
        // O `assunto` é a primeira linha do cartão: tem de ser o que a plataforma escreve para o grupo (`assuntoDaDificuldade`), senão o
        // Jean aprova um problema que a sessão inventou. Grupo que a visão não mostra (não existe ou foi juntado a outro) não tem
        // assunto a conferir: recusa com a mesma mensagem do `marcar` e não grava.
        if (!formatoAntigo) {
          const achado = lerRegistro(casa, projeto).grupos.find((g) => g.grupo === grupo)
          if (!achado)
            throw new Error(
              `grupo desconhecido: ${JSON.stringify(grupo)}. Veja os ids com a ferramenta dificuldades (um grupo juntado a outro some da lista). Nada foi gravado.`
            )
          const certo = assuntoDaDificuldade(achado)
          if (normalizarTextoDoCartao(assunto) !== normalizarTextoDoCartao(certo))
            throw new Error(
              `assunto: não é o da plataforma para este grupo. Use exatamente: ${JSON.stringify(certo)} (é o \`assunto\` de dificuldades). Nada foi gravado.`
            )
        }
        // O evento leva `por: 'jean'`: quem chama esta ferramenta o faz com o cartão de permissão dele (`grava: true`).
        const r = marcar({ home: casa, apelido: projeto, grupo, estado, commit: commit ?? null, categoria: categoria ?? null, porque, por: 'jean' })
        if (!r.ok) throw new Error(`${r.erro}. Nada foi gravado.`)
        return soOQueTem({ gravado: true, projeto, grupo: r.grupo, estado: r.estado, autor: 'jean', oQueAconteceAgora: 'A página dificuldades.md do projeto já foi regravada com o novo estado.' })
      }
    },
    {
      name: 'Retirar_Decisao',
      title: 'Retirar Decisão',
      grava: true,
      description:
        'GRAVA em nome do Jean a RETIRADA de uma decisão em vigor do projeto: ela deixa de valer para as próximas atividades. Só quando ele pedir. `id` é o da decisão, como decisoes_em_vigor o devolve, e `assunto` é o `texto` dela copiado de lá: é o que o Jean lê no cartão de permissão, e a ferramenta recusa se ele não bater com a decisão desse `id`.',
      inputSchema: {
        type: 'object',
        properties: {
          assunto: {
            type: 'string',
            description: 'O texto da decisão a retirar, inteiro, COPIADO de `texto` em decisoes_em_vigor: a plataforma o confere e recusa se mudar.'
          },
          id: {
            type: 'string',
            description: 'O `id` da decisão, como decisoes_em_vigor o devolve.'
          },
          projeto: { type: 'string', description: 'O apelido do projeto.' }
        },
        required: ['assunto', 'id', 'projeto'],
        additionalProperties: false
      },
      // 24/12/2026: o campo `texto` virou `assunto` (primeiro do cartão). A sessão aberta antes da mudança manda `texto`; a conferência vale também nela.
      adaptar(argumentos) {
        if (argumentos === null || typeof argumentos !== 'object' || argumentos.texto === undefined) return { argumentos }
        const { texto, ...resto } = argumentos
        return { argumentos: { ...resto, ...(resto.assunto === undefined ? { assunto: texto } : {}) }, formatoAntigo: true }
      },
      async executar({ assunto, projeto, id } = {}) {
        exigirProjeto(casa, projeto)
        if (!ehTexto(id) || !id.trim())
          throw new Error(
            'id: diga qual decisão retirar (o `id` que decisoes_em_vigor devolve). Nada foi gravado.'
          )
        const atuais = await lerDecisoes(projeto)
        const alvo = atuais.find((d) => d.id === id.trim())
        if (!alvo)
          throw new Error(
            `Essa decisão não está na lista de ${projeto} (${atuais.length} em vigor). Veja os ids com decisoes_em_vigor. Nada foi gravado.`
          )
        // O cartão de permissão mostra o `assunto` que veio, não o que está guardado: os dois têm de ser a mesma frase.
        if (!ehTexto(assunto) || umaLinha(assunto) !== umaLinha(alvo.texto))
          throw new Error(
            `assunto: não bate com a decisão desse id, que é "${alvo.texto}". Copie o texto de decisoes_em_vigor, para o Jean ler no cartão o que vai sair. Nada foi gravado.`
          )
        const r = await chamarAWeb(
          `/api/projetos/${projeto}/decisoes`,
          { acao: 'remover', id: alvo.id },
          {
            oQue: 'retirar decisão',
            comoConferir: 'veja com decisoes_em_vigor se ela saiu'
          }
        )
        if (!r.ok) throw new Error(`A decisão não foi retirada: ${r.mensagem} Nada foi gravado.`)
        return {
          retirada: true,
          projeto,
          decisao: alvo,
          total: decisoesDe(r.corpo).length,
          autor: 'jean',
          oQueAconteceAgora: 'Deixa de valer para as próximas atividades do projeto.'
        }
      }
    },
    {
      name: 'configuracao_do_projeto',
      description:
        'A Configuração de um projeto na Mikoshi, só para ler: as regras da ficha de acessos (tipo do projeto, deploy), o git (nível, identidade dos commits), os repositórios (branch base, o que é só leitura, os arquivos que não se leem, onde o merge é do Jean), a VPN, as integrações (Vercel, Railway), os itens do Azure acompanhados e os NOMES das variáveis de ambiente. Nenhum valor de variável e nenhum token saem daqui. Use antes de escrever um pedido de atividade, para citar o repositório e a branch base certos e não propor o que a ficha proíbe, e para responder "qual é a base do X?" ou "isso pode mergear sozinho?". Mudar a Configuração ainda é na web da Mikoshi.',
      inputSchema: {
        type: 'object',
        properties: { projeto: { type: 'string', description: 'O apelido do projeto.' } },
        required: ['projeto'],
        additionalProperties: false
      },
      async executar({ projeto } = {}) {
        exigirProjeto(casa, projeto)
        const ler = (caminho, oQue) =>
          chamarAWeb(`/api/projetos/${projeto}/${caminho}`, null, {
            metodo: 'GET',
            oQue,
            comoConferir: 'tente de novo em instantes'
          })
        const cfg = await ler('configuracao', 'ler a configuração do projeto')
        const c = cfg.corpo
        if (!cfg.respondeu || !c || typeof c !== 'object' || !c.git)
          throw new Error(
            `A plataforma não devolveu a configuração de ${projeto}: ${cfg.mensagem ?? 'resposta sem o que se esperava'}`
          )
        // Estas duas a web só entrega com a chave. Se uma falhar, o resto da configuração ainda serve: a resposta diz qual faltou.
        const faltou = []
        const lerOuFaltar = async (caminho, oQue) => {
          try {
            const r = await ler(caminho, oQue)
            if (r.respondeu && r.corpo && typeof r.corpo === 'object') return r.corpo
            faltou.push(`${oQue}: ${r.mensagem ?? 'sem resposta'}`)
          } catch (e) {
            faltou.push(`${oQue}: ${e.message}`)
          }
          return null
        }
        const [variaveis, azure] = await Promise.all([
          lerOuFaltar('variaveis', 'ler os nomes das variáveis'),
          lerOuFaltar('tasks-azure', 'ler os itens do Azure')
        ])

        const politica =
          c.ficha?.politica && typeof c.ficha.politica === 'object' ? c.ficha.politica : null
        // Da política saem só os valores simples (tipo, deploy, criar…): o git e as integrações vêm arrumados abaixo, e o que
        // for objeto desconhecido de uma ficha escrita à mão é só citado pelo nome.
        const regras = politica
          ? Object.fromEntries(
              Object.entries(politica).filter(
                ([k, v]) =>
                  k !== 'conta' &&
                  !PARECE_SEGREDO_RE.test(k) &&
                  (typeof v === 'boolean' ||
                    typeof v === 'number' ||
                    (ehTexto(v) && v.length <= LIMITE_DE_REGRA))
              )
            )
          : undefined
        const outras = politica
          ? Object.keys(politica).filter(
              (k) => !(k in regras) && !['conta', 'git', 'integracoes'].includes(k)
            )
          : []
        const integracao = (i) =>
          i
            ? soOQueTem({
                conectado: i.conectado === true,
                nivel: i.nivel,
                projetos: Array.isArray(i.projetos) && i.projetos.length ? i.projetos : undefined
              })
            : undefined
        const itensDeVariavel = Array.isArray(variaveis?.itens) ? variaveis.itens : []
        return soOQueTem({
          projeto,
          nome: c.projeto?.nome,
          ficha: c.ficha
            ? soOQueTem({
                tem: true,
                regras,
                outrasChavesDaPolitica: outras.length ? outras : undefined,
                erro: c.ficha.erroPolitica,
                modificadaEm: quando(c.ficha.modificadoEm)
              })
            : {
                tem: false,
                oQueIssoQuerDizer:
                  'Sem ficha de acessos: valem as regras padrão (push só da branch da atividade; merge e deploy são do Jean).'
              },
          git: soOQueTem({
            github: soOQueTem({
              conectado: c.git.conectado === true,
              usuario: c.git.usuario
            }),
            azure: c.git.azure ? { organizacao: c.git.azure.organizacao } : undefined,
            nivel: c.git.nivel,
            oQueONivelQuerDizer: NIVEIS_DE_GIT[c.git.nivel],
            identidadeDosCommits: c.git.identidade,
            fichaEscritaAMao:
              c.git.gerenciavel === false
                ? 'A ficha deste projeto foi escrita à mão: a web não muda git, repositórios nem integrações dele.'
                : undefined
          }),
          repositorios: repositoriosDoProjeto({
            casa,
            apelido: projeto,
            daWeb: c.git.repositorios
          }).map((r) =>
            soOQueTem({
              nome: nomeDaPasta(r.pasta),
              pasta: r.pasta,
              // Só o repositório deduzido da pasta do projeto a traz (ver repositorios-do-projeto.mjs).
              deduzido: r.deduzido,
              url: semCredencialNaUrl(r.url),
              branchBase: r.branchBase,
              branchAtual: r.branchAtual,
              estado: r.estado === 'pronto' ? undefined : r.estado,
              somenteLeitura: r.somenteLeitura === true ? true : undefined,
              mergeDoJean: r.mergeDoJean === true ? true : undefined,
              baseAndaSozinha: r.baseAndaSozinha === true ? true : undefined,
              baseDaVerdade: r.baseDaVerdade === true ? true : undefined,
              escritaSoEm:
                Array.isArray(r.escritaSoEm) && r.escritaSoEm.length ? r.escritaSoEm : undefined,
              naoLerNemCitar:
                Array.isArray(r.protegidos) && r.protegidos.length ? r.protegidos : undefined
            })
          ),
          // Os endereços que o teste de rede confere são da rede do cliente: aqui vai só quantos são, como o host do banco.
          rede: soOQueTem({
            vpn: c.rede?.tipo ?? 'nenhuma',
            perfil: c.rede?.perfil,
            // 13/12: a VPN sobe quando a atividade abre e fica até o fim dela (a opção da tela Rede, por projeto).
            ligaQuandoAAtividadeAbre:
              c.rede?.tipo && c.rede.tipo !== 'nenhuma' ? c.rede.ligarNaAtividade === true : undefined,
            enderecosDoTeste: Array.isArray(c.rede?.alvos) ? c.rede.alvos.length : undefined
          }),
          integracoes: soOQueTem({
            vercel: integracao(c.integracoes?.vercel),
            railway: integracao(c.integracoes?.railway)
          }),
          azure: azure
            ? soOQueTem({
                conectado: azure.conectado === true,
                organizacao: azure.organizacao,
                projetoNoAzure: azure.config?.projeto,
                itensAcompanhados: azure.config?.itens,
                responsavel: azure.config?.responsavel,
                ultimaSincronizacao: azure.ultima
                  ? soOQueTem({
                      em: azure.ultima.em,
                      deuCerto: azure.ultima.ok === true,
                      cards: azure.ultima.cards,
                      mensagem: azure.ultima.mensagem
                    })
                  : undefined
              })
            : undefined,
          variaveis: variaveis
            ? soOQueTem({
                total: itensDeVariavel.length,
                soOsNomes:
                  'O valor de nenhuma variável sai pela conversa, nem o das que não são segredo.',
                itens: itensDeVariavel.slice(0, MAX_VARIAVEIS_NA_LISTA).map((v) =>
                  soOQueTem({
                    nome: v.nome,
                    ambiente: v.ambiente,
                    grupo: v.grupo,
                    descricao: v.descricao || undefined,
                    segredo: v.segredo === true,
                    definida: v.definida === true
                  })
                ),
                cortado:
                  itensDeVariavel.length > MAX_VARIAVEIS_NA_LISTA
                    ? `vieram as ${MAX_VARIAVEIS_NA_LISTA} primeiras`
                    : undefined
              })
            : undefined,
          onboarding:
            c.onboarding?.falta === true
              ? soOQueTem({
                  falta: true,
                  oQueIssoQuerDizer:
                    'Falta a documentação (.IA) de algum repositório: o próximo pedido começa pelo onboarding.',
                  bloqueio: c.onboarding.fila?.bloqueio
                })
              : undefined,
          naoDeuParaLer: faltou.length ? faltou : undefined
        })
      }
    },
    {
      name: 'ficha_de_qa',
      description:
        'A ficha de QA de um projeto, só para ler: os hosts em que a prova de tela e de API pode rodar, os logins declarados (pelo NOME das variáveis, nunca o valor), o ambiente de teste, se a QA pode criar dados e como, os roteiros de tela e as observações. É o que a QA e a Arquiteta leem para provar um critério. Use para saber se um pedido tem como ser provado na tela ("a QA consegue logar aí?", "em que ambiente ela testa?") antes de escrevê-lo. Antes de montar os passos para chegar a uma tela, peça o roteiro que chega nela (parâmetro `roteiro`): vêm os passos já provados, prontos para o arquivo de passos da prova. Os passos de um login vêm só pelo nome da ação, sem o que é digitado. Mudar a ficha ainda é na web da Mikoshi.',
      inputSchema: {
        type: 'object',
        properties: {
          projeto: { type: 'string', description: 'O apelido do projeto.' },
          roteiro: {
            type: 'string',
            description:
              'O nome de um roteiro de tela da ficha: a resposta traz também os passos dele, inteiros. Peça antes de montar passos para uma tela a que ele chega. Os nomes vêm na resposta sem este parâmetro.'
          }
        },
        required: ['projeto'],
        additionalProperties: false
      },
      async executar({ projeto, roteiro } = {}) {
        exigirProjeto(casa, projeto)
        const r = await chamarAWeb(`/api/projetos/${projeto}/qa`, null, {
          metodo: 'GET',
          oQue: 'ler a ficha de QA',
          comoConferir: 'tente de novo em instantes'
        })
        const q = r.corpo
        if (!r.respondeu || !q || typeof q !== 'object')
          throw new Error(
            `A plataforma não devolveu a ficha de QA de ${projeto}: ${r.mensagem ?? 'resposta sem o que se esperava'}`
          )
        const ambientesDisponiveis =
          Array.isArray(q.ambientes) && q.ambientes.length ? q.ambientes : undefined
        const f = q.ficha
        if (roteiro !== undefined && (!f || typeof f !== 'object'))
          throw new Error(
            q.existe
              ? `roteiro: a ficha de QA de ${projeto} não abre${q.erro ? ` (${q.erro})` : ''}.`
              : `roteiro: o projeto ${projeto} não tem ficha de QA, logo não há roteiro de tela.`
          )
        if (!f || typeof f !== 'object')
          return soOQueTem({
            projeto,
            existe: q.existe === true,
            erro: q.erro,
            semFicha: q.existe
              ? undefined
              : 'Este projeto não tem ficha de QA: a prova de tela e de API fica sem host liberado. Ela se preenche na web da Mikoshi (Configuração → QA).',
            ambientesDisponiveis
          })
        const linhas = (l) =>
          Array.isArray(l) && l.length
            ? l.filter(ehTexto).map((t) => cortado(t, LIMITE_DE_REGRA * 2))
            : undefined
        // O passo de um login pode trazer texto digitado: daqui sai só o nome de cada ação, na ordem.
        const acoes = (passos) =>
          Array.isArray(passos) ? passos.map((p) => (ehTexto(p?.acao) ? p.acao : '?')) : []
        return soOQueTem({
          projeto,
          existe: true,
          modificadaEm: quando(q.modificadoEm),
          hosts: Array.isArray(f.hosts) ? f.hosts : [],
          ambienteDeTeste: f.ambienteDeTeste,
          podeCriarDados: typeof f.podeCriarDados === 'boolean' ? f.podeCriarDados : undefined,
          dadosDeTeste: f.dadosDeTeste
            ? soOQueTem({
                criar: linhas(f.dadosDeTeste.criar),
                limpar: linhas(f.dadosDeTeste.limpar)
              })
            : undefined,
          observacoes:
            ehTexto(f.observacoes) && f.observacoes.trim()
              ? cortado(f.observacoes.trim(), 2000)
              : undefined,
          logins: (Array.isArray(f.logins) ? f.logins : []).map((l) =>
            soOQueTem({
              nome: l.nome,
              descricao: l.descricao,
              url: semCredencialNaUrl(l.url),
              variaveis: soNomesDeVariavel(l.segredos),
              entrouQuando: l.entrouQuando,
              passos: acoes(l.passos),
              hosts: Array.isArray(l.hosts) && l.hosts.length ? l.hosts : undefined
            })
          ),
          roteiros:
            Array.isArray(f.roteiros) && f.roteiros.length
              ? f.roteiros.map((t) =>
                  soOQueTem({
                    nome: t.nome,
                    para: t.para,
                    passos: Array.isArray(t.passos) ? t.passos.length : 0,
                    nota: t.nota
                  })
                )
              : undefined,
          roteiro: roteiro === undefined ? undefined : roteiroDaFicha(projeto, f, roteiro),
          ambientesDisponiveis
        })
      }
    }
  ]
}
