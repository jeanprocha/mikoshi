/**
 * O que o envio de arquivos, os dados de teste e a leitura do legado têm em comum entre a ferramenta (`arquiteta.ts`, `ferramentas-qa.ts`) e a
 * linha de comando da VPS (`ponte/ambiente-b3b.mjs`, lote B3b, 19/12/2026).
 *
 * Numa atividade dentro de uma instância do executor (`MIKOSHI_ACAO_BASE`) não há VPN, credencial nem ssh para o servidor do cliente: a
 * ferramenta pede à VPS (canal de `ponte/ambiente-por-procuracao.mjs`) e a VPS roda a MESMA lógica com a ficha DELA. Por isso a lógica que
 * vivia dentro dos handlers mora aqui, em funções que as duas pontas chamam pelo bundle (`ambientes.bundle.mjs`, que reexporta este arquivo):
 * ninguém tem uma cópia que possa divergir da outra. Fora da instância o comportamento é o de sempre.
 *
 * Só funções e tipos: nada aqui lê estado de atividade nem sabe do cartão (quem pergunta ao dono é a ferramenta).
 */
import { createHash } from 'crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { isAbsolute, join, relative, resolve, sep } from 'path'
import { lerAmbientes, mascararSegredosNaSaida } from './ambientes'
import { pastaIA } from './pastaIA'
import { PREFIXO_SEM_ACESSO_PELA_VPS } from './instanciaDoExecutor'

// ---------------------------------------------------------------------------------------------------------------------
// O cartão: o que o Executar autoriza (`acao` do `.pergunta.json`)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O que a aprovação de um cartão autoriza, para o executor do notebook conferir contra o texto que o dono leu. `pasta` é a do projeto relativa à
 * casa, com `/`. Cada forma tem o seu `funcao`; `acaoDoCartaoValida` (ponte/ponte-arquiteta.mjs) descarta a malformada.
 */
export type AcaoDoCartao =
  | { funcao: 'escrita'; ambiente: string; pasta: string; comando: string }
  | { funcao: 'envio'; ambiente: string; pasta: string; origem: string; destino: string; digest: string; arquivos: number; bytes: number }
  | { funcao: 'dados-de-teste'; ambiente: string; pasta: string; operacao: 'criar' | 'limpar' }
  | { funcao: 'plano'; ambiente: string; pasta: string; passos: PassoDaAcaoDoPlano[]; conferir: ConferenciaDaAcaoDoPlano[]; digests: string[]; opcoes: OpcoesDaAcaoDoPlano }

/**
 * Lote B4: os passos de um plano de publicação que vão à VPS (os `build` rodaram na instância e NÃO entram). `origem` é relativa à casa (a mesma régua do
 * envio); a impressão digital de cada `enviar` vai em `digests`, na ordem dos `enviar`. `ConferenciaDaAcaoDoPlano` é a forma que a Arquiteta passa à ferramenta
 * (snake_case), a mesma do pedido e do cartão: o executor compara os três sem converter nada.
 */
export type PassoDaAcaoDoPlano = { tipo: 'comando'; comando: string } | { tipo: 'enviar'; origem: string; destino: string }
/** As opções que a instância escolhe no pedido (hoje só o reload depois dos passos): vão na `acao` para o dono as ter aprovado e o executor as conferir. */
export type OpcoesDaAcaoDoPlano = { reloadDepoisDosPassos: boolean }
export type ConferenciaDaAcaoDoPlano = { comando?: string; url?: string; esperado_texto?: string; esperado_status?: number; esperado_vazio?: boolean }

/** O caminho relativo à casa, com `/`; `null` quando está fora da casa (ou é a própria casa). */
export function caminhoRelativoACasa(caminho: string, casa: string): string | null {
  const rel = relative(resolve(casa), resolve(caminho))
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

/**
 * Onde a origem de um envio pode estar, vista da casa da instância: o projeto (`projetos/<apelido>/<algo>`: o projeto inteiro não é um envio) ou a
 * `provas/` de uma atividade (`atividades/<slug>/provas`, ela mesma ou o que há dentro). É a MESMA régua do executor (`motivoDaOrigemDeEnvio`, em
 * executor/nucleo.mjs): cada segmento é simples (`[A-Za-z0-9_][A-Za-z0-9._-]*`: sem espaço, sem acento, sem começar por ponto) e o caminho tem até 300
 * caracteres. Era frouxa (`[^/]+`, `.+`) e deixava passar uma pasta com espaço ou acento, que o executor recusa: o dono aprovava um cartão que depois
 * não rodava. Os quatro lugares que repetem esta régua (aqui, `ambiente-por-procuracao.mjs`, `acaoDoCartaoValida` e o executor) são conferidos
 * juntos por uma tabela em `scripts/testar-executor.mjs` (casos "B3b junção").
 */
export const RE_ORIGEM_DO_ENVIO = /^(?:projetos\/[A-Za-z0-9_][A-Za-z0-9._-]*\/[A-Za-z0-9_][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*|atividades\/[A-Za-z0-9_][A-Za-z0-9._-]*\/provas(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*)$/
/** O teto do destino que o executor aceita (`AMBIENTE.DESTINO_MAXIMO`); o da guarda da ponte não tem teto, e um destino maior voltava só depois do cartão. */
export const DESTINO_DO_ENVIO_MAXIMO = 300

export function origemDoEnvioRelativaACasa(origemAbsoluta: string, casa: string): string | null {
  const rel = caminhoRelativoACasa(origemAbsoluta, casa)
  return rel !== null && rel.length <= 300 && RE_ORIGEM_DO_ENVIO.test(rel) ? rel : null
}

/**
 * O nome de ambiente que o executor aceita no pedido (`AMBIENTE_NOME_OK`, executor/nucleo.mjs): de 1 a 60 letras, números, "_", "." e "-". O nome é a chave
 * do `ambientes.json`, que não tem essa trava: um nome com espaço abriria o cartão e o executor o recusaria depois do ok. Só vale numa instância.
 */
export const AMBIENTE_NOME_DO_EXECUTOR_OK = /^[\p{L}\p{N}_.-]{1,60}$/u

/** O destino que o executor aceita para um envio de uma instância: absoluto, só `[A-Za-z0-9_./-]`, sem segmento `..`, até 300 caracteres. `null` = vale; senão o motivo. */
export function motivoDoDestinoDoEnvioNaInstancia(destino: string): string | null {
  if (destino.length > DESTINO_DO_ENVIO_MAXIMO) return `o destino passa de ${DESTINO_DO_ENVIO_MAXIMO} caracteres, o teto do envio de uma atividade em instância`
  if (!/^\/[A-Za-z0-9_./-]+$/.test(destino) || destino.split('/').includes('..')) return 'o destino precisa ser um caminho absoluto do servidor (letras, números, "_", ".", "/" e "-"), sem ".."'
  return null
}

/**
 * `acao` do cartão "Executar o plano" (B4): os MESMOS passos, conferências, impressões digitais e opções do pedido à VPS; o executor confere o texto que o dono leu contra
 * eles. As `opcoes` entram porque `reloadDepoisDosPassos` é a única coisa que a instância (não confiável) escolhe no pedido: fora da `acao`, ela a mudaria depois do ok.
 */
export function acaoDePlanoDoCartao(
  pastaDoProjeto: string,
  ambiente: string,
  passos: PassoDaAcaoDoPlano[],
  conferir: ConferenciaDaAcaoDoPlano[],
  digests: string[],
  casa: string,
  opcoes: OpcoesDaAcaoDoPlano
): AcaoDoCartao | null {
  const pasta = caminhoRelativoACasa(pastaDoProjeto, casa)
  if (pasta === null) return null
  return { funcao: 'plano', ambiente, pasta, passos, conferir, digests, opcoes: { reloadDepoisDosPassos: opcoes.reloadDepoisDosPassos === true } }
}

/**
 * A ficha dispensa o cartão do plano de publicação? É a regra de FICHA de `origemDaAutorizacaoDaPublicacao` (ambienteDaAtividade.ts), que a chama: a atividade
 * (já passou do ok do plano?) é estado e quem confere é o executor; aqui só o que a ficha diz. Ambiente de teste marcado `publicaNoOkDoPlano`, nunca com "prod"
 * no nome: `'plano'` pelo ok do plano, `'merge'` (a publicação depois do merge) quando `aposOMerge`. A VPS a chama com a ficha DELA (`plano-sem-cartao`).
 */
export function dispensaDaFichaDoPlano(args: { publicaNoOkDoPlano: boolean; ambiente: string; aposOMerge?: boolean }): 'plano' | 'merge' | null {
  if (!args.publicaNoOkDoPlano || /prod/i.test(args.ambiente)) return null
  return args.aposOMerge ? 'merge' : 'plano'
}

/**
 * O texto do cartão de envio. O executor exige, no texto que o dono LEU, a origem, o destino e a impressão digital exatos (`cartaoDeEscrita`, envio): por
 * isso o molde mora numa função, e a suíte do executor monta o cartão por ELA. Fora da instância (`digest` ausente) o texto é o de sempre, sem a linha da
 * impressão digital e com "esta VPS" como lugar da origem.
 */
export function textoDoCartaoDeEnvio(a: { ambiente: string; origem: string; destino: string; porque: string; arquivos?: number; bytes?: number; digest?: string; naInstancia: boolean }): string {
  const kb = Math.max(1, Math.round((a.bytes ?? 0) / 1024))
  const linhaDaImpressao = a.digest ? `\n- impressão digital da origem (md5 dos arquivos): \`${a.digest}\`` : ''
  return `Posso ENVIAR esta pasta para "${a.ambiente}"?\n\n- de (${a.naInstancia ? 'esta instância' : 'esta VPS'}): \`${a.origem}\` — ${a.arquivos} arquivo(s), ~${kb} KB${linhaDaImpressao}\n- para (servidor, pasta nova): \`${a.destino}\`\n\nPor quê: ${a.porque}\n\nNada no servidor é sobrescrito: se o destino já existir, o envio falha. Só o botão "Executar" envia, uma vez.`
}

/** `acao` do cartão de envio (B3b): a impressão digital é a de `impressaoDigitalLocal` da origem, que o executor compara com a cópia que chega à VPS. */
export function acaoDeEnvioDoCartao(
  pastaDoProjeto: string,
  ambiente: string,
  origemRelativa: string,
  destino: string,
  digest: string,
  arquivos: number,
  bytes: number,
  casa: string
): AcaoDoCartao | null {
  const pasta = caminhoRelativoACasa(pastaDoProjeto, casa)
  if (pasta === null) return null
  return { funcao: 'envio', ambiente, pasta, origem: origemRelativa, destino, digest, arquivos, bytes }
}

/** `acao` do cartão de dados de teste (B3b): os comandos NÃO vão nela, porque quem decide quais rodam é a ficha da VPS. */
export function acaoDeDadosDoCartao(pastaDoProjeto: string, ambiente: string, operacao: 'criar' | 'limpar', casa: string): AcaoDoCartao | null {
  const pasta = caminhoRelativoACasa(pastaDoProjeto, casa)
  if (pasta === null) return null
  return { funcao: 'dados-de-teste', ambiente, pasta, operacao }
}

// ---------------------------------------------------------------------------------------------------------------------
// Chegou ao servidor?
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A chamada de ambiente CHEGOU ao servidor? Só a que chegou abre a fase de ambiente, credita a observação e vira evidência citável. A recusa da
 * guarda, o ambiente que não existe, a ficha ilegível, a VPN que não subiu e (18/12, atividade numa instância do executor) a leitura que a VPS
 * não chegou a rodar — `sem acesso ao ambiente pela VPS: …` — NÃO chegaram: o servidor nunca foi tocado.
 */
export function chegouAoServidor(r: { ok: boolean; saida: string }): boolean {
  return r.ok || !new RegExp(`^(recusado|ambiente ".*" não existe|não consegui ler os ambientes|VPN não subiu|${PREFIXO_SEM_ACESSO_PELA_VPS})`).test(r.saida)
}

/** O começo da recusa que a CLI `escrita-de-prova` (ponte/ambiente.mjs) devolve quando a ficha da VPS não reconhece o comando como prova sem cartão. */
export const RECUSA_SEM_CARTAO_DA_VPS = 'recusado: este comando só roda com o ok do Jean no cartão'
/** Idem, para o envio (`envio-de-prova`): a ficha da VPS não reconhece o destino como prova sem cartão. */
export const RECUSA_ENVIO_SEM_CARTAO_DA_VPS = 'recusado: este envio só roda com o ok do Jean no cartão'
/** Idem, para o plano de publicação (`plano-sem-cartao`): a ficha da VPS não dispensa o cartão para aquele motivo (ok do plano ou ok do merge). */
export const RECUSA_PLANO_SEM_CARTAO_DA_VPS = 'recusado: este plano só roda com o ok do Jean no cartão'
/** Idem, para os dados de teste (`dados-de-teste-sem-cartao`): a ficha da VPS não marca `podeCriarDados`. */
export const RECUSA_DADOS_SEM_CARTAO_DA_VPS = 'recusado: os dados de teste só rodam com o ok do Jean no cartão'

/**
 * A leitura OU A ESCRITA (B3a) pedida à VPS por uma atividade numa instância do executor não chegou a rodar (recusa do executor, transporte, tempo)? Diferente
 * da recusa da guarda, que já contava como tentativa: aqui nada foi medido nem em lugar nenhum, então a chamada não credita observação (que
 * destrava o ok de `marcar_fase`) nem vira linha em `consultas-ao-ambiente.md` e no índice como se fosse evidência.
 */
export function leituraSemAcessoPelaVps(r: { ok: boolean; saida: string }): boolean {
  return !r.ok && r.saida.startsWith(PREFIXO_SEM_ACESSO_PELA_VPS)
}

// ---------------------------------------------------------------------------------------------------------------------
// Dados de teste
// ---------------------------------------------------------------------------------------------------------------------

/** O pedaço da ficha de QA (`navegador.json`) que os dados de teste leem. */
export type FichaDeDadosDeTeste = {
  ambienteDeTeste?: string
  podeCriarDados?: boolean
  dadosDeTeste?: { criar: string[]; limpar: string[] }
} | null

/** O ambiente é de produção? A mesma régua de `provaSemCartao` (ambiente.mjs): o NOME contém "prod". */
export const ehAmbienteDeProducao = (nome: string): boolean => nome.toLowerCase().includes('prod')

/**
 * O que a ficha de QA permite criar ou limpar: o ambiente de teste, os comandos e se a ficha dispensa o cartão. Produção nunca, de jeito nenhum. A
 * ferramenta (com a ficha da atividade) e a CLI da VPS (com a ficha de lá) chamam esta MESMA função: a decisão que vale é a da VPS.
 */
export function decidirDadosDeTeste(
  config: FichaDeDadosDeTeste,
  args: { acao: 'criar' | 'limpar'; ambiente?: string }
): { motivo: string } | { ambiente: string; comandos: string[]; semCartao: boolean } {
  const doTeste = config?.ambienteDeTeste
  const ambiente = args.ambiente?.trim() || doTeste
  if (!ambiente) {
    return { motivo: 'a ficha de QA não declara o ambienteDeTeste (Configuração → QA, na web): sem ele não há onde criar dado, e a QA não escolhe um ambiente por conta própria. Marque o critério como nao-testavel-aqui, com este motivo, ou pergunte à Arquiteta.' }
  }
  if (ehAmbienteDeProducao(ambiente)) return { motivo: `"${ambiente}" é produção (o nome diz "prod"): dado de teste nunca é criado nem apagado em produção, nem com o ok do Jean. Recusado, nada rodou.` }
  if (!doTeste) return { motivo: `a ficha de QA não declara "${ambiente}" como ambienteDeTeste (Configuração → QA, na web) — só o Jean declara onde a QA pode criar dado. Recusado, nada rodou.` }
  if (ambiente !== doTeste) return { motivo: `o ambiente de teste da ficha é "${doTeste}"; "${ambiente}" não é ele — a QA só mexe no que a ficha declara. Recusado, nada rodou.` }
  const comandos = config?.dadosDeTeste?.[args.acao] ?? []
  if (!comandos.length) {
    return { motivo: `a ficha de QA não tem comando em dadosDeTeste.${args.acao} (Configuração → QA, na web) — sem eles não há massa para ${args.acao === 'criar' ? 'criar' : 'limpar'}. Se o critério depende de dado, marque-o nao-testavel-aqui com este motivo.` }
  }
  return { ambiente, comandos, semCartao: config?.podeCriarDados === true }
}

/** O que `rodarComandosDeDados` precisa da ponte de ambientes (a mesma de `executar_no_ambiente`). */
export type EscritaDosDados = {
  avaliarEscrita: (pastaDoProjeto: string, ambiente: string, comando: string) => { ok: boolean; motivo?: string }
  comandoEscrita: (pastaDoProjeto: string, ambiente: string, comando: string) => Promise<{ ok: boolean; saida: string; truncado?: boolean }>
}

/**
 * A guarda de escrita ANTES de tudo, em cada comando: um só recusado recusa a lista (nada rodou, ninguém foi acordado). `null` = todos passam.
 */
export function recusaDosComandosDeDados(mod: Pick<EscritaDosDados, 'avaliarEscrita'>, pastaDoProjeto: string, ambiente: string, comandos: string[]): string | null {
  const recusados = comandos.map((c, i) => ({ i, c, previa: mod.avaliarEscrita(pastaDoProjeto, ambiente, c) })).filter((x) => !x.previa.ok)
  if (!recusados.length) return null
  return `Recusado antes de rodar — nada rodou, e o Jean não foi acordado. A guarda de escrita do ambiente "${ambiente}" recusa:\n${recusados.map((x) => `- comando ${x.i + 1} (${x.c.slice(0, 120)}): ${x.previa.motivo}`).join('\n')}\nQuem corrige é o Jean, na ficha (Configuração → QA); registre isto no relato.`
}

/**
 * Roda os comandos um a um, parando no primeiro que falha (os seguintes ficam "não rodou"). Cada bloco é `$ comando`, a saída mascarada e a marca
 * `[ok|FALHOU — comando i de n]`: a ferramenta e a VPS devolvem este MESMO texto, e a instância o lê de volta pela marca.
 */
export async function rodarComandosDeDados(
  comandos: string[],
  executar: (comando: string) => Promise<{ ok: boolean; saida: string; truncado?: boolean }>,
  mascarar: (saida: string) => string,
  aoRodar?: (comando: string, ok: boolean) => void
): Promise<{ blocos: string[]; rodaram: number; falhou: boolean }> {
  const blocos: string[] = []
  let rodaram = 0
  let falhou = false
  for (const [i, comando] of comandos.entries()) {
    if (falhou) {
      blocos.push(`$ ${comando}\n(não rodou: um comando anterior falhou)`)
      continue
    }
    const r = await executar(comando)
    aoRodar?.(comando, r.ok)
    rodaram++
    if (!r.ok) falhou = true
    blocos.push(`$ ${comando}\n${mascarar(r.saida)}${r.truncado ? '\n(saída truncada)' : ''}\n[${r.ok ? 'ok' : 'FALHOU'} — comando ${i + 1} de ${comandos.length}]`)
  }
  return { blocos, rodaram, falhou }
}

/**
 * O lado da VPS dos dados de teste (`ambiente-b3b.mjs dados-de-teste[-sem-cartao]`): decide pela ficha DE LÁ e roda os comandos DE LÁ. `comCartao`
 * é o ok do dono já conferido pelo executor; sem ele só roda se a ficha da VPS dispensa o cartão (`podeCriarDados`, ambiente de teste, nunca produção).
 * Devolve `{ ok, saida }`; antes de tocar o servidor a saída começa por `recusado: ` (a ferramenta não conta isso como "chegou ao servidor").
 */
export async function rodarDadosDeTesteNaVps(args: {
  pastaDoProjeto: string
  config: FichaDeDadosDeTeste
  operacao: 'criar' | 'limpar'
  ambiente?: string
  comCartao: boolean
  mod: EscritaDosDados
  mascarar?: (saida: string) => string
}): Promise<{ ok: boolean; saida: string; truncado: boolean }> {
  const recusa = (motivo: string): { ok: boolean; saida: string; truncado: boolean } => ({ ok: false, saida: `recusado: ${motivo}`, truncado: false })
  const decisao = decidirDadosDeTeste(args.config, { acao: args.operacao, ambiente: args.ambiente })
  if ('motivo' in decisao) return recusa(decisao.motivo)
  const { ambiente, comandos, semCartao } = decisao
  const daGuarda = recusaDosComandosDeDados(args.mod, args.pastaDoProjeto, ambiente, comandos)
  if (daGuarda) return recusa(daGuarda)
  if (!args.comCartao && !semCartao) return { ok: false, saida: `${RECUSA_DADOS_SEM_CARTAO_DA_VPS} (a ficha da VPS não marca podeCriarDados em "${ambiente}"; a ficha que vale é a da VPS)`, truncado: false }
  const { blocos, falhou } = await rodarComandosDeDados(comandos, (c) => args.mod.comandoEscrita(args.pastaDoProjeto, ambiente, c), args.mascarar ?? mascararSegredosNaSaida)
  return { ok: !falhou, saida: blocos.join('\n\n'), truncado: false }
}

/** Lê de volta, do texto que a VPS devolveu, cada comando que chegou a rodar e se passou (pela marca `[ok|FALHOU — comando i de n]`). */
export function comandosRodadosDoTexto(saida: string): Array<{ comando: string; ok: boolean; n: number; de: number }> {
  const achados: Array<{ comando: string; ok: boolean; n: number; de: number }> = []
  let inicio = 0
  for (const m of saida.matchAll(/\[(ok|FALHOU) — comando (\d+) de (\d+)\]/g)) {
    const bloco = saida.slice(inicio, m.index).replace(/^\s+/, '')
    inicio = (m.index ?? 0) + m[0].length
    const linha = bloco.startsWith('$ ') ? bloco.slice(2).split('\n', 1)[0] : ''
    achados.push({ comando: linha, ok: m[1] === 'ok', n: Number(m[2]), de: Number(m[3]) })
  }
  return achados
}

// ---------------------------------------------------------------------------------------------------------------------
// O kit de leitura do legado (`ler_legado`)
// ---------------------------------------------------------------------------------------------------------------------

/** 14/11 (ponto 2): o kit de prova de cada ambiente da ficha (`kitDeProva`), com os arquivos e o LEIA.md. Produção fica de fora. */
export function kitsDeProvaDoProjeto(pastaDoProjeto: string): Array<{ ambiente: string; origem: string; descricao?: string; arquivos: string[]; leia: string }> {
  let ambientes: ReturnType<typeof lerAmbientes>
  try {
    ambientes = lerAmbientes(pastaDoProjeto)
  } catch {
    return []
  }
  const out: Array<{ ambiente: string; origem: string; descricao?: string; arquivos: string[]; leia: string }> = []
  for (const [nome, amb] of Object.entries(ambientes)) {
    if (!amb.kitDeProva || /prod/i.test(nome)) continue
    const origem = join(pastaIA(pastaDoProjeto), 'environment', amb.kitDeProva.pasta)
    let arquivos: string[] = []
    try {
      arquivos = readdirSync(origem).filter((n) => statSync(join(origem, n)).isFile()).sort().slice(0, 20)
    } catch {
      continue
    }
    let leia = ''
    try {
      if (arquivos.includes('LEIA.md')) leia = readFileSync(join(origem, 'LEIA.md'), 'utf8').trim()
    } catch {
      leia = ''
    }
    out.push({ ambiente: nome, origem, ...(amb.kitDeProva.descricao ? { descricao: amb.kitDeProva.descricao } : {}), arquivos, leia })
  }
  return out
}

/**
 * G4 (15/11, avaliação de 14/11): o comando do kit de leitura da api/v1 montado com a base e a raiz da ficha (`kitDeProva`). O `ler_legado`
 * e a fase de ambiente usam a MESMA função: na atividade 1 o techlead gastou observações para descobrir esses dois valores. A pasta no
 * servidor leva o md5 do script (kit novo vai a pasta nova: o envio nunca sobrescreve). Os valores vêm só da ficha, nunca de arquivo versionado.
 */
export function comandoDoKitDeLeitura(ficha: { kitDeProva?: { base?: string; raiz?: string } }, pastaDeProva: string, scriptDoKit: string | Buffer, rotas: readonly string[]): { destino: string; comando: string } {
  const versao = createHash('md5').update(scriptDoKit).digest('hex').slice(0, 8)
  const destino = `${pastaDeProva}/kit-leitura-${versao}`
  return { destino, comando: `php ${destino}/ler-api.php --base=${ficha.kitDeProva?.base ?? ''} --raiz=${ficha.kitDeProva?.raiz ?? ''} ${rotas.map((r) => `--rota=${r.trim()}`).join(' ')}` }
}

/**
 * Envia o kit de leitura para a pasta da versão SEM depender do idioma do servidor (avaliação de 14/11, atividade de 15/11: a 2ª e a 3ª
 * leitura da PO falharam porque o `mkdir` do envio responde "File exists" em inglês e o código só reconhecia "já existe"). A pasta leva o
 * md5 do script, então pasta existente = o mesmo kit enviado antes. Primeiro um `ls -d` de leitura (mesmo ambiente, mesmo caminho do envio)
 * confere se ela existe; se a leitura não responde, o envio roda e a saída do `mkdir` ainda é aceita em português ou em inglês.
 */
export async function enviarKitDeLeitura(
  mod: {
    enviarParaAmbiente: (p: string, a: string, o: string, d: string, extras?: string[]) => Promise<{ ok: boolean; saida: string }>
    comando?: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string }>
  },
  pastaDoProjeto: string,
  ambiente: string,
  origemLocal: string,
  destino: string,
  origensExtras: string[]
): Promise<{ ok: boolean; saida: string; jaExistia?: boolean }> {
  if (mod.comando) {
    try {
      const semBarra = destino.replace(/'/g, '').replace(/\/+$/, '')
      const existe = await mod.comando(pastaDoProjeto, ambiente, `ls -d '${semBarra}'`)
      // `ls -d` imprime o próprio caminho quando ele existe: a igualdade distingue de um eco qualquer.
      if (existe.ok && existe.saida.trim().replace(/\/+$/, '') === semBarra) return { ok: true, saida: 'o kit desta versão já estava no servidor', jaExistia: true }
    } catch {
      // a leitura não respondeu: o envio decide
    }
  }
  const enviado = await mod.enviarParaAmbiente(pastaDoProjeto, ambiente, origemLocal, destino, origensExtras)
  if (!enviado.ok && /j[áa] existe|file exists/i.test(enviado.saida)) return { ok: true, saida: enviado.saida, jaExistia: true }
  return enviado
}

/** As rotas do `ler_legado` que não são aceitas (a regra da ferramenta e da VPS: a mesma). `null` = todas valem. */
export function motivoDasRotasDoLegado(rotas: string[]): string | null {
  const malFormadas = rotas.filter((r) => !/^[A-Za-z0-9][A-Za-z0-9/_.,:%=-]{0,200}$/.test(r.trim()) || r.includes('..'))
  return malFormadas.length ? `rota inválida: ${malFormadas.map((r) => `"${r}"`).join(', ')} — sem barra inicial, sem "..", sem "?" nem "&" (só letras, números e / _ . , : % = -).` : null
}

/** O ambiente de teste do `ler_legado`: o pedido, ou o único da ficha com kit de prova (base e raiz). */
export function escolherAmbienteDoLegado(
  fichas: ReturnType<typeof lerAmbientes>,
  ambiente?: string
): { nome: string; ficha: ReturnType<typeof lerAmbientes>[string] } | { erro: string } {
  const comKit = Object.entries(fichas).filter(([nome, f]) => !/prod/i.test(nome) && f.kitDeProva?.base && f.kitDeProva?.raiz)
  const escolhido = ambiente ? comKit.find(([nome]) => nome === ambiente) : comKit.length === 1 ? comKit[0] : undefined
  if (!escolhido) {
    return {
      erro: comKit.length
        ? `diga o ambiente: ${comKit.map(([n]) => `"${n}"`).join(', ')}.`
        : 'nenhum ambiente de teste da ficha tem kit de prova com "base" e "raiz" (a URL da api/v1 e a pasta dela no servidor): peça ao Jean para completar a ficha. Enquanto isso, o legado se lê pelo código (observar_projeto) e pelo banco (consultar_ambiente, se for seu).'
    }
  }
  return { nome: escolhido[0], ficha: escolhido[1] }
}

/** O que `executarLeituraDoLegado` precisa da ponte de ambientes (a mesma de `executar_no_ambiente` e `enviar_ao_ambiente`). */
export type AmbienteDoLegado = {
  pastaDeProvaDoAmbiente?: (p: string, a: string) => string | null
  envioDeProvaSemCartao?: (p: string, a: string, d: string) => { semCartao: boolean; motivo?: string }
  enviarParaAmbiente: (p: string, a: string, o: string, d: string, extras?: string[]) => Promise<{ ok: boolean; saida: string }>
  comando?: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string }>
  comandoDeProvaSemCartao?: (p: string, a: string, c: string, b: string[]) => { semCartao: boolean; motivo?: string }
  comandoEscrita: (p: string, a: string, c: string) => Promise<{ ok: boolean; saida: string; truncado?: boolean }>
}

/**
 * `ler_legado` (14/11, ponto 6): o GET assinado na api/v1 pelo kit de prova da ficha, sem cartão — a ferramenta (com o kit copiado para a
 * `provas/` da atividade) e a VPS (com o kit da `.IA/environment` do projeto de lá) rodam ESTA função; só `origemDoKit` e `origensExtras` mudam.
 * `erro` = nada rodou (ou o kit não subiu); senão `r` é o resultado do `php ler-api.php`, ainda sem máscara nem corte.
 * `aoIniciar` dispara depois de toda a guarda e antes de tocar o servidor (a ferramenta marca a hora da medição e emite o início).
 */
export async function executarLeituraDoLegado(args: {
  pastaDoProjeto: string
  rotas: string[]
  ambiente?: string
  mod: AmbienteDoLegado
  /** A pasta (nesta máquina) com o `ler-api.php` do kit do ambiente; vazio/inexistente = o kit não está lá. */
  origemDoKit: (nomeAmbiente: string) => string
  origensExtras: string[]
  aoIniciar?: (nomeAmbiente: string) => void
}): Promise<{ erro: string } | { nomeAmb: string; r: { ok: boolean; saida: string; truncado?: boolean } }> {
  const { pastaDoProjeto, rotas, mod } = args
  const malFormadas = motivoDasRotasDoLegado(rotas)
  if (malFormadas) return { erro: malFormadas }
  let fichas: ReturnType<typeof lerAmbientes>
  try {
    fichas = lerAmbientes(pastaDoProjeto)
  } catch (e) {
    return { erro: `não consegui ler a ficha dos ambientes: ${String((e as Error).message)}` }
  }
  const escolhido = escolherAmbienteDoLegado(fichas, args.ambiente)
  if ('erro' in escolhido) return escolhido
  const { nome: nomeAmb, ficha } = escolhido
  const pastaProva = mod.pastaDeProvaDoAmbiente?.(pastaDoProjeto, nomeAmb) ?? null
  if (!pastaProva) return { erro: `o ambiente "${nomeAmb}" não tem pasta de prova válida na ficha (provaSemCartao): sem ela o kit não roda sem cartão.` }
  const local = args.origemDoKit(nomeAmb)
  if (!local || !existsSync(join(local, 'ler-api.php'))) return { erro: `o kit de prova de "${nomeAmb}" não tem ler-api.php na pasta da ficha.` }
  // A pasta no servidor leva a versão do script: kit novo vai a pasta nova (o envio nunca sobrescreve).
  const { destino, comando: cmd } = comandoDoKitDeLeitura(ficha, pastaProva, readFileSync(join(local, 'ler-api.php')), rotas)
  const atalho = mod.comandoDeProvaSemCartao?.(pastaDoProjeto, nomeAmb, cmd, [])
  if (!atalho?.semCartao) return { erro: `a leitura não cabe no atalho sem cartão de "${nomeAmb}": ${atalho?.motivo ?? 'ponte sem o atalho'}. Nada rodou.` }
  const envio = mod.envioDeProvaSemCartao?.(pastaDoProjeto, nomeAmb, destino)
  if (!envio?.semCartao) return { erro: `o kit não pode ir sem cartão para "${destino}": ${envio?.motivo ?? 'ponte sem o atalho'}. Nada rodou.` }
  args.aoIniciar?.(nomeAmb)
  // O kit vem da provas/ da atividade (ou da `.IA/environment` da ficha), às vezes fora do projeto: sem a pasta como origem extra o envio recusa.
  const enviado = await enviarKitDeLeitura(mod, pastaDoProjeto, nomeAmb, local, destino, args.origensExtras)
  if (!enviado.ok) return { erro: `não consegui enviar o kit para a pasta de prova: ${enviado.saida.slice(0, 400)}` }
  const r = await mod.comandoEscrita(pastaDoProjeto, nomeAmb, cmd)
  return { nomeAmb, r }
}

/** O texto que o `ler_legado` devolve da saída do kit: máscara de segredo e as 12 000 últimas letras. */
export function saidaDoLegado(saida: string | undefined): string {
  return mascararSegredosNaSaida(saida ?? '').slice(-12_000)
}
