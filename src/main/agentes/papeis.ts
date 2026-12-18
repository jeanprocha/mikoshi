/**
 * G.29 (docs/PLANO-G29.md §1 e §4) — os PAPÉIS da atividade e a máquina que escolhe quem está com a bola.
 *
 * Módulo PURO, de propósito: nenhuma importação em tempo de execução (nem do SDK, nem de `atividades.ts`, nem de `fs`).
 * Quem decide a perna da sessão é a ponte (`decidirPerna`, passo 1d), que roda na VPS, e quem monta as ferramentas é
 * `arquiteta.ts` (passo 1c); os dois precisam da MESMA tabela, e a tabela só pode ser uma — a divergência entre "o que
 * a ponte acha que o papel é" e "o que o servidor MCP liberou" é exatamente a segunda história sobre o ciclo que a
 * §0.3.2 proíbe. Por isso aqui só entram tipos (apagados na compilação) e dados.
 *
 * O papel é DERIVADO do estado em disco (`atividade.json`), nunca de argumento de linha de comando: a plataforma web e o
 * vigia relançam a sessão sem saber de papéis, e o que eles relançam tem de cair no mesmo agente que caiu antes da queda.
 */
import type { EstadoAtividade } from '../atividades'

/** Os quatro agentes que têm sessão própria do SDK. O dev (executor), o revisor e o observador são processos filhos. */
export type Papel = 'po' | 'arquiteta' | 'techlead' | 'qa'

/**
 * Os três momentos da Arquiteta (G29 §4.2): cada um tem o contrato, o modelo e a lista de ferramentas do momento — plano,
 * triagem (só quando o techlead pede) e fechamento. Desde o item 8 (28/10) a SESSÃO é uma só, retomada nos três (a ponte
 * troca o contrato a cada `resume`); o estado continua lido da pasta.
 */
// FLUXO-V3 (30/10): `revisao` é o review do código ANTES da publicação (só em plano com fase de publicação); o fechamento fica enxuto.
export type Momento = 'plano' | 'triagem' | 'revisao' | 'fechamento'

/**
 * Quem pode aparecer como `ator` num evento do JSONL: os quatro papéis, mais os processos filhos e o Jean. O
 * `executor` fica com este nome (a plataforma web já o conhece); no desenho ele é o "dev".
 */
export const ATORES = ['po', 'arquiteta', 'techlead', 'executor', 'revisor', 'observador', 'qa', 'jean'] as const
export type Ator = (typeof ATORES)[number]

export const PAPEIS: readonly Papel[] = ['po', 'arquiteta', 'techlead', 'qa']

export function ehPapel(x: unknown): x is Papel {
  return typeof x === 'string' && (PAPEIS as readonly string[]).includes(x)
}

/** O modelo padrão da PO e da Arquiteta (`MODELO_ARQUITETA`, trabalho.ts) e o da execução (`modeloPosGate`, arquiteta.ts). */
export const MODELO_PADRAO_ARQUITETA = 'claude-opus-5-5'
export const MODELO_PADRAO_EXECUCAO = 'claude-sonnet-5-5'
/**
 * Item 18 (PENDENCIAS-V2, 28/10): o modelo de rotina — onde a decisão já vem pronta. Depois da rodada 0 da REIN (28/10) só a
 * TRIAGEM fica nele: a Arquiteta decide sobre um pedido do techlead com o projeto já lido pelo plano. O techlead e a QA saíram
 * (ver `MODELO_PADRAO_TECHLEAD`/`MODELO_PADRAO_QA`).
 */
export const MODELO_PADRAO_HAIKU = 'claude-haiku-5-5'
/**
 * Decisão do Jean depois da rodada 0 (PENDENCIAS-V2, "Decisões do Jean depois da rodada 0", 28/10): o techlead é NO MÍNIMO Sonnet,
 * sem exceção — na rodada 0 o techlead em Haiku serviu, mas a QA em Haiku errou em série (id, login, leitura, idioma, pergunta ao Jean
 * 3×) e o custo de um techlead errado é a atividade inteira. A variável `MIKOSHI_MODELO_TECHLEAD` (e a reserva
 * `MIKOSHI_ARQUITETA_MODELO_EXECUCAO`) não pode baixá-lo: Haiku nelas vale Sonnet, e a ponte avisa (`escolherModeloDoPapel`).
 */
export const MODELO_PADRAO_TECHLEAD = MODELO_PADRAO_EXECUCAO
/**
 * A QA é "decisão na hora" (mesma decisão do Jean): a Arquiteta escolhe o modelo no plano (`plano.json.qa.modelo`, gravado por
 * `definir_fases`), Sonnet por padrão, Haiku quando as provas são simples. Sem o campo no plano vale este padrão.
 */
// 08/11 (decisão do Jean): a QA no desenho do dev — Haiku 5.5, esforço baixo (ponte-arquiteta.mjs), executa e relata.
export const MODELO_PADRAO_QA = 'claude-haiku-5-5'

/** O modelo é um Haiku? (qualquer versão: `claude-haiku-4-5`, `claude-haiku-5`…). */
export function ehHaiku(modelo: string | null | undefined): boolean {
  return /haiku/i.test(String(modelo ?? ''))
}

/**
 * Uma lista curta no lugar de `vercel_*` e `publicar_branch`: essas ferramentas só existem se a ficha do projeto liberou
 * a integração (`planoAcessos.permitidas`, `opts.integracoes`), e quem sabe isso é a fiação da ponte (passo 1d), não
 * esta tabela. O marcador diz "aqui entram as integrações que a ficha permitir" e o consumidor o expande.
 */
export const MARCADOR_INTEGRACOES = '@integracoes'

/**
 * As ferramentas de cada papel (PLANO-G29 §4). Por que listas fechadas e curtas: o contrato de cada agente cabe em 8 mil
 * caracteres justamente porque o agente só vê as ferramentas do papel — a Arquiteta de hoje tem 26 e conduz fase a fase,
 * e é isso que custou 47% da conta de condução. Ferramenta que o papel não tem é regra que o contrato não precisa repetir.
 *
 * As ferramentas NOVAS do G29 (`julgar_fase`, `registrar_achado`, `pedir_triagem`, `responder_triagem`,
 * `entregar_para_qa`, `entregar_veredito_qa`, `chamar_api`, `registrar_pendencias`) entram aqui antes de existirem em
 * `arquiteta.ts` (o passo 1c as cria): quem filtra as ferramentas reais por esta lista simplesmente não acha o que ainda
 * não nasceu, e o teste do 1c confere que toda ferramenta listada aqui existe.
 */
export const FERRAMENTAS_POR_PAPEL = {
  // A PO entende o pedido e escreve a SPEC: nada de execução, git, ambiente ou Vercel (G29 §4.1).
  // Bloco 4 (item 16): o discovery dela é pela EXPERIÊNCIA — `ver_tela` (foto e texto da tela atual) e `chamar_api` SÓ de leitura (GET/HEAD,
  // a ferramenta recusa o resto para a PO); o `observar_projeto` dela não lê código (`leitura-da-po.ts`).
  po: [
    'estado_da_atividade',
    'iniciar_atividade',
    // 18/12: o pedido "assuma a registrada X" (a web lança uma instância própria para ela, sob executor) chega à PO, não a uma
    // Arquiteta de plano: sem a ferramenta aqui o pedido virava uma atividade nova qualquer.
    'assumir_atividade',
    'observar_projeto',
    'ver_tela',
    'chamar_api',
    // 14/11 (ponto 6): o GET assinado no legado (api/v1) pelo kit de prova, sem cartão — o comportamento de hoje antes da SPEC.
    'ler_legado',
    // 15/11 (avaliação de 14/11, foco 1.1): a SPEC inteira numa chamada, estruturada; registrar_atividade fica para notas.
    'escrever_spec',
    'registrar_atividade',
    'perguntar_ao_jean',
    'anotar_no_caderno',
    'aprovar_spec',
    'cancelar_atividade'
  ],
  // Plano: tecnologia e método. `iniciar_atividade` e `aprovar_spec` só entram quando NÃO há PO (ver `FERRAMENTAS_DO_PLANO_SEM_PO`).
  'arquiteta-plano': [
    'estado_da_atividade',
    'observar_projeto',
    'procurar_consumidores',
    'consultar_ambiente',
    // 14/11 (ponto 6): o GET assinado no legado antes do plano (o kit rodava só depois dele, pelo techlead).
    'ler_legado',
    // 15/11 (avaliação de 14/11, foco 1.1): o ensaio do roteiro de API (só GET/HEAD) antes do ok do plano; o aprovar_plano confere a chamada.
    'chamar_api',
    'simular_guarda',
    'definir_fases',
    // 08/11: corrigir o plano em partes, sobre o rascunho do último definir_fases.
    'ajustar_plano',
    'aprovar_plano',
    'perguntar_ao_jean',
    'anotar_no_caderno',
    'registrar_atividade',
    'cancelar_atividade'
  ],
  // Triagem: três saídas e só três (fase agora, pendência, pergunta ao Jean) — por isso nenhuma ferramenta de execução (G29 §4.2).
  // PENDENCIAS-V3 1.17 (AR, P2b da REIN, 29/10): `acrescentar_fase` saiu daqui — `responder_triagem` com decisão "fase" É o
  // acrescentar, e com as duas a Arquiteta gravava a mesma fase duas vezes (5 cópias numa atividade).
  'arquiteta-triagem': [
    'estado_da_atividade',
    'observar_projeto',
    'perguntar_ao_jean',
    'responder_triagem',
    'anotar_no_caderno',
    'registrar_atividade'
  ],
  // FLUXO-V3 (30/10): a REVISÃO do código, antes da publicação — o review final (Opus), as correções (origem review) e a liberação
  // da publicação. Sem consolidar, sem concluir, sem ambiente: a bola volta ao techlead, que publica e entrega à QA.
  'arquiteta-revisao': [
    'estado_da_atividade',
    'observar_projeto',
    'revisar_mudanca',
    'acrescentar_fase',
    'liberar_publicacao',
    'registrar_pendencias',
    // 02/11: o que o Jean pediu em arquivo e não é documentação do projeto (o C11 da B1) vai para provas/ da atividade.
    'registrar_prova',
    'pedir_rodada_extra_da_qa',
    'perguntar_ao_jean',
    'anotar_no_caderno',
    'registrar_atividade',
    'cancelar_atividade'
  ],
  // Fechamento: o review final (quando não houve revisão antes da publicação), a consolidação, a documentação da base da verdade
  // e a conclusão. `registrar_pendencias` substitui a pergunta "Atacar agora / Parar aqui" que existia durante a execução (G29 §2.9).
  'arquiteta-fechamento': [
    'estado_da_atividade',
    'observar_projeto',
    'revisar_mudanca',
    'acrescentar_fase',
    // PENDENCIAS-V2 item 13 (28/10): um review final por atividade; a correção que sai dele é conferida pela própria Arquiteta.
    'conferir_correcao',
    // G29, decisão 9 do Jean (27/10): documentação é da Arquiteta — um subagente próprio, sem fase, só no fechamento.
    'documentar',
    'registrar_pendencias',
    'registrar_prova',
    'pedir_rodada_extra_da_qa',
    'consolidar',
    'corrigir_commit',
    'publicar_no_ambiente',
    // 14/11 (ponto 2): refaz o último plano de publicação que rodou inteiro (a republicação depois de uma correção, sem fase nova).
    'republicar_no_ambiente',
    'executar_no_ambiente',
    'consultar_ambiente',
    'perguntar_ao_jean',
    'anotar_no_caderno',
    'registrar_atividade',
    'concluir_atividade',
    'cancelar_atividade',
    'assumir_atividade',
    MARCADOR_INTEGRACOES
  ],
  // O techlead conduz o laço de fase, mas não muda o escopo nem pergunta ao Jean: quem muda o escopo é a Arquiteta, pela triagem (G29 §4.3).
  // Decisão 8 do Jean (27/10): o que é pequeno e está no contexto da atividade é dele — `acrescentar_fase`, SÓ com `origem: 'techlead'` e
  // dentro de limites que a ferramenta mede (critério já aprovado, arquivos já tocados, instrução curta, teto por atividade).
  techlead: [
    'estado_da_atividade',
    'executar_fase',
    'executar_fases',
    // Decisão do Jean depois da rodada 0 da REIN (28/10): o techlead decide o teste da fase (arquivo, caso, novo/estendido/já coberto)
    // antes de o dev escrever — `executar_fase` recusa a fase sem o teste decidido (ferramentas-techlead.ts, `decidir_teste`).
    'decidir_teste',
    // 09/11: o diff da fase, que o techlead não tinha como ler (sem Read) — duas triagens na atividade do preview ctrle.
    'ler_diff_da_fase',
    'julgar_fase',
    'anotar_no_caderno',
    'reabrir_fase',
    'acrescentar_fase',
    'registrar_evidencia',
    'registrar_achado',
    'pedir_triagem',
    'entregar_para_qa',
    // 14/11 (ponto 1 da avaliação da semana): a reprovação da QA só abre fase depois que o techlead diz a causa.
    'classificar_reprovacao',
    // FLUXO-V3: com fase de publicação no plano, as fases de código vão ao review ANTES de publicar.
    'entregar_para_revisao',
    'observar_projeto',
    'executar_no_ambiente',
    // AO (REIN, 29/10): sem esta, o techlead pedia cartão ao Jean para `git log`, `cat` e `grep` no teste05 — leitura, pelo
    // executar_no_ambiente, porque consultar_ambiente lhe era negada pelo SDK ("ferramenta de outro papel").
    'consultar_ambiente',
    'enviar_ao_ambiente',
    // 01/11 (REIN, GET /clientes/{cod}): a fase de ambiente busca a branch no origin, e o commit só existia no fechamento — o Jean
    // commitou e deu push à mão quatro vezes. Commit + push do código das fases ok, no meio da atividade.
    'publicar_codigo',
    // PENDENCIAS-V3 1.25 (AZ, prova da P2b, 29/10): a fase de ambiente é do techlead e o texto dela manda "monte UM plano em
    // publicar_no_ambiente" — mas a ferramenta só existia no fechamento. Ele publicou passo a passo: 25 cartões, 57 min do Jean.
    'publicar_no_ambiente',
    // 14/11 (ponto 2): a republicação depois de uma correção, sem triagem nem fase de ambiente nova.
    'republicar_no_ambiente',
    'subir_preview',
    // PENDENCIAS-V2 item 7 (REIN 27/10: o techlead tentou `testar_na_tela`, que não é dele, antes de entregar à QA): `ver_tela` para
    // conferir que a tela subiu antes de `entregar_para_qa`. A PROVA de critério continua sendo da QA (`testar_na_tela`).
    'ver_tela',
    // BK (1.36, 30/10): a conferência pós-publicação pela URL da ficha (GET /versao) é do techlead — a chamada foi negada e ele
    // contornou com `curl` em consultar_ambiente. A PROVA de critério de API continua sendo da QA.
    'chamar_api',
    'simular_guarda',
    'registrar_atividade'
  ],
  // A QA prova pela interface: sem leitura de repositório, sem git, sem escrita (G29 §4.5).
  // Bloco 5 (item 20): `ver_tela` (explorar uma URL sem roteiro) e `dados_de_teste` (criar e limpar massa no ambiente de teste da ficha).
  qa: [
    'estado_da_atividade',
    'testar_na_tela',
    'ver_tela',
    'chamar_api',
    'dados_de_teste',
    // F7 do FLUXO-V3 (decisão do Jean, 30/10): leitura do código da interface só para achar seletor, rota e testid — nunca para julgar.
    'ler_tela_no_codigo',
    'subir_preview',
    'consultar_ambiente',
    'registrar_atividade',
    'entregar_veredito_qa'
  ]
} as const satisfies Record<string, readonly string[]>

export type ChaveDeFerramentas = keyof typeof FERRAMENTAS_POR_PAPEL

/**
 * Sem PO a Arquiteta escreve a SPEC e o plano num ok só (`gateUnico`), então o momento do plano também abre a atividade
 * e pede o ok da SPEC. Com PO essas duas são da PO, e a Arquiteta nem as vê.
 */
export const FERRAMENTAS_DO_PLANO_SEM_PO: readonly string[] = ['iniciar_atividade', 'aprovar_spec']

/** A chave de `FERRAMENTAS_POR_PAPEL` de um papel e momento. */
export function chaveDeFerramentas(papel: Papel, momento?: Momento): ChaveDeFerramentas {
  if (papel !== 'arquiteta') return papel
  // Arquiteta sem momento (modo consulta/exec-*, atividade antiga) cai no plano: é a lista mais próxima do que ela fazia.
  return `arquiteta-${momento ?? 'plano'}` as ChaveDeFerramentas
}

/**
 * As ferramentas do papel, já com a exceção do plano sem PO aplicada. O `@integracoes` continua na lista: expandi-lo é
 * da fiação (passo 1d), que é quem conhece a ficha do projeto.
 */
export function ferramentasDoPapel(papel: Papel, momento: Momento | undefined, opcoes: { comPo?: boolean } = {}): string[] {
  const base: string[] = [...FERRAMENTAS_POR_PAPEL[chaveDeFerramentas(papel, momento)]]
  if (papel === 'arquiteta' && (momento ?? 'plano') === 'plano' && opcoes.comPo === false) {
    for (const f of FERRAMENTAS_DO_PLANO_SEM_PO) if (!base.includes(f)) base.push(f)
  }
  return base
}

/** Os modos de hoje da ponte (`ponte-arquiteta.mjs`): ficam como estão, só que agora têm nome de papel. */
export type ModoDaSessao = 'consulta' | 'exec-spec' | 'exec-plan'

export type EntradaDoPapel = {
  /** Estado em `atividade.json`; ausente = sem atividade (ainda é só um pedido). */
  estado?: EstadoAtividade | null
  /** O perfil declarado em `iniciar_atividade`; só existe depois dele. */
  perfil?: { tipo?: string | null; porte?: string | null } | null
  /** `triagem.json` aberta (sem `resposta`) — só conta com a atividade `executando`. */
  triagemAberta?: boolean
  /** FLUXO-V3: `atividade.revisaoDoCodigo` gravado e ainda sem `liberadaEm` — só conta com a atividade em `revisao`. */
  revisaoDoCodigoAberta?: boolean
  /** O modo da sessão: nele o papel não muda, a ponte trata como sempre tratou. */
  modo?: ModoDaSessao | null
  /**
   * Atividade gravada antes do G29: sem `comPo` e sem `agente`. A atividade em curso na VPS no dia da troca precisa
   * terminar do jeito que começou (PLANO-G29 §2: "`agente` ausente é arquiteta"), então todo estado a partir de `spec`
   * cai na Arquiteta sem momento. `recebida` e `registrada` não entram: são o começo de uma atividade, ainda sem papel gravado.
   */
  legado?: boolean
}

export type PapelEMomento = { papel: Papel; momento?: Momento }

/**
 * Espelho de `gateUnico` (atividades.ts): SPEC e plano num ok só — tudo que não é desenvolvimento, e o desenvolvimento
 * pequeno. Sem tipo declarado vale a regra antiga (há PO). É uma CÓPIA de propósito: este módulo não importa
 * `atividades.ts` em tempo de execução (ver o cabeçalho), e `testar-agentes-estado.mjs` confere as duas contra todas as
 * combinações de tipo e porte — se uma mudar sem a outra, o teste quebra.
 */
export function semPoPeloPerfil(perfil: EntradaDoPapel['perfil']): boolean {
  if (!perfil || !perfil.tipo) return false
  return perfil.tipo !== 'desenvolvimento' || perfil.porte === 'pequeno'
}

/**
 * Quem está com a bola (PLANO-G29 §1). A tabela, por estado:
 *  - sem atividade, `recebida`, `registrada`, `spec`: PO — salvo perfil que dispensa PO (`semPoPeloPerfil`), em que a
 *    Arquiteta faz SPEC e plano num ok só (decisão 3 do Jean: porte pequeno e tipos sem desenvolvimento não têm PO);
 *  - `plano`, `aguardando-ok`: Arquiteta (plano);
 *  - `executando`: techlead — ou a Arquiteta (triagem) enquanto houver `triagem.json` sem resposta;
 *  - `qa`: QA;
 *  - `revisao` com `revisaoDoCodigoAberta`: Arquiteta (revisao — FLUXO-V3, o review antes da publicação);
 *  - `revisao`, `aguardando-merge`: Arquiteta (fechamento).
 * `modo` ganha de tudo: `consulta`, `exec-spec` e `exec-plan` são a Arquiteta de hoje, sem momento.
 */
export function papelAtual(entrada: EntradaDoPapel): PapelEMomento {
  if (entrada.modo) return { papel: 'arquiteta' }
  const estado = entrada.estado ?? null

  const semAtividade = estado === null || estado === 'concluida' || estado === 'cancelada'
  const comecoDaAtividade = estado === 'recebida' || estado === 'registrada' || estado === 'spec'

  if (entrada.legado && !semAtividade && estado !== 'recebida' && estado !== 'registrada') {
    return { papel: 'arquiteta' }
  }

  if (semAtividade || comecoDaAtividade) {
    // A PO existe onde o entendimento do pedido é o risco (G29 §3.2). O perfil só aparece depois de `iniciar_atividade`, e
    // até lá quem abre é a PO — se o perfil dispensar, a própria ferramenta avisa e a ponte troca a perna.
    if (semPoPeloPerfil(entrada.perfil)) return { papel: 'arquiteta', momento: 'plano' }
    return { papel: 'po' }
  }

  switch (estado) {
    case 'plano':
    case 'aguardando-ok':
      return { papel: 'arquiteta', momento: 'plano' }
    case 'executando':
      // A triagem interrompe o techlead: a Arquiteta abre uma sessão nova só com as ferramentas da triagem e devolve a
      // bola pelo `responder_triagem` (G29 §4.3, "nunca direto ao Jean").
      return entrada.triagemAberta ? { papel: 'arquiteta', momento: 'triagem' } : { papel: 'techlead' }
    case 'qa':
      return { papel: 'qa' }
    case 'revisao':
      // FLUXO-V3: a mesma Arquiteta, em dois momentos — a revisão do código (antes da publicação) e o fechamento (depois da QA).
      return entrada.revisaoDoCodigoAberta ? { papel: 'arquiteta', momento: 'revisao' } : { papel: 'arquiteta', momento: 'fechamento' }
    case 'aguardando-merge':
      return { papel: 'arquiteta', momento: 'fechamento' }
    default:
      // Estado que esta tabela não conhece (arquivo de uma versão futura): o degrau seguro é a Arquiteta de hoje.
      return { papel: 'arquiteta' }
  }
}

/** Item 18: a variável de ambiente de cada perna (a "régua por momento"). A chave é a de `chaveDeModelo`. */
export const VARIAVEL_DE_MODELO = {
  po: 'MIKOSHI_MODELO_PO',
  'arquiteta-plano': 'MIKOSHI_MODELO_ARQUITETA_PLANO',
  'arquiteta-triagem': 'MIKOSHI_MODELO_ARQUITETA_TRIAGEM',
  'arquiteta-fechamento': 'MIKOSHI_MODELO_ARQUITETA_FECHAMENTO',
  techlead: 'MIKOSHI_MODELO_TECHLEAD',
  qa: 'MIKOSHI_MODELO_QA'
} as const satisfies Record<string, string>

export type ChaveDeModelo = keyof typeof VARIAVEL_DE_MODELO

/** A perna que tem modelo próprio: os mesmos seis degraus de `VARIAVEL_DE_MODELO`. Arquiteta sem momento cai no plano (como em `chaveDeFerramentas`). */
export function chaveDeModelo(papel: Papel, momento?: Momento): ChaveDeModelo {
  if (papel !== 'arquiteta') return papel
  return `arquiteta-${momento ?? 'plano'}` as ChaveDeModelo
}

/**
 * PENDENCIAS-V3 1.24 (AY) e 1.31 (BF), decisão do Jean na avaliação da quinta atividade da REIN (30/10): diagnóstico de ambiente e
 * de contrato é do Opus; o Haiku fica só com a triagem de formato e escopo. Por quê: a triagem t-1 (Haiku) decidiu `git reset --hard`
 * no servidor como fase de dev (contra a regra do Jean: nunca git no servidor) e a t-2 disse que o Web "não mudou" olhando só o
 * `git log` (as fases estavam sem commit). Ler o servidor e o contrato é raciocínio, não rotina.
 */
export const RE_TRIAGEM_DE_AMBIENTE =
  /servidor|homolog|produ[çc][ãa]o|publica|build|dist\b|git|\b50[0-9]\b|ambiente|reload|php-?fpm|opcache|contrato|rota|api\/v1|banco|sql|tabela/i

/** O que a ponte lê de `triagem.json` (e do plano) para decidir se a triagem é de ambiente/contrato: o motivo, o `bloqueia` e se a fase citada é `tipo: 'ambiente'`. */
export type TriagemParaOModelo = { motivo?: string | null; bloqueia?: boolean; faseDeAmbiente?: boolean }

/** Por que esta triagem merece o modelo forte (o texto vai no evento `agente`, `modeloPorque`); `null` = triagem de formato/escopo, Haiku. */
export function porqueATriagemPedeOModeloForte(t: TriagemParaOModelo | null | undefined): string | null {
  if (!t) return null
  if (t.faseDeAmbiente) return 'triagem de ambiente (a fase citada é de ambiente)'
  if (t.motivo && RE_TRIAGEM_DE_AMBIENTE.test(t.motivo)) return 'triagem de ambiente ou contrato (o motivo fala de servidor, publicação, git, contrato ou banco)'
  if (t.bloqueia === true) return 'triagem que bloqueia a execução (decisão cara se errar)'
  return null
}

/** O que a ponte sabe da atividade e que pesa na escolha do modelo: o modelo da QA que o plano escolheu (`plano.json.qa.modelo`) e a triagem aberta. */
export type ExtrasDoModelo = { modeloDaQa?: string | null; triagem?: TriagemParaOModelo | null }

/** O modelo da perna e, quando uma variável foi ignorada por descer abaixo do piso, o aviso que a ponte emite (evento `aviso`); `porque` só quando a escolha saiu da regra padrão. */
export type EscolhaDeModelo = { modelo: string; aviso?: string; porque?: string }

/**
 * O modelo de cada perna (PLANO-G29 §5, revisto pelo item 18 de 28/10 e pelas decisões do Jean depois da rodada 0, 28/10). A ordem
 * de quem manda:
 *  1. a variável da perna (`MIKOSHI_MODELO_PO`, `…_ARQUITETA_PLANO|TRIAGEM|FECHAMENTO`, `…_TECHLEAD`, `…_QA`), se não vazia;
 *  2. techlead: `MIKOSHI_ARQUITETA_MODELO_EXECUCAO` (a reserva de antes), depois Sonnet — e NUNCA abaixo de Sonnet: Haiku em qualquer
 *     das duas variáveis vale Sonnet, com `aviso` (decisão do Jean, 28/10: "o techlead é no mínimo Sonnet, sem exceção");
 *  3. QA: a variável manda quando existe (é a régua do Jean na VPS); sem ela, o que o plano escolheu para ESTA atividade
 *     (`extras.modeloDaQa`, de `plano.json.qa.modelo` — a Arquiteta decide na hora: Sonnet, ou Haiku quando as provas são simples);
 *     sem os dois, a reserva `MIKOSHI_ARQUITETA_MODELO_EXECUCAO` e, por fim, Sonnet;
 *  4. PO, plano e fechamento: o `modeloArg` da sessão (Opus, ou o capricho do Jean) e, sem ele, Opus — entender errado o pedido,
 *     planejar mal e fechar mal são os erros caros do fluxo;
 *  5. triagem: Haiku — salvo triagem de ambiente/contrato, que leva o modelo da Arquiteta do plano (ver `porqueATriagemPedeOModeloForte`) —
 *     e o `modeloArg` NÃO vale para o Haiku — o vigia relança a triagem passando Opus (a tabela dele ainda é a de antes) e isso
 *     desfaria o padrão. A triagem decide sobre um pedido do techlead com o projeto já lido pelo plano (item 8), então é rotina.
 * O resultado vale por perna, não por papel: uma Arquiteta que retoma a sessão do plano (item 8) pode mudar de modelo entre os
 * momentos (o `resume` aceita `model`); o evento `agente` registra o da perna.
 */
export function escolherModeloDoPapel(
  papel: Papel,
  momento: Momento | undefined,
  modeloArg: string | null | undefined,
  env: Record<string, string | undefined> = {},
  extras: ExtrasDoModelo = {}
): EscolhaDeModelo {
  const chave = chaveDeModelo(papel, momento)
  const variavel = VARIAVEL_DE_MODELO[chave]
  const especifico = env[variavel]?.trim()
  const reserva = env.MIKOSHI_ARQUITETA_MODELO_EXECUCAO?.trim()
  if (papel === 'techlead') {
    // O piso: a variável que aponta Haiku é ignorada, e o aviso diz qual — mudar a régua na VPS não pode baixar o techlead calado.
    const [origem, pedido] = especifico ? [variavel, especifico] : reserva ? ['MIKOSHI_ARQUITETA_MODELO_EXECUCAO', reserva] : [null, null]
    if (pedido && ehHaiku(pedido)) {
      return {
        modelo: MODELO_PADRAO_TECHLEAD,
        aviso: `o techlead é no mínimo Sonnet (decisão do Jean, 28/10, depois da rodada 0 da REIN): ${origem}=${pedido} foi ignorada e a perna roda em ${MODELO_PADRAO_TECHLEAD}.`
      }
    }
    return { modelo: pedido ?? MODELO_PADRAO_TECHLEAD }
  }
  if (especifico) return { modelo: especifico }
  if (papel === 'qa') {
    const doPlano = typeof extras.modeloDaQa === 'string' ? extras.modeloDaQa.trim() : ''
    return { modelo: doPlano || reserva || MODELO_PADRAO_QA }
  }
  if (chave === 'arquiteta-triagem') {
    const porque = porqueATriagemPedeOModeloForte(extras.triagem)
    if (porque) return { modelo: modeloArg || MODELO_PADRAO_ARQUITETA, porque }
    return { modelo: MODELO_PADRAO_HAIKU }
  }
  return { modelo: modeloArg || MODELO_PADRAO_ARQUITETA }
}

/** Só o modelo (a assinatura de sempre, que o vigia e os testes usam). O aviso é de quem conduz a perna: ver `escolherModeloDoPapel`. */
export function modeloDoPapel(
  papel: Papel,
  momento: Momento | undefined,
  modeloArg: string | null | undefined,
  env: Record<string, string | undefined> = {},
  extras: ExtrasDoModelo = {}
): string {
  return escolherModeloDoPapel(papel, momento, modeloArg, env, extras).modelo
}
