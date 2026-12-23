/**
 * G.29 (docs/PLANO-G29.md §4.5) — as ferramentas da QA: `entregar_veredito_qa` e `chamar_api` e, desde o bloco 4/5 das melhorias por agente
 * (docs/G29-MELHORIAS-POR-AGENTE.md §7, itens 16 e 20), `ver_tela` (foto e texto de uma URL, sem roteiro: a QA explora e a PO olha o produto) e
 * `dados_de_teste` (criar e limpar a massa de teste no ambiente de teste da ficha).
 *
 * A QA prova os critérios da SPEC PELA INTERFACE (tela ou API), sem ler código, e diz critério por critério se passou, com a
 * prova. Estas duas ferramentas são o que ela tem de novo: `testar_na_tela` já existia (25/10) e `subir_preview` também.
 *
 * Duas decisões que moram aqui:
 *  - "Passou" sem prova EXISTENTE é recusado. O esquema de `qa.json` (estado.ts) exige o campo `prova`; aqui se confere que o
 *    caminho dito existe DENTRO da pasta da atividade — senão "passou" com uma pasta inventada passaria, e a QA que escreve
 *    "ok por omissão" é exatamente o defeito que o desenho do agente existe para impedir.
 *  - `chamar_api` nunca sai da lista de hosts da ficha e nunca devolve nem grava um segredo: a máscara é a do navegador
 *    (`navegador.ts`), a mesma função, para as duas provas (tela e API) nunca discordarem sobre o que é segredo.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync, type Stats } from 'fs'
import { homedir } from 'os'
import { extname, isAbsolute, join, relative, resolve } from 'path'
import { z } from 'zod'
import { dependenciasDoNaoProvado, repartirRestoDaQa, rodadaDaQaForaDoTeto, type FalhaConhecida } from '../atividades'
import {
  caminhoDaConfigNavegador,
  chavesDeSegredo,
  chaveDoPassoDeTela,
  decidirLoginDaChamada,
  executarNaTela,
  FALHAS_LIBERADAS_POR_LEITURA,
  gravarHistoricoDeProvas,
  lerHistoricoDeProvas,
  liberarRodadaPelaLeitura,
  MAX_TEXTO_DE_DOCUMENTO,
  TETO_DE_LIBERACOES_POR_LEITURA,
  TETO_DO_REPETIR_DE_TELA,
  fichaComPreview,
  hostDe,
  hostPermitido,
  lerConfigNavegador,
  diagnosticoDaApiFora,
  lerPreviewAtivo,
  lerSegredosEnv,
  LOGIN_DO_PREVIEW,
  mascararObjeto,
  mascararTexto,
  mascararUrl,
  MAX_ROTEIROS_DA_FICHA,
  validarConfigNavegador,
  validarPassos,
  type ConfigNavegador,
  type PassoDeTela,
  type PreviewAtivo,
  type RespostaDaTela,
  type ResultadoDeTela,
  type RoteiroDeTela
} from '../navegador'
import { copiaRefeitaDesde, criteriosDoAmbiente, faseEhDeRepositorioCoberto, fotoDaProva, lerRegistroDoAmbiente } from '../ambienteDaAtividade'
import { pastaIA } from '../pastaIA'
import { naInstancia } from '../instanciaDoExecutor'
// B3b: a decisão e a execução dos dados de teste moram em `escritasNaVps.ts`: a CLI da VPS roda as MESMAS funções com a ficha de lá.
import {
  AMBIENTE_NOME_DO_EXECUTOR_OK,
  RECUSA_DADOS_SEM_CARTAO_DA_VPS,
  acaoDeDadosDoCartao,
  chegouAoServidor,
  comandosRodadosDoTexto,
  decidirDadosDeTeste,
  ehAmbienteDeProducao,
  recusaDosComandosDeDados,
  rodarComandosDeDados
} from '../escritasNaVps'
import { lerConfigPreview } from '../preview'
import { horaLocal } from '../publicacaoNoAr'
import {
  acrescentarAchado,
  escreverQa,
  lerMassaDoTechlead,
  lerSpec,
  listarAchados,
  marcarDestinoDoAchado,
  NIVEIS_DE_ACHADO,
  RE_FALTA_DE_MASSA,
  RE_TELA_NAO_FAZ,
  RESULTADOS_DO_CRITERIO,
  validarQa,
  type QaJson
} from './estado'
import { TETOS_DOS_AGENTES } from './descricoes'
import type { ContextoDeAgentes, Resposta } from './ferramentas-techlead'

const recusa = (texto: string): Resposta => ({ ok: false, texto })
const sucesso = (texto: string): Resposta => ({ ok: true, texto })

// ---------------------------------------------------------------------------------------------------------------------
// entregar_veredito_qa
// ---------------------------------------------------------------------------------------------------------------------

/**
 * B3 (avaliação de 30/10, QA): os tetos dos roteiros aprendidos — quantos por veredito, passos por roteiro e o tamanho de um passo.
 */
export const ROTEIROS_POR_VEREDITO = TETOS_DOS_AGENTES.roteirosPorVereditoDaQa
export const PASSOS_POR_ROTEIRO = TETOS_DOS_AGENTES.passosPorRoteiroDaQa
export const CARACTERES_POR_PASSO_DO_ROTEIRO = TETOS_DOS_AGENTES.caracteresPorPassoDoRoteiroDaQa

export const ESQUEMA_ENTREGAR_VEREDITO_QA = {
  veredito: z
    .enum(['aprovado', 'reprovado'])
    .describe(
      'aprovado só se NENHUM critério falhou nem ficou nao-provado (a QA não aprova parcialmente); reprovado exige ao menos um "falhou" ou "nao-provado".'
    ),
  criterios: z
    .array(
      z.object({
        id: z.string().describe('O critério da SPEC (C1, C2…), na ordem dela.'),
        resultado: z
          .enum(RESULTADOS_DO_CRITERIO)
          .describe(
            'passou (com prova) | falhou (com oQueVi e esperava: um defeito que você VIU) | nao-provado (com porque: você não conseguiu provar nesta rodada — o teto de tentativas; reprova SEM abrir fase de código, e a rodada seguinte prova de novo. Falta de massa NÃO é motivo para parar: crie o dado no ambiente da atividade antes) | nao-testavel-aqui (com porque: a interface não prova isto).'
          ),
        prova: z
          .string()
          .optional()
          .describe(
            'A pasta ou o arquivo em provas/ que prova o resultado (ex.: "provas/tela-20261027-101500", "provas/qa/1"), relativo à pasta da atividade. Obrigatório em "passou".'
          ),
        como: z
          .string()
          .optional()
          .describe('O que você fez, em uma frase: os passos ou a chamada.'),
        oQueVi: z
          .string()
          .optional()
          .describe('Só em "falhou": o que apareceu na tela ou na resposta.'),
        esperava: z
          .string()
          .optional()
          .describe('Só em "falhou": o que o critério da SPEC manda aparecer.'),
        falha_aceita: z
          .string()
          .optional()
          .describe(
            'Só em "passou" cuja prova tem passo FALHOU no resumo.md: por que o passo que falhou não era o que o critério pede (ex.: "o passo 12 conferia CEP no card inteiro; o formulário não abriu, o que prova o C1"). Sem isso, "passou" com prova que falhou é recusado.'
          ),
        porque: z
          .string()
          .optional()
          .describe(
            'Em "nao-testavel-aqui": por que a interface não prova isto (login que não entra, CAPTCHA, host fora da ficha, só por código…). Em "nao-provado": o que faltou nesta rodada e, se já achou, a massa que a próxima usa (o cliente, a OS); "não achei a OS" sem tentativa de criar é recusado uma vez.'
          )
      })
    )
    .min(1)
    .describe(
      'Um item por critério de TELA ou API da SPEC (provaPor tela|api), na ordem dela — os de código NÃO são seus: ficam com o review e a conferência da publicação, não entram na conta e não precisam vir (se vierem, são aceitos e não contam). RODADA 2 (F6): só o que FALHOU na rodada 1 — o que passou (ou nao-testavel-aqui) lá HERDA a prova da rodada 1 sem reprova; critério que falhou na rodada 1 e não vem aqui é recusado.'
    ),
  notas: z
    .array(
      z.object({
        nivel: z
          .enum(NIVEIS_DE_ACHADO)
          .describe(
            'bloqueia | corrige | endurece | nit — nota NUNCA reprova: o que reprova é critério.'
          ),
        oQue: z.string().describe('O que apareceu fora dos critérios.'),
        onde: z
          .string()
          .optional()
          .describe('Onde (tela, rota, arquivo:linha quando a tela o mostra).'),
        prova: z.string().optional().describe('A pasta em provas/ que mostra.')
      })
    )
    .optional()
    .describe('O que você achou FORA dos critérios. Vai para a fila de achados, com origem qa.'),
  dados_criados: z
    .array(
      z.object({
        o_que: z.string().describe('O tipo do dado criado ("OS", "cliente", "peça").'),
        id: z.union([z.string(), z.number()]).describe('O identificador que a tela ou a API mostrou ("17").'),
        onde: z.string().describe('Em que ambiente ("homologacao", "teste05").')
      })
    )
    .optional()
    .describe(
      'TODO dado que ESTA rodada criou em ambiente hospedado (a OS 17 da homologação…), um item por dado. A rodada seguinte recebe esta lista e REUSA em vez de criar de novo: cada OS a mais deixa uma pendência real no sistema. Sem criação, omita.'
    ),
  roteiros: z
    .array(
      z.object({
        nome: z.string().describe('O nome do caminho, curto e reutilizável ("Nova OS", "Editar itens", "Abrir OS por id"); até 80 caracteres.'),
        para: z.string().describe('O que o roteiro faz, em uma frase (até 300).'),
        passos: z.array(z.record(z.string(), z.unknown())).describe('Os passos de testar_na_tela, EXATAMENTE como rodaram numa prova desta atividade que passou (até 12 passos; sem o login).'),
        nota: z.string().optional().describe('O que quem for repetir precisa saber (o campo só aparece depois de "Editar"…); até 600.')
      })
    )
    .max(ROTEIROS_POR_VEREDITO)
    .optional()
    .describe(
      `ROTEIROS APRENDIDOS (avaliação de 30/10: a QA entra sem roteiro da tela em toda atividade e 36% das provas falham procurando o caminho): quando você ACHOU o caminho de uma tela que outras atividades vão repetir, grave-o aqui — até ${ROTEIROS_POR_VEREDITO} por veredito, cada um com até ${PASSOS_POR_ROTEIRO} passos. A ferramenta só aceita roteiro cujos passos ANDARAM numa prova de tela desta atividade (provas/tela-*): roteiro inventado é recusado. Vai para a ficha do projeto (navegador.json), que a próxima QA lê no estado; roteiro com o mesmo nome é atualizado, os outros ficam.`
    )
}

type EntradaDoVeredito = {
  veredito: 'aprovado' | 'reprovado'
  criterios: Array<{
    id: string
    resultado: (typeof RESULTADOS_DO_CRITERIO)[number]
    prova?: string
    como?: string
    oQueVi?: string
    esperava?: string
    porque?: string
    falha_aceita?: string
    // 21/12: só a plataforma escreve estes dois (a herança da falha conhecida); a QA não os manda.
    falha_conhecida?: string
    herdada_da_rodada?: number
  }>
  notas?: Array<{
    nivel: (typeof NIVEIS_DE_ACHADO)[number]
    oQue: string
    onde?: string
    prova?: string
  }>
  dados_criados?: Array<{ o_que: string; id: string | number; onde: string }>
  roteiros?: Array<{ nome: string; para: string; passos: unknown[]; nota?: string }>
}

/** O caminho dito em `prova` precisa existir DENTRO da pasta da atividade — nada de `..` nem de caminho absoluto fora dela. */
/**
 * 08/11 (6.4 da REIN): um critério provado por tela E API leva as duas pastas ("provas/qa/9 e provas/qa/10", "a, b") — a QA juntava
 * e a recusa dizia que a prova "não existe", três vezes na mesma atividade. As pastas são separadas por vírgula, ponto e vírgula,
 * " e " ou " + "; cada uma tem de existir.
 */
export function pedacosDaProva(prova: string): string[] {
  return prova.split(/\s*(?:,|;|\s\+\s|\se\s)\s*/).map((x) => x.trim()).filter(Boolean)
}

/**
 * 28/11/2026 (rodada de teste do lab; igual na atividade de 25/11): o ambiente LÊ de uma cópia do banco e a gravação da QA vai ao sistema de origem, então "gravar e ver
 * depois de recarregar" não aparecia e duas rodadas foram reprovadas por isso. Só quando o projeto declara `copiaDoBanco` (sem o campo o texto é o de antes).
 */
export function textoDaCopiaDoBanco(ctx: { pastaDoProjeto?: string }): string {
  try {
    if (typeof ctx.pastaDoProjeto !== 'string' || !lerConfigPreview(ctx.pastaDoProjeto)?.copiaDoBanco) return ''
  } catch {
    return ''
  }
  // 29/11 (rodada 18): a ordem entra no texto. A QA devolvia o dado original ANTES de refazer a cópia, e a cópia saía sem o que ela ia ler (uma cópia de ~6 min perdida).
  return 'ATENÇÃO: o que se grava pelo sistema de origem só aparece nas LEITURAS do ambiente depois de refazer a cópia do banco. Nesta ordem: grave (de novo, se você já devolveu o dado original), chame subir_preview com copia_nova: true, leia de novo e só depois devolva o original; não dê "nao-provado" nem "falhou" por não ver o dado gravado antes disso. '
}

/**
 * O relato do critério fala de uma leitura que não trouxe o que foi gravado? São os sintomas vistos na rodada de teste 18 ("o card não mostra o texto novo depois
 * de recarregar", "o POST devolveu 404"), mais a própria cópia e o sistema de origem citados pela QA. Outro motivo (teto de tentativas, tela que não foi aberta) não entra.
 */
const RE_LEITURA_VELHA =
  /n[ãa]o\s+(?:aparec|mostr|exib|reflet|atualiz|veio|trou[xs])|continu[ao]u?\s+(?:com|mostrando|igual|o mesmo|a mesma)|\b(?:antig[oa]s?|velh[oa]s?|desatualizad[oa]s?)\b|\b404\b|\bc[óo]pias?\b|sistema de origem|recarreg|\brel(?:er|eitura|i\b)/i
export function relatoDeLeituraVelha(c: { porque?: string; oQueVi?: string; como?: string; esperava?: string }): boolean {
  return RE_LEITURA_VELHA.test(`${c.porque ?? ''} ${c.oQueVi ?? ''} ${c.como ?? ''} ${c.esperava ?? ''}`)
}

function provaExiste(pastaDaAtividade: string, prova: string): boolean {
  const pedacos = pedacosDaProva(prova)
  return pedacos.length > 0 && pedacos.every((x) => umaProvaExiste(pastaDaAtividade, x))
}

function umaProvaExiste(pastaDaAtividade: string, prova: string): boolean {
  const alvo = resolve(pastaDaAtividade, prova.trim().replace(/[\\/]+$/, ''))
  const rel = relative(resolve(pastaDaAtividade), alvo)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false
  return existsSync(alvo)
}

/**
 * Item 5: de que ferramenta é a prova? `provas/tela-<hora>` é de `testar_na_tela`; `provas/qa/<n>` é de `chamar_api` quando tem
 * `requisicao.json`, e de `ver_tela` quando tem `texto.txt`/`tela.png`/`origem.json`. `null` quando não dá para dizer (pasta que
 * não é de nenhuma das duas, arquivo solto): aí ninguém é recusado — a plataforma só recusa o que mede.
 */
export function tipoDaProva(pastaDaAtividade: string, prova: string): 'tela' | 'api' | null {
  const rel = prova.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
  if (/^provas\/tela-[\w-]+(\/.*)?$/.test(rel)) return 'tela'
  const pasta = resolve(pastaDaAtividade, rel)
  const dentro = (nome: string): boolean => existsSync(join(pasta, nome))
  if (dentro('requisicao.json') || dentro('resposta.json')) return 'api'
  if (dentro('texto.txt') || dentro('tela.png') || dentro('origem.json')) return 'tela'
  return null
}

/**
 * Os tipos que uma prova cobre. Uma prova de tela com `respostas-api.json` (o passo `resposta` do testar_na_tela leu a chamada que a
 * tela fez à Api, com a sessão dela) vale também para critério de API: na rodada 4 da REIN (08/11) a sessão do C7 só existia no navegador,
 * e C3 e C4 ficaram "não testável aqui".
 */
export function tiposDaProva(pastaDaAtividade: string, prova: string): Array<'tela' | 'api'> {
  const tipo = tipoDaProva(pastaDaAtividade, prova)
  if (tipo !== 'tela') return tipo ? [tipo] : []
  const rel = prova.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
  return existsSync(join(resolve(pastaDaAtividade, rel), 'respostas-api.json')) ? ['tela', 'api'] : ['tela']
}

/**
 * 15/11 (avaliação de 14/11, item 3.2): o C1 saiu "passou" citando uma prova cujo resumo.md dizia "passo 12 · conferir … → FALHOU", e
 * ninguém explicou a falha. As linhas de passo que falharam nas pastas `provas/tela-*` citadas (as de API não têm resumo de passos).
 */
export function passosQueFalharamNaProva(pastaDaAtividade: string, prova: string): Array<{ pasta: string; linha: string }> {
  const achados: Array<{ pasta: string; linha: string }> = []
  for (const pedaco of pedacosDaProva(prova)) {
    const rel = pedaco.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (!/^provas\/tela-[\w-]+$/.test(rel)) continue
    let resumo = ''
    try {
      resumo = readFileSync(join(resolve(pastaDaAtividade, rel), 'resumo.md'), 'utf8')
    } catch {
      continue
    }
    for (const linha of resumo.split(/\r?\n/)) {
      if (/^\s*(?:passo|login) \d+ · .* → FALHOU\b/.test(linha)) achados.push({ pasta: rel, linha: linha.trim().replace(/\s+/g, ' ').slice(0, 260) })
    }
  }
  return achados
}

/**
 * Onde a prova foi feita: o 1º `abrir` do `passos.json` (testar_na_tela), o `origem.json` (ver_tela) ou o `requisicao.json`
 * (chamar_api). `null` quando a pasta não diz — aí ninguém é recusado.
 */
export function urlDaProva(pastaDaAtividade: string, prova: string): string | null {
  const pasta = resolve(pastaDaAtividade, prova.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, ''))
  const ler = (nome: string): Record<string, unknown> | null => {
    try {
      return JSON.parse(readFileSync(join(pasta, nome), 'utf8')) as Record<string, unknown>
    } catch {
      return null
    }
  }
  const passos = ler('passos.json')?.passos
  if (Array.isArray(passos)) {
    const abrir = passos.find((p) => p && typeof p === 'object' && (p as { acao?: unknown }).acao === 'abrir') as { url?: unknown } | undefined
    if (typeof abrir?.url === 'string') return abrir.url
  }
  for (const nome of ['origem.json', 'requisicao.json']) {
    const url = ler(nome)?.url
    if (typeof url === 'string') return url
  }
  return null
}

/**
 * Rodada 1 da rein-vendedores-pela-api-v1 (08/11): o preview rodava dados de demonstração, a QA provou C1–C4 no teste05 — que roda
 * o código PUBLICADO, não a branch — e aprovou; nenhuma prova de tela exercitou a mudança. Com o preview de pé numa atividade que
 * mudou código, "passou" só vale com ao menos uma prova feita nele. Devolve os critérios de tela/API cujas provas (as que dizem a URL)
 * foram todas feitas fora, com os hosts.
 */
export function criteriosProvadosForaDoPreview(
  pastaDaAtividade: string,
  criterios: ReadonlyArray<{ id: string; resultado: string; prova?: string }>,
  preview: Pick<PreviewAtivo, 'url'>,
  provaPorDe: (id: string) => string | undefined
): Array<{ id: string; hosts: string[] }> {
  let prefixo: string
  try {
    prefixo = new URL(preview.url).pathname.replace(/\/?$/, '/')
  } catch {
    return []
  }
  const noPreview = (url: string): boolean => {
    try {
      return new URL(url).pathname.startsWith(prefixo)
    } catch {
      return false
    }
  }
  return criterios
    .filter((c) => c.resultado === 'passou' && c.prova && provaPorDe(c.id) !== 'codigo')
    .map((c) => ({ id: c.id, urls: pedacosDaProva(c.prova!).map((p) => urlDaProva(pastaDaAtividade, p)).filter((u): u is string => !!u) }))
    .filter(({ urls }) => urls.length > 0 && !urls.some(noPreview))
    .map(({ id, urls }) => ({ id, hosts: [...new Set(urls.map((u) => hostDe(u) ?? u))] }))
}

/** B1: a linha-resumo dos critérios de código no estado da QA (e no veredito) — eles não são dela. */
export function linhaDosCriteriosDeCodigo(ids: readonly string[]): string {
  return `- Critérios de código (${ids.join(', ')}): ficam com o review e a conferência da publicação; não entram no seu veredito.`
}

/**
 * 11/11 (E da 7.3 da REIN): no fechamento, a Arquiteta ofereceu "Eu provo C11 e C12 a olho" — o C11 só falhava porque a medida
 * pegava a tabela de fora do formulário, e o C12 era regressão que a suíte já provava. Passar a prova ao Jean é o ÚLTIMO recurso: a
 * pergunta (ou uma opção dela) que faz isso é recusada até dizer "Já tentei: …" com os outros caminhos e por que não alcançaram.
 */
const RE_PROVA_PELO_JEAN = /\ba olho\b|\bvoc[êe] (?:prova|testa|confere)\b|\bteste manual\b|\bprova manual\b|\bprova(?:r)? manualmente\b|\bprovar (?:na|pela) (?:tela|homologa[çc][ãa]o) (?:voc[êe]|o jean)\b/i
// 17/11 (noite, REIN, Ctrl-e acha o C7): "eu provo/testo/confiro" só é o Jean provando no RÓTULO da opção, que é a fala dele ("Eu provo
// C11 a olho"). Na pergunta e no `porque` quem fala é o agente: a opção "Já ampliei a ficha" com o porquê "…eu confiro com a guarda e
// sigo para o plano" foi recusada duas vezes como se passasse a prova a ele.
const RE_PROVA_NA_FALA_DO_JEAN = /\beu (?:provo|testo|confiro)\b/i
export function problemaDeProvaPeloJean(pergunta: string, opcoes?: ReadonlyArray<{ rotulo: string; porque: string }>): string | null {
  const onde = RE_PROVA_PELO_JEAN.test(pergunta)
    ? 'a pergunta'
    : (opcoes ?? []).find((o) => RE_PROVA_PELO_JEAN.test(`${o.rotulo} ${o.porque}`) || RE_PROVA_NA_FALA_DO_JEAN.test(o.rotulo))?.rotulo
  if (!onde) return null
  if (/j[áa] tentei\s*:/i.test(pergunta)) return null
  return (
    `${onde === 'a pergunta' ? 'a pergunta' : `a opção "${onde}"`} passa a prova ao Jean. Isso é o último recurso (7.3 da REIN, 11/11: o "prove a olho" cobriu um critério que a medida errada reprovava e uma regressão que a suíte já provava). Antes, tente: ` +
    '(1) largura de uma parte da tela: `medir` {alvo: <a parte>, semRolagem: true} mede só ela; ' +
    '(2) o que a tela mostra também se lê pela API (`chamar_api`) ou pelo banco (`consultar_ambiente`); ' +
    '(3) regressão, ou comportamento com teste automático nomeado: a suíte que rodou prova — conclua citando o teste (arquivo e caso) no resultado; ' +
    '(4) a QA empacou num roteiro: outra rodada com o roteiro do que faltou (a extra é automática enquanto ela avança). ' +
    'Se nenhum alcança (arquivo baixado, outro sistema, impressão, olho humano sobre o visual), escreva na pergunta "Já tentei: <cada caminho e por que não deu>" e pergunte de novo. Nada foi enviado ao Jean.'
  )
}

/**
 * Item 5: as linhas do `estado_da_atividade` na perna da QA — cada critério com o `provaPor`, o `comoProvar` da(s) fase(s) que o atende(m)
 * e a rota/login que o `comoProvar` traz, para ela não procurar a tela (REIN 27/10: 9 provas de tela para achar a rota de Configurações).
 * `''` sem spec.json. B1 (avaliação de 30/10, QA: 21 de 36 critérios saíram "não testável aqui" porque os de código chegavam à QA um a um):
 * só os de `tela`/`api` são listados; os de `codigo` viram uma linha-resumo.
 */
export function linhasDosCriteriosParaAQa(
  spec: { criterios: ReadonlyArray<{ id: string; texto: string; provaPor: string }> } | null,
  fases: ReadonlyArray<{ numero: number; atende?: readonly string[] | string; comoProvar?: string }>,
  logins: readonly string[] = [],
  /** D1/D2 (rodada 0): o preview de pé da atividade — cada critério de tela repete a entrada de demonstração e o login `preview`. */
  preview: PreviewAtivo | null = null
): string {
  if (!spec?.criterios.length) return ''
  const deCodigo = spec.criterios.filter((c) => c.provaPor === 'codigo').map((c) => c.id)
  const linhas = spec.criterios.filter((c) => c.provaPor !== 'codigo').map((c) => {
    const id = c.id.toUpperCase()
    const dele = fases.filter((f) => (Array.isArray(f.atende) ? f.atende : typeof f.atende === 'string' ? f.atende.split(/[,;]/) : []).some((x) => x.trim().toUpperCase() === id))
    const comoProvar = dele.filter((f) => f.comoProvar?.trim()).map((f) => `fase ${f.numero}: "${f.comoProvar!.trim()}"`)
    const texto = comoProvar.join(' · ')
    const rota = /(^|[\s"'`(:])(\/[\w.~-][\w./~:?=&%-]*)|(https?:\/\/\S+)/i.exec(texto)
    const login = logins.find((l) => new RegExp(`(^|[^\\w-])${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`, 'i').test(texto))
    // D1: com preview de pé, a prova de TELA é nele — o login é `preview` (a entrada de demonstração), nunca o da ficha hospedada.
    const noPreview = preview && c.provaPor === 'tela'
    const pistas = [
      rota ? `rota: ${(rota[2] ?? rota[3] ?? '').replace(/[.,;:)]+$/, '')}` : '',
      noPreview ? `no preview: abra ${preview.entrada} (login: ${LOGIN_DO_PREVIEW}; o login da ficha${login ? ` "${login}"` : ''} é do sistema hospedado e NÃO entra no preview)` : login ? `login: ${login}` : logins.length === 1 ? `login: ${logins[0]}` : ''
    ].filter(Boolean).join(' · ')
    // 16/11 (rodada 6 da REIN): o C4 (apagar) rodou antes do C6 (ler o texto no banco) e o SELECT veio vazio — a rodada 2 inteira por causa da ordem.
    return `- ${c.id} (${c.provaPor})${RE_CRITERIO_DESTRUTIVO.test(c.texto) ? ' (destrutivo: prove por último)' : ''}: ${c.texto} — ${comoProvar.length ? `como provar: ${texto}${pistas ? ` (${pistas})` : ''}` : 'sem comoProvar no plano: diga isso no relato e não invente a rota'}`
  })
  if (deCodigo.length) linhas.push(linhaDosCriteriosDeCodigo(deCodigo))
  if (!linhas.length) return ''
  return `Critérios a provar (provaPor do spec.json; a prova de cada um precisa ser do tipo dito — tela com testar_na_tela/ver_tela, api com chamar_api ou, quando a sessão da Api só existe no navegador, com o passo resposta do testar_na_tela):\n${linhas.join('\n')}`
}

/**
 * Os critérios (C1, C2…) que um texto cita, em maiúsculas e sem repetir. A nota da QA não tem campo de critério: quem a escreve cita
 * o critério no `oQue`/`onde` ("C2: …"), e é por essa citação que a rodada seguinte sabe se o retestou.
 */
export function criteriosCitadosNoTexto(texto: string): string[] {
  return [...new Set([...texto.matchAll(/(?<![\w-])C(\d{1,3})(?![\w-])/gi)].map((m) => `C${m[1]}`))]
}

/**
 * D5 (rodada 0 da REIN): a nota `[bloqueia]` falsa da rodada 1 ("a doca não renderiza") sobreviveu ao veredito aprovado da rodada 2 e
 * travou o techlead e a conclusão. Com o veredito APROVADO, a nota `[bloqueia]`/`[corrige]` da QA de rodada anterior ganha destino
 * `superada:rodada-N` (sai da fila aberta) SÓ quando a nova rodada a superou de fato.
 *
 * 15/11 (avaliação de 14/11, item 3.2): a nota "GET /clientes/busca devolve 500" foi fechada como superada pela rodada 2, que só retestou
 * o C2 — e a nota não era do C2; o 500 sumiu sem ninguém ver. Agora a nota só é superada quando (a) cita ao menos um critério e (b) TODOS
 * os critérios que ela cita foram retestados e passaram NESTA rodada (`criteriosRetestados`: os que vieram na chamada, não os herdados),
 * e (c) a rodada não a repetiu (mesmo `oQue`, sem caixa nem espaço repetido). Nota sem critério citado continua aberta e vai ao
 * fechamento, onde o `concluir_atividade` a cobra. Devolve os ids fechados.
 */
export function fecharNotasSuperadasDaQa(
  pastaDaAtividade: string,
  rodada: number,
  notasDaRodada: ReadonlyArray<{ oQue: string }>,
  desdeIso: string,
  criteriosRetestados: readonly string[] = []
): string[] {
  const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()
  const repetidas = new Set(notasDaRodada.map((n) => norm(n.oQue)))
  const retestados = new Set(criteriosRetestados.map((c) => c.trim().toUpperCase()))
  const fechados: string[] = []
  for (const achado of listarAchados(pastaDaAtividade, { soAbertos: true, origem: 'qa' })) {
    if (achado.nivel !== 'bloqueia' && achado.nivel !== 'corrige') continue
    // Só as de rodadas ANTERIORES: as desta rodada entraram depois de `desdeIso`.
    if (Date.parse(achado.em) >= Date.parse(desdeIso)) continue
    if (repetidas.has(norm(achado.oQue))) continue
    const citados = criteriosCitadosNoTexto(`${achado.oQue} ${achado.onde}`)
    if (!citados.length || !citados.every((c) => retestados.has(c))) continue
    const r = marcarDestinoDoAchado(pastaDaAtividade, achado.id, `superada:rodada-${rodada}`)
    if (r.ok) fechados.push(achado.id)
  }
  return fechados
}

/**
 * F6 (FLUXO-V3, quinta atividade da REIN: a rodada 2 re-provou tudo, 54 min): o `qa.json` da rodada ANTERIOR, validado. Vem do
 * `qa.json` quando ele é dessa rodada e, se a rodada nova já foi gravada uma vez (correção dela), do `qa.rodada-<n>.json` que
 * `escreverQa` guarda. `null` quando não existe ou não dá para ler — aí a rodada é inteira, como sempre.
 */
export function lerQaDaRodada(pastaDaAtividade: string, rodada: number): QaJson | null {
  for (const nome of ['qa.json', `qa.rodada-${rodada}.json`]) {
    try {
      const arquivo = join(pastaDaAtividade, nome)
      if (!existsSync(arquivo)) continue
      const v = validarQa(JSON.parse(readFileSync(arquivo, 'utf8')))
      if (v.ok && v.valor.rodada === rodada) return v.valor
    } catch {
      // arquivo ilegível: segue para o próximo candidato
    }
  }
  return null
}

const PREFIXO_DE_RODADA = /^rodada \d+:\s*/i

/**
 * F6: completa o veredito PARCIAL da rodada >= 2. O que a rodada anterior deu como `passou`/`nao-testavel-aqui` e não veio nesta
 * chamada é COPIADO (mesma `prova`, com o prefixo "rodada N: ", e o mesmo `como`/`porque`); o que FALHOU e não veio é recusa
 * reparadora. A lista devolvida segue a ordem da SPEC (as vindas e as herdadas misturadas). Sem rodada anterior legível, nada muda.
 */
export function herdarDaRodadaAnterior(
  anterior: QaJson | null,
  criterios: EntradaDoVeredito['criterios'],
  idsDaSpec: readonly string[],
  idsDeCodigo: readonly string[] = [],
  falhasConhecidas: Record<string, FalhaConhecida> = {}
): { ok: true; criterios: EntradaDoVeredito['criterios']; herdados: string[] } | { ok: false; texto: string } {
  if (!anterior) return { ok: true, criterios, herdados: [] }
  const chave = (id: string): string => id.trim().toUpperCase()
  const vieram = new Set(criterios.map((c) => chave(c.id)))
  // 21/12 (falha conhecida): o que a rodada anterior deu como "falhou" e a triagem já registrou como pendência NÃO se refaz — herda como "falhou" (o
  // defeito continua aparecendo e o veredito continua reprovado; nunca vira passou nem nao-testavel-aqui). O mesmo vale para o "nao-provado" que
  // só espera uma falha conhecida ("depende de Cx: …", também em cadeia). Só vale se o critério está "falhou" NA RODADA ANTERIOR: pendência de um
  // critério que depois passou ou mudou de resultado não o poupa de ser provado.
  const repartido = repartirRestoDaQa(
    anterior.criterios
      .filter((c) => c.resultado === 'falhou' || c.resultado === 'nao-provado')
      .map((c) => ({ id: c.id, resultado: c.resultado as 'falhou' | 'nao-provado', dependeDe: c.resultado === 'nao-provado' ? dependenciasDoNaoProvado(c.porque) : [] })),
    falhasConhecidas
  )
  const heranca = new Set([...repartido.conhecidas, ...repartido.dependentes])
  // Rodada 0 dos vendedores (08/11): o critério que a triagem do Jean passou para o código (`criterios_por_codigo`) não volta à QA — nem
  // é exigido, nem herda a falha (que abriria fase de correção para o que o review final já responde).
  const deCodigo = new Set(idsDeCodigo.map(chave))
  // `nao-provado` não herda: a rodada seguinte existe justamente para prová-lo.
  const faltaramQueFalharam = anterior.criterios.filter((c) => (c.resultado === 'falhou' || c.resultado === 'nao-provado') && !vieram.has(chave(c.id)) && !deCodigo.has(chave(c.id)) && !heranca.has(chave(c.id)))
  if (faltaramQueFalharam.length) {
    return {
      ok: false,
      texto:
        faltaramQueFalharam
          // 29/11 (rodadas de teste 16 e 17 da REIN): o critério que ficou "nao-provado" saía aqui como "falhou … viu: sem relato; esperava: sem relato" (4 recusas nas
          // duas rodadas). Quem não provou não viu defeito: a frase diz o que aconteceu e o que impediu, em vez de inventar uma falha sem relato.
          .map((c) =>
            c.resultado === 'falhou'
              ? `${c.id} falhou na rodada ${anterior.rodada} e não veio: prove-o (a rodada ${anterior.rodada} viu: ${(c.oQueVi ?? '').slice(0, 160) || 'sem relato'}; esperava: ${(c.esperava ?? '').slice(0, 120) || 'sem relato'})`
              : `${c.id} ficou sem prova na rodada ${anterior.rodada} e não veio: prove-o${(c.porque ?? '').trim() ? ` (o que impediu: ${(c.porque ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)})` : ''}`
          )
          .join('; ') +
        `. Na rodada ${anterior.rodada + 1} você entrega os critérios que falharam ou ficaram sem prova; só os que passaram herdam a prova da rodada ${anterior.rodada}. Nada foi gravado.`
    }
  }
  const herdados: EntradaDoVeredito['criterios'] = []
  for (const c of anterior.criterios) {
    if (vieram.has(chave(c.id))) continue
    if (deCodigo.has(chave(c.id)) && (c.resultado === 'falhou' || c.resultado === 'nao-provado')) {
      herdados.push({ id: c.id, resultado: 'nao-testavel-aqui', porque: 'passou a se provar pelo código por decisão do Jean na triagem; o review final responde por ele' })
      continue
    }
    if (heranca.has(chave(c.id))) {
      // Herdado com a evidência de quando a QA o VIU (`herdada_da_rodada` não avança a cada cópia), a marca da pendência e o que o validador do qa.json exige do "falhou".
      const pendencia = falhasConhecidas[chave(c.id)]?.pendencia
      herdados.push({
        id: c.id,
        resultado: c.resultado,
        ...(c.prova ? { prova: PREFIXO_DE_RODADA.test(c.prova) ? c.prova : `rodada ${anterior.rodada}: ${c.prova}` } : {}),
        ...(c.como ? { como: c.como } : {}),
        ...(c.oQueVi ? { oQueVi: c.oQueVi } : {}),
        ...(c.esperava ? { esperava: c.esperava } : {}),
        ...(c.porque ? { porque: c.porque } : {}),
        ...(c.resultado === 'falhou' && pendencia ? { falha_conhecida: pendencia } : {}),
        herdada_da_rodada: c.herdada_da_rodada ?? anterior.rodada
      })
      continue
    }
    herdados.push({
      id: c.id,
      resultado: c.resultado,
      ...(c.prova ? { prova: PREFIXO_DE_RODADA.test(c.prova) ? c.prova : `rodada ${anterior.rodada}: ${c.prova}` } : {}),
      ...(c.como ? { como: c.como } : {}),
      ...(c.porque ? { porque: c.porque } : {})
    })
  }
  // O critério conhecido que a QA REPETIU (veio na chamada como "falhou") leva a marca da pendência também: o qa.json e o QA.md dizem que o defeito já tem registro.
  const marcados = criterios.map((c) => (c.resultado === 'falhou' && falhasConhecidas[chave(c.id)] && repartido.conhecidas.includes(chave(c.id)) ? { ...c, falha_conhecida: falhasConhecidas[chave(c.id)].pendencia } : c))
  const ordem = new Map(idsDaSpec.map((id, i) => [chave(id), i]))
  const todos = [...marcados, ...herdados].sort((a, b) => (ordem.get(chave(a.id)) ?? 1e6) - (ordem.get(chave(b.id)) ?? 1e6))
  return { ok: true, criterios: todos, herdados: herdados.map((c) => c.id) }
}

// ---------------------------------------------------------------------------------------------------------------------
// B3 (avaliação de 30/10, QA): roteiros aprendidos — o caminho que a QA ACHOU vai para a ficha do projeto, para a próxima QA não procurar
// ---------------------------------------------------------------------------------------------------------------------

/** Dois passos são "o mesmo" quando têm a mesma chave (ação + alvo/url/tecla) e o mesmo texto/opção/ausente — o que o navegador de fato faz. */
function mesmoPasso(a: PassoDeTela, b: PassoDeTela): boolean {
  const norm = (s: string | undefined): string => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  return chaveDoPassoDeTela(a) === chaveDoPassoDeTela(b) && norm(a.texto) === norm(b.texto) && norm(a.opcao) === norm(b.opcao) && !!a.ausente === !!b.ausente && !!a.exato === !!b.exato && !!a.oculto === !!b.oculto
}

/**
 * Um roteiro ANDOU quando alguma prova de tela desta atividade (`provas/tela-*`: `passos.json` do que o navegador recebeu e `resultado.json`)
 * rodou esses passos, nessa ordem e seguidos, e TODOS eles deram `ok`. A prova pode ter falhado depois (o trecho que andou vale) e pode ter
 * passos antes (o `abrir` da url_inicial, um login). Sem isso, "roteiro" seria a QA escrevendo o que acha que anda — e a próxima QA pagaria.
 */
export function roteiroAndouNaAtividade(pastaDaAtividade: string, passos: readonly PassoDeTela[]): { andou: true; prova: string } | { andou: false } {
  const raiz = join(pastaDaAtividade, 'provas')
  let pastas: string[] = []
  try {
    pastas = readdirSync(raiz).filter((n) => /^tela-/.test(n)).sort().reverse()
  } catch {
    return { andou: false }
  }
  for (const nome of pastas) {
    let rodados: PassoDeTela[]
    let resultado: ResultadoDeTela
    try {
      rodados = (JSON.parse(readFileSync(join(raiz, nome, 'passos.json'), 'utf8')) as { passos?: PassoDeTela[] }).passos ?? []
      resultado = JSON.parse(readFileSync(join(raiz, nome, 'resultado.json'), 'utf8')) as ResultadoDeTela
    } catch {
      continue
    }
    if (!Array.isArray(rodados) || !Array.isArray(resultado?.passos)) continue
    const estadoDo = new Map(resultado.passos.filter((p) => p.fase === 'prova').map((p) => [p.n, p.estado]))
    for (let i = 0; i + passos.length <= rodados.length; i++) {
      let casa = true
      for (let k = 0; k < passos.length; k++) {
        if (!mesmoPasso(rodados[i + k], passos[k]) || estadoDo.get(i + k + 1) !== 'ok') {
          casa = false
          break
        }
      }
      if (casa) return { andou: true, prova: `provas/${nome}` }
    }
  }
  return { andou: false }
}

/**
 * Valida os roteiros do veredito ANTES de gravar qualquer coisa: forma (nome, para, passos pela régua de `testar_na_tela`, nota), tetos, nome
 * sem repetição e a prova de que andaram. A recusa diz qual roteiro e o que fazer em vez.
 */
export function validarRoteirosDaQa(pastaDaAtividade: string, roteiros: NonNullable<EntradaDoVeredito['roteiros']>): { ok: true; roteiros: Array<RoteiroDeTela & { prova: string }> } | { ok: false; texto: string } {
  if (roteiros.length > ROTEIROS_POR_VEREDITO) return { ok: false, texto: `${roteiros.length} roteiros; o máximo por veredito é ${ROTEIROS_POR_VEREDITO} — grave os caminhos que outras atividades vão repetir, não cada prova. Nada foi gravado.` }
  const saida: Array<RoteiroDeTela & { prova: string }> = []
  for (const [i, r] of roteiros.entries()) {
    const nome = String(r.nome ?? '').trim()
    if (!nome || nome.length > 80) return { ok: false, texto: `roteiro ${i + 1}: "nome" é obrigatório, até 80 caracteres ("Nova OS", "Editar itens"). Nada foi gravado.` }
    if (saida.some((x) => x.nome.toLowerCase() === nome.toLowerCase())) return { ok: false, texto: `roteiro "${nome}": o nome está repetido no mesmo veredito. Nada foi gravado.` }
    const para = String(r.para ?? '').trim()
    if (!para || para.length > 300) return { ok: false, texto: `roteiro "${nome}": "para" é obrigatório — o que o roteiro faz, em uma frase de até 300 caracteres. Nada foi gravado.` }
    const v = validarPassos(r.passos, { max: PASSOS_POR_ROTEIRO, unidade: 'roteiro' })
    if (!v.ok) return { ok: false, texto: `roteiro "${nome}": ${v.motivo} (os passos são os de testar_na_tela, até ${PASSOS_POR_ROTEIRO}). Nada foi gravado.` }
    const longo = v.passos.findIndex((p) => JSON.stringify(p).length > CARACTERES_POR_PASSO_DO_ROTEIRO)
    if (longo >= 0) return { ok: false, texto: `roteiro "${nome}": o passo ${longo + 1} tem mais de ${CARACTERES_POR_PASSO_DO_ROTEIRO} caracteres — um roteiro leva passos curtos (o texto digitado numa prova não é roteiro). Nada foi gravado.` }
    const andou = roteiroAndouNaAtividade(pastaDaAtividade, v.passos)
    if (!andou.andou) {
      return {
        ok: false,
        texto: `roteiro "${nome}": nenhuma prova de tela desta atividade (provas/tela-*) rodou esses ${v.passos.length} passos, nessa ordem, com todos ok — roteiro é o caminho que ANDOU, não o que você acha que anda. Copie os passos exatamente como foram numa prova que passou (sem o login), ou tire o roteiro. Nada foi gravado.`
      }
    }
    const nota = typeof r.nota === 'string' && r.nota.trim() ? r.nota.trim().slice(0, 600) : undefined
    saida.push({ nome, para, passos: v.passos, ...(nota ? { nota } : {}), prova: andou.prova })
  }
  return { ok: true, roteiros: saida }
}

/**
 * Mescla os roteiros na ficha do projeto (`<.IA>/environment/navegador.json`, a que a ponte lê e a web edita): roteiro com o mesmo nome é
 * trocado, os outros ficam, e NADA mais do arquivo muda. A ficha mesclada passa por `validarConfigNavegador` antes de ser escrita — ficha
 * que não valida não é tocada. Sem ficha, ou ficha ilegível, não cria nem conserta: diz o que aconteceu (a ficha é do Jean).
 */
export function mesclarRoteirosNaFicha(pastaDoProjeto: string, roteiros: readonly RoteiroDeTela[], origem: string): { ok: boolean; texto: string; novos: string[]; atualizados: string[]; foraDoTeto: string[] } {
  const caminho = caminhoDaConfigNavegador(pastaDoProjeto)
  if (!existsSync(caminho)) return { ok: false, texto: 'o projeto não tem navegador.json: os roteiros ficaram só em provas/qa/roteiros.json da atividade (o Jean cria a ficha na Configuração da web)', novos: [], atualizados: [], foraDoTeto: [] }
  let bruto: Record<string, unknown>
  try {
    const lido: unknown = JSON.parse(readFileSync(caminho, 'utf8'))
    if (typeof lido !== 'object' || lido === null || Array.isArray(lido)) throw new Error('não é um objeto')
    bruto = lido as Record<string, unknown>
  } catch (e) {
    return { ok: false, texto: `o navegador.json não abre (${String((e as Error).message ?? e).slice(0, 120)}): os roteiros ficaram só em provas/qa/roteiros.json da atividade`, novos: [], atualizados: [], foraDoTeto: [] }
  }
  const existentes: Array<Record<string, unknown>> = Array.isArray(bruto.roteiros) ? (bruto.roteiros as unknown[]).filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null && !Array.isArray(r)) : []
  const novos: string[] = []
  const atualizados: string[] = []
  const foraDoTeto: string[] = []
  const lista = [...existentes]
  for (const r of roteiros) {
    const i = lista.findIndex((x) => typeof x.nome === 'string' && x.nome.trim().toLowerCase() === r.nome.toLowerCase())
    const entrada = { nome: r.nome, para: r.para, passos: r.passos, nota: (r.nota ? `${r.nota} ` : '') + `(QA: ${origem})` }
    if (entrada.nota.length > 600) entrada.nota = entrada.nota.slice(0, 600)
    if (i >= 0) {
      // Mesmo nome (sem caixa): atualiza o caminho e mantém o nome como a ficha o escreve — o Jean e a web o conhecem por ele.
      lista[i] = { ...lista[i], ...entrada, nome: lista[i].nome }
      atualizados.push(r.nome)
    } else if (lista.length >= MAX_ROTEIROS_DA_FICHA) {
      foraDoTeto.push(r.nome)
    } else {
      lista.push(entrada)
      novos.push(r.nome)
    }
  }
  if (!novos.length && !atualizados.length) {
    return { ok: false, texto: `a ficha já tem ${MAX_ROTEIROS_DA_FICHA} roteiros (o teto): nenhum foi acrescentado — o Jean apaga os que não servem na Configuração da web`, novos, atualizados, foraDoTeto }
  }
  const mesclada = { ...bruto, roteiros: lista }
  try {
    validarConfigNavegador(mesclada, caminho)
  } catch (e) {
    return { ok: false, texto: `a ficha mesclada não valida (${String((e as Error).message ?? e).slice(0, 160)}): o navegador.json NÃO foi tocado; os roteiros ficaram em provas/qa/roteiros.json`, novos: [], atualizados: [], foraDoTeto }
  }
  try {
    const temporario = `${caminho}.qa-${process.pid}-${Date.now()}`
    writeFileSync(temporario, JSON.stringify(mesclada, null, 2) + '\n', 'utf8')
    renameSync(temporario, caminho)
  } catch (e) {
    return { ok: false, texto: `não consegui escrever o navegador.json (${String((e as Error).message ?? e).slice(0, 120)}); os roteiros ficaram em provas/qa/roteiros.json`, novos: [], atualizados: [], foraDoTeto }
  }
  const partes = [novos.length ? `novo${novos.length > 1 ? 's' : ''}: ${novos.map((n) => `"${n}"`).join(', ')}` : '', atualizados.length ? `atualizado${atualizados.length > 1 ? 's' : ''}: ${atualizados.map((n) => `"${n}"`).join(', ')}` : '', foraDoTeto.length ? `fora do teto de ${MAX_ROTEIROS_DA_FICHA} da ficha (não entraram): ${foraDoTeto.map((n) => `"${n}"`).join(', ')}` : ''].filter(Boolean)
  return { ok: true, texto: `roteiros na ficha do projeto (navegador.json) — ${partes.join('; ')}`, novos, atualizados, foraDoTeto }
}

/**
 * 09/11 (preview ctrle): a linha do `preview.log` que diz por que o preview NÃO subiu, quando ele não está de pé agora — ou null.
 * As 4 rodadas da QA daquela atividade acabaram assim ("não alcancei o banco", "mariadb-dump falhou", build com exit 127) e
 * contaram no teto: a QA nunca viu uma tela. Com a linha, o veredito todo "nao-provado" não conta (`registrarVereditoQa`).
 */
export function motivoDoPreviewQueNaoSubiu(pastaDaAtividade: string): string | null {
  if (lerPreviewAtivo(pastaDaAtividade)) return null
  let log = ''
  try {
    log = readFileSync(join(pastaDaAtividade, 'preview.log'), 'utf8')
  } catch {
    return null
  }
  const linhas = log.split('\n').slice(-60).reverse()
  const linha = linhas.find((l) => /^\[preview\].*(?:n[ãa]o subiu|n[ãa]o alcancei|falhou)/i.test(l.trim()))
  return linha ? linha.trim().slice(0, 300) : null
}

/**
 * 12/11: o "nao-provado" justificado só pelo outro critério que falhou ("como C1 falhou", "C1 reprovado, não segui"), sem dizer o
 * que este critério USA do outro. `true` = recusar. "depende de Cn: …" passa.
 */
export function problemaDeNaoProvadoPorOutro(porque: string, falharam: readonly string[]): boolean {
  if (!falharam.length) return false
  // 21/12: `d[eoa]s?` (antes `d[oa]s?`, que não casava o "depende de C1" que a própria recusa ensina a escrever).
  if (/\bdepende\s+(d[eoa]s?\s+)?C\d+\s*[:—-]\s*\S/i.test(porque)) return false
  const ids = falharam.map((id) => id.trim().toUpperCase()).filter(Boolean)
  const citaOutro = ids.some((id) => new RegExp(`\\b${id}\\b`, 'i').test(porque))
  return citaOutro && /\b(falhou|falha|reprovad|não passou|nao passou|quebrou|bloquead)/i.test(porque)
}

/**
 * 14/11 (ponto 1 da avaliação da semana): quantas provas a QA fez nesta rodada — chamadas de tela (o histórico da rodada) e o que caiu em
 * `provas/` desde que a rodada abriu (pastas de tela, `provas/qa/<n>` da API, os dados de teste). Na semana de 09/11 uma rodada saiu sem
 * ferramenta nenhuma e contou no teto. `null` sem a hora de abertura (rodada de antes desta regra): aí ninguém é dispensado.
 */
export function provasDaRodada(pastaDaAtividade: string, abertaEm: string | undefined, rodada: number): number | null {
  const desde = abertaEm ? Date.parse(abertaEm) : NaN
  if (Number.isNaN(desde)) return null
  let n = lerHistoricoDeProvas(pastaDaAtividade, rodada).chamadas
  const contar = (pasta: string, ignorar: (nome: string) => boolean): void => {
    try {
      for (const nome of readdirSync(pasta)) {
        if (ignorar(nome)) continue
        try {
          if (statSync(join(pasta, nome)).mtimeMs >= desde) n++
        } catch {
          // entrada que sumiu no meio: não conta
        }
      }
    } catch {
      // sem a pasta: nada a contar
    }
  }
  contar(join(pastaDaAtividade, 'provas'), (nome) => nome === 'qa' || nome === 'limites-de-tela.json')
  contar(join(pastaDaAtividade, 'provas', 'qa'), (nome) => nome === 'roteiros.json')
  return n
}

export function entregarVereditoQa(ctx: ContextoDeAgentes, args: EntradaDoVeredito): Resposta {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa')
  if (a.estado !== 'qa') {
    return recusa(
      `estado atual é "${a.estado}" — o veredito da QA só vale com a atividade em "qa" (entregar_para_qa abre a rodada).`
    )
  }
  const rodada = (a.qa?.rodada ?? 0) + 1

  // Rodada além do teto: nada é gravado — o fim da linha da QA é o Jean, e quem fala com ele é a Arquiteta do fechamento.
  if (rodadaDaQaForaDoTeto(a)) {
    const r = ctx.atividades.registrarVereditoQa({
      veredito: args.veredito,
      criterios: args.criterios
    })
    return recusa(
      r.precisaDoJean
        ? `${r.mensagem} O veredito desta rodada NÃO foi gravado: a Arquiteta vai perguntar ao Jean (perguntar_ao_jean) o que fazer com o que ainda falha. Não rode a QA de novo.`
        : r.mensagem
    )
  }

  const spec = lerSpec(a.pasta)
  if (!spec.ok) return recusa(spec.erro)
  if (!spec.valor) {
    return recusa(
      'não existe spec.json nesta atividade — sem ele a QA não tem contra o que conferir (ele nasce em aprovar_spec). Diga isso no relato e não aprove: peça à Arquiteta que feche o ciclo.'
    )
  }

  // 11/11 (7.4 da REIN): o C5 (API) saiu "nao-provado: chamar_api sem sessão devolve 401" em duas rodadas, sem nenhuma tentativa de
  // entrar — e a terceira entrou e provou. Critério de API dado como impossível por falta de sessão, sem token guardado nesta
  // atividade, é recusado com o caminho.
  const semSessao = args.criterios.filter((c) => {
    if (c.resultado !== 'nao-provado' && c.resultado !== 'nao-testavel-aqui') return false
    const provaPor = spec.ok ? spec.valor?.criterios.find((x) => x.id.toUpperCase() === c.id.trim().toUpperCase())?.provaPor : undefined
    return provaPor === 'api' && RE_SEM_SESSAO.test(c.porque ?? '')
  })
  if (semSessao.length && tokensGuardados(a.pasta).length === 0) {
    // 15/11 (rodada de teste, C5 do preview): a QA tentou o login (POST em /sessao com credencial, 404) e a guarda seguia dizendo "nenhuma
    // sessão foi aberta" — seis recusas em laço. Tentativa que falhou, citada no porquê, vale como `nao-testavel-aqui`.
    const tentativas = tentativasDeSessaoQueFalharam(a.pasta)
    const aceitaPelaTentativa = (c: (typeof semSessao)[number]): boolean =>
      c.resultado === 'nao-testavel-aqui' && tentativas.some((t) => new RegExp(`${t.replace(/\//g, '\\/')}(?!\\d)`).test(c.porque ?? ''))
    // 20/11: o preview não abriu a sessão e a plataforma sabe por quê. A saída é a mesma na 1ª recusa e na última: "nao-testavel-aqui" citando o motivo
    // (a tentativa por credencial não existe no preview, então "esperar a 3ª recusa" só gastava rodadas).
    const motivoDoPreview = motivoDaSessaoDoPreview(a.pasta)
    const citaOMotivo = (c: (typeof semSessao)[number]): boolean => !!motivoDoPreview && c.resultado === 'nao-testavel-aqui' && (c.porque ?? '').toLowerCase().includes(motivoDoPreview.slice(0, 40).toLowerCase())
    const pendentes = semSessao.filter((c) => (motivoDoPreview ? !citaOMotivo(c) : !aceitaPelaTentativa(c)))
    if (pendentes.length && motivoDoPreview) {
      return recusa(
        `${pendentes.map((c) => c.id).join(', ')} ficou sem prova por falta de sessão NO PREVIEW. A sessão do preview é aberta pela plataforma (a credencial da ficha é recusada ali) e ela não abriu: ${motivoDoPreview}. ` +
          `Isso é do ambiente: mande o critério como "nao-testavel-aqui" e cite esse motivo no "porque" (ex.: "sem sessão no preview: ${motivoDoPreview.slice(0, 120)}"). Nada foi gravado.`
      )
    }
    if (pendentes.length) {
      const ids = pendentes.map((c) => c.id).join(', ')
      const vezes = contarRecusaIgual(`${a.pasta}|${rodada}|${ids}|${tentativas.join(',')}`)
      if (vezes >= 3) {
        return recusa(
          `${ids}: esta é a ${vezes}ª recusa igual — pare de repetir o mesmo veredito. As saídas são: ` +
            (tentativas.length
              ? `(1) a tentativa de entrar já existe (${tentativas.join(', ')}): mande o critério como "nao-testavel-aqui" e cite essa pasta no "porque" (ex.: "POST …/sessao com a credencial da ficha devolveu 404, ${tentativas[0]}"); `
              : '(1) tente entrar de verdade: `chamar_api` POST na rota de sessão/login da Api com `credencial` (host da ficha, nunca o preview) e `guardar_como`, e cite a pasta provas/qa/<n> no porquê; ') +
            '(2) se a sessão abriu, repita a chamada de API com `usar` e mande "passou" com a prova; (3) se o ambiente não deixa nem tentar (preview sem login direto, credencial recusada antes de sair), diga isso no porquê e peça à Arquiteta que decida com o Jean. Nada foi gravado.'
        )
      }
      return recusa(
        tentativas.length
          ? `${ids} ficou sem prova por falta de sessão, mas a tentativa de entrar existe (${tentativas.join(', ')}): o resultado é "nao-testavel-aqui" e o "porque" cita a pasta da tentativa (ex.: ${tentativas[0]}). Nada foi gravado.`
          : `${ids} ficou sem prova por falta de sessão, e nenhuma sessão foi aberta nesta atividade. ${DICA_DE_LOGIN_NA_API} Nada foi gravado.`
      )
    }
  }
  // 12/11 (7.6b da REIN): C2 e C3 saíram "nao-provado: como C1 falhou…" em duas rodadas; o C3 (pessoa F) não dependia do C1 (pessoa J)
  // e, provado na rodada 1, teria achado a razão social nula duas rodadas antes. Só o critério que USA o resultado do outro espera.
  const porOutroQueFalhou = args.criterios.filter(
    (c) =>
      c.resultado === 'nao-provado' &&
      problemaDeNaoProvadoPorOutro(c.porque ?? '', [...args.criterios.filter((x) => x.resultado === 'falhou').map((x) => x.id), ...Object.keys(a.qa?.falhasConhecidas ?? {})])
  )
  if (porOutroQueFalhou.length) {
    return recusa(
      `${porOutroQueFalhou.map((c) => c.id).join(', ')} ficou "nao-provado" porque outro critério falhou. Critério que não usa o resultado do outro se prova nesta mesma rodada (o C3 de pessoa F não espera o C1 de pessoa J): prove-o. Se ele depende de fato (usa o cliente, a OS ou a tela que o outro cria), diga em "porque": "depende de Cn: <o que ele usa do Cn>". Nada foi gravado.`
    )
  }
  // Prova que não existe não é prova. Conferida ANTES de gravar qualquer arquivo, com a lista do que faltou.
  const semProva = args.criterios.filter(
    (c) => c.resultado === 'passou' && c.prova && !provaExiste(a.pasta, c.prova)
  )
  if (semProva.length) {
    return recusa(
      `a prova de ${semProva.map((c) => `${c.id} ("${c.prova}")`).join(', ')} não existe na pasta da atividade — "passou" é com prova anexada: use a pasta que testar_na_tela (provas/tela-…) ou chamar_api (provas/qa/<n>) devolveu, relativa a ${a.pasta}. ` +
        'Se você não conseguiu provar, o resultado é nao-testavel-aqui, com o porquê.'
    )
  }
  // PENDENCIAS-V2 item 5 (REIN 27/10: a QA provou C3 chamando de C1, e o "não testável" descrevia o C2): a prova anexada precisa ser
  // do TIPO que o `provaPor` do critério pede — critério de tela com pasta de tela (testar_na_tela/ver_tela), de API com pasta de
  // chamar_api. Conferido ANTES de gravar, com a recusa que diz qual id trocou. Critério `codigo` com "passou" não é recusado (a
  // interface pode provar o que a SPEC achou que só o código provava): vai como aviso na resposta.
  const trocados = args.criterios
    .filter((c) => c.resultado === 'passou' && c.prova)
    .map((c) => {
      const provaPor = spec.valor!.criterios.find((x) => x.id.toUpperCase() === c.id.trim().toUpperCase())?.provaPor
      // 08/11: com várias pastas, basta uma do tipo que o critério pede (a de API ao lado da de tela é conferência cruzada, não troca).
      const tipos = pedacosDaProva(c.prova!).flatMap((x) => tiposDaProva(a.pasta, x))
      const tipo = tipos.includes(provaPor as 'tela' | 'api') ? (provaPor as 'tela' | 'api') : (tipos[0] ?? null)
      return { c, provaPor, tipo }
    })
    .filter(({ provaPor, tipo }) => tipo !== null && ((provaPor === 'tela' && tipo === 'api') || (provaPor === 'api' && tipo === 'tela')))
  if (trocados.length) {
    return recusa(
      trocados.map(({ c, provaPor, tipo }) => `${c.id} é ${provaPor}, mas a prova ("${c.prova}") é de ${tipo === 'api' ? 'API (chamar_api)' : 'tela (testar_na_tela/ver_tela)'}`).join('; ') +
        ': confira os ids — cada critério leva a prova do tipo que o spec.json diz (provaPor), na ordem da SPEC. Nada foi gravado.'
    )
  }
  // 15/11 (avaliação de 14/11, item 3.2): "passou" com prova que tem passo FALHOU no resumo.md só vale com `falha_aceita` (o porquê).
  const semExplicacao = args.criterios
    .filter((c) => c.resultado === 'passou' && c.prova && (c.falha_aceita ?? '').trim().length < 20)
    .map((c) => ({ c, falhas: passosQueFalharamNaProva(a.pasta, c.prova!) }))
    .filter((x) => x.falhas.length > 0)
  if (semExplicacao.length) {
    return recusa(
      semExplicacao
        .map(({ c, falhas }) => `${c.id} "passou" com a prova ${falhas[0].pasta}, mas o resumo.md dela tem passo que FALHOU: "${falhas[0].linha}"${falhas.length > 1 ? ` (e mais ${falhas.length - 1})` : ''}`)
        .join('; ') +
        '. Duas saídas: (1) cite outra prova em que o critério passou limpo (rode de novo o que ele pede); ou (2) mantenha esta prova e diga em `falha_aceita` por que o passo que falhou não era o que o critério pede (ex.: "o passo 12 conferia CEP no card inteiro; o formulário não abriu, o que prova o C1"). Nada foi gravado.'
    )
  }
  const provaPorDe = (id: string): string | undefined => spec.valor!.criterios.find((x) => x.id.toUpperCase() === id.trim().toUpperCase())?.provaPor
  // 28/11 (atividade de 25/11, rodada 3 da QA): o dono tinha passado C4 e C9 para prova por código na triagem, e a QA ainda os entregou
  // "nao-provado", com veredito reprovado. Vieram duas recusas que não diziam isso (a de falta de massa e "reprovado sem nenhum critério falhou",
  // esta com o qa.json já gravado e a rodada aberta) e um cartão ao dono. Critério de código não é da QA provar: a saída é dita AQUI, antes das
  // outras guardas e antes de gravar. "falhou" num deles continua valendo (defeito visto pela interface é correção a abrir).
  const deCodigoSemProva = args.criterios.filter((c) => c.resultado === 'nao-provado' && provaPorDe(c.id) === 'codigo')
  if (deCodigoSemProva.length) {
    const ids = deCodigoSemProva.map((c) => c.id).join(', ')
    const um = deCodigoSemProva.length === 1
    return recusa(
      `${ids} ${um ? 'se prova' : 'se provam'} pelo CÓDIGO (spec.json, provaPor "codigo"; a triagem pode ter trocado a prova depois da rodada anterior), não pela interface: não ${um ? 'é' : 'são'} seu${um ? '' : 's'} de provar, e "nao-provado" ${um ? 'nele' : 'neles'} não fecha a rodada. ` +
        `Entregue de novo com ${um ? 'ele' : 'eles'} como "nao-testavel-aqui" (porque: "prova por código"); quem responde por ${um ? 'ele' : 'eles'} é o review. ` +
        'O veredito sai só dos critérios de tela e de API: "aprovado" se nenhum deles falhou nem ficou sem prova, "reprovado" se algum falhou ou ficou "nao-provado". Nada foi gravado.'
    )
  }
  // Rodada 1 da rein-vendedores (08/11): prova no sistema hospedado não prova a branch. Só quando uma fase de código RODOU (sessionId):
  // numa atividade de verificação, sem código, o hospedado roda o mesmo código e vale.
  const previewDePe = lerPreviewAtivo(a.pasta)
  // 15/11 (ambiente por atividade, etapa 3a): nos repositórios cobertos o ambiente está SEMPRE de pé, então a prova fora dele é sempre recusada
  // — e só nos critérios deles: o do legado (teste05) prova no teste05, como antes, mesmo numa atividade que tem o ambiente.
  const cobertura = ctx.coberturaDoAmbiente?.() ?? null
  const mudouCodigo = a.fases.some(
    (f) => f.estado === 'ok' && !!f.sessionId && !f.documentacao && !f.so_comentario && f.tipo !== 'ambiente' && !f.medicao && (!cobertura || faseEhDeRepositorioCoberto(f, cobertura))
  )
  const criteriosNoAmbiente = cobertura ? criteriosDoAmbiente(a.fases, spec.valor.criterios.map((c) => c.id), cobertura) : null
  const doAmbiente = criteriosNoAmbiente ? args.criterios.filter((c) => [...criteriosNoAmbiente].some((id) => id.toUpperCase() === c.id.trim().toUpperCase())) : args.criterios
  const foraDoPreview = previewDePe && mudouCodigo ? criteriosProvadosForaDoPreview(a.pasta, doAmbiente, previewDePe, provaPorDe) : []
  if (foraDoPreview.length) {
    return recusa(
      `${foraDoPreview.map((x) => `${x.id} (prova em ${x.hosts.join(', ')})`).join('; ')}: a prova foi feita fora do preview desta atividade (${previewDePe!.url}). ` +
        'Só o preview roda o código da branch; o sistema hospedado roda o código publicado, e lá "passou" não prova a mudança. ' +
        'Prove no preview. Se o preview não consegue mostrar o critério (dados de demonstração, por exemplo), o resultado é nao-provado, com o porquê: quem decide o que fazer é a Arquiteta, com o Jean. Nada foi gravado.'
    )
  }
  // 15/11 (rodada 2 de teste da REIN): a QA marcou 10 critérios "nao-provado: não achei a OS… Massa: criar OS em /os/nova" e não criou a OS —
  // o ambiente da atividade tem cópia própria do banco, criar dado ali é seguro. Recusado UMA vez com a instrução; na segunda, aceita.
  const semMassa = criteriosNoAmbiente ? naoProvadosPorMassaSemTentativa(a, args, criteriosNoAmbiente) : []
  if (semMassa.length) {
    const vezes = contarRecusaIgual(`massa|${a.pasta}|${rodada}|${semMassa.map((c) => c.id).join(',')}`)
    if (vezes < 2) {
      // Esta recusa já leva o aviso da cópia: a guarda da cópia, logo abaixo, não repete o mesmo aviso na tentativa seguinte.
      if (textoDaCopiaDoBanco(ctx)) contarRecusaIgual(`copia|${a.pasta}|${rodada}`)
      return recusa(
        `${semMassa.map((c) => c.id).join(', ')} ficou "nao-provado" por falta de massa, e você não criou nada nesta rodada. O ambiente da atividade tem cópia própria do banco: criar o dado que falta (a OS, o cliente) pela tela ou por chamar_api (POST) é seguro, e a escrita no sistema de origem do ambiente é de teste. ` +
          textoDaCopiaDoBanco(ctx) +
          'Crie a massa, prove com ela e declare em "dados_criados" (o_que, id, onde). Se criar não é possível (a API recusa, a tela não deixa), repita o veredito com o que o ambiente respondeu no "porque" — na segunda vez ele é aceito. Nada foi gravado.'
      )
    }
  }
  // 28/11 (rodada de teste 16; igual na atividade de 25/11): o C1 saiu "falhou" porque o card não mostrava, depois de recarregar, a observação que a QA tinha acabado de
  // gravar. O ambiente lê de uma cópia do banco e a gravação vai ao sistema de origem: não era defeito, e as duas rodadas contaram como rodada com defeito de código.
  // Em projeto que declara a cópia, o "falhou" de critério de tela ou de API é recusado UMA vez por rodada com o caminho (cópia nova e ler de novo); repetido, é aceito.
  // 29/11 (rodada de teste 18): (a) o "nao-provado" pelo mesmo motivo passava direto, e a rodada 1 inteira se perdeu assim; (b) a recusa diz o FATO da rodada — a cópia
  // ainda não foi refeita, ou foi refeita a tal hora — porque o texto genérico foi repetido 6 s depois, sem cópia nenhuma, na rodada 2.
  const avisoDaCopia = textoDaCopiaDoBanco(ctx)
  // 29/11 (tarde, atividade de teste complexa): o "nao-provado" entra só quando o relato fala de leitura que não mostra o gravado. Sem isso a guarda mandou conferir a
  // cópia num critério de impressão, que não tinha relação nenhuma com ela.
  const semVerNaInterface = avisoDaCopia
    ? args.criterios.filter((c) => provaPorDe(c.id) !== 'codigo' && (c.resultado === 'falhou' || (c.resultado === 'nao-provado' && relatoDeLeituraVelha(c))))
    : []
  if (semVerNaInterface.length && contarRecusaIgual(`copia|${a.pasta}|${rodada}`) < 2) {
    const registroDoAmbiente = lerRegistroDoAmbiente(a.pasta)
    const ids = semVerNaInterface.map((c) => c.id).join(', ')
    return recusa(
      copiaRefeitaDesde(registroDoAmbiente, a.qa?.rodadaAbertaEm)
        ? `${ids}: antes de reprovar, confira a cópia do banco. Você a refez às ${horaLocal(registroDoAmbiente!.copiaRefeitaEm!)} nesta rodada, e ela só mostra o que estava gravado no sistema de origem ATÉ essa hora. ` +
            'Se gravou depois dela, ou devolveu o dado original antes dela, a leitura não mostra: grave de novo, chame subir_preview com copia_nova: true e leia. Se a leitura veio depois da gravação e da cópia, repita o veredito como está: na segunda vez ele é aceito. Nada foi gravado.'
        : `${ids}: antes de reprovar, confira a cópia do banco. Nesta rodada você ainda NÃO refez a cópia. ${avisoDaCopia}` +
            'Se o motivo é não ver numa leitura o que foi gravado nesta rodada, faça isso e prove de novo. Se não é esse o caso, repita o veredito como está: na segunda vez ele é aceito. Nada foi gravado.'
    )
  }
  // 15/11 (rodada 4 da REIN, item 5): o C6 saiu "nao-testavel-aqui" porque "o Salvar não disparou POST nem mostrou erro". Num critério de tela da
  // própria atividade isso é o defeito, não limite da interface: recusado sempre (não só uma vez), com a saída certa.
  const telaQueNaoFaz = criteriosNoAmbiente ? naoTestavelPorTelaQueNaoFaz(args.criterios, criteriosNoAmbiente) : []
  if (telaQueNaoFaz.length) {
    return recusa(
      `${telaQueNaoFaz.map((c) => c.id).join(', ')}: "nao-testavel-aqui" porque a tela ou a rota da própria atividade não faz o que o critério promete ("não salvou", "não disparou POST", sem erro). ` +
        'Isso não é limite da interface: é defeito provável, e o resultado é "falhou" (com como, oQueVi e esperava), para o techlead classificar. Se foi o seu roteiro que errou (campo, passo), corrija o roteiro e prove de novo. Nada foi gravado.'
    )
  }
  const codigoProvado = args.criterios.filter((c) => c.resultado === 'passou' && provaPorDe(c.id) === 'codigo').map((c) => c.id)
  // B3: os roteiros são conferidos ANTES de gravar qualquer arquivo — roteiro recusado recusa o veredito inteiro, com o que fazer em vez.
  const roteiros = args.roteiros?.length ? validarRoteirosDaQa(a.pasta, args.roteiros) : null
  if (roteiros && !roteiros.ok) return recusa(roteiros.texto)

  // F6: a rodada 2 entrega só o que falhou na 1; o resto herda ANTES de `escreverQa` (que exige todos os critérios da SPEC). Depois das
  // conferências de prova acima de propósito: elas olham o que ESTA chamada anexou, e a prova herdada leva o prefixo "rodada N: ".
  const heranca = herdarDaRodadaAnterior(
    rodada >= 2 ? lerQaDaRodada(a.pasta, rodada - 1) : null,
    args.criterios,
    spec.valor.criterios.map((c) => c.id),
    spec.valor.criterios.filter((c) => c.provaPor === 'codigo').map((c) => c.id),
    a.qa?.falhasConhecidas ?? {}
  )
  if (!heranca.ok) return recusa(heranca.texto)
  const criteriosDoVeredito = heranca.criterios
  const conhecidasHerdadas = criteriosDoVeredito.filter((c) => c.herdada_da_rodada && (c.falha_conhecida || c.resultado === 'nao-provado')).map((c) => (c.falha_conhecida ? `${c.id} (${c.falha_conhecida})` : `${c.id} (espera falha conhecida)`))
  // B1 (avaliação de 30/10, QA: "3 de 13" onde só 3 eram de tela): a conta é só dos critérios de TELA/API — os de código, se vieram, ficam
  // gravados (o que a interface mostrou é evidência) mas não contam; o review e a conferência da publicação respondem por eles.
  const daQa = criteriosDoVeredito.filter((c) => provaPorDe(c.id) !== 'codigo')
  const deCodigoQueVieram = criteriosDoVeredito.filter((c) => provaPorDe(c.id) === 'codigo')
  const provados = daQa.filter((c) => c.resultado === 'passou').length
  const total = daQa.length

  const em = new Date().toISOString()
  // 15/11 (etapa 3a): o veredito amarra à foto do ambiente em que a QA provou; código que muda depois invalida a prova dos critérios afetados.
  const fotoDaAmbiente = cobertura && mudouCodigo ? fotoDaProva(lerRegistroDoAmbiente(a.pasta)) : null
  const notas = (args.notas ?? []).map((n) => ({
    nivel: n.nivel,
    oQue: n.oQue,
    onde: n.onde ?? '',
    ...(n.prova ? { prova: n.prova } : {})
  }))
  const gravado = escreverQa(
    a.pasta,
    { rodada, em, veredito: args.veredito, criterios: criteriosDoVeredito, notas, ...(args.dados_criados?.length ? { dados_criados: args.dados_criados } : {}), ...(fotoDaAmbiente ? { ambiente: fotoDaAmbiente } : {}) },
    spec.valor
  )
  if (!gravado.ok) return recusa(gravado.erro)

  // A transição de estado: aprovado → revisao; reprovado → uma fase de correção por critério (origem qa), de volta ao techlead.
  // B1: vai só o que é da QA — mais o critério de código que FALHOU pela interface (uma falha vista é correção a abrir); o de código que
  // "passou" fica fora da conta que `registrarVereditoQa` escreve no histórico.
  const r = ctx.atividades.registrarVereditoQa(
    {
      veredito: gravado.valor.veredito,
      criterios: gravado.valor.criterios.filter((c) => provaPorDe(c.id) !== 'codigo' || c.resultado === 'falhou')
    },
    { previewNaoSubiu: motivoDoPreviewQueNaoSubiu(a.pasta) ?? undefined, semFerramentas: provasDaRodada(a.pasta, a.qa?.rodadaAbertaEm, rodada) === 0 }
  )
  if (!r.ok)
    return recusa(
      `o veredito foi gravado em qa.json, mas a atividade não mudou de estado: ${r.mensagem}`
    )
  // B3: os roteiros que andaram vão para a ficha do projeto (e ficam na atividade como rastro), DEPOIS de o veredito valer.
  let textoDosRoteiros = ''
  if (roteiros?.ok) {
    try {
      const pastaQa = join(a.pasta, 'provas', 'qa')
      mkdirSync(pastaQa, { recursive: true })
      writeFileSync(join(pastaQa, 'roteiros.json'), JSON.stringify({ rodada, em, roteiros: roteiros.roteiros }, null, 2) + '\n', 'utf8')
    } catch {
      // o rastro na atividade não é condição: a ficha é o destino
    }
    const m = mesclarRoteirosNaFicha(ctx.pastaDoProjeto, roteiros.roteiros, `${a.slug}, rodada ${rodada}`)
    ctx.emitir({ event: 'qa-roteiros', rodada, nomes: roteiros.roteiros.map((x) => x.nome), naFicha: m.ok, novos: m.novos, atualizados: m.atualizados })
    textoDosRoteiros = `Roteiros aprendidos (${roteiros.roteiros.length}): ${m.texto}. `
  }

  // As notas fora dos critérios entram na fila de achados (origem qa); o review final e a triagem as leem de lá.
  const ids = notas
    .map((n) =>
      acrescentarAchado(a.pasta, {
        origem: 'qa',
        fase: null,
        nivel: n.nivel,
        oQue: n.oQue,
        onde: n.onde
      })
    )
    .filter((x) => x.ok)
    .map((x) => (x.ok ? x.valor.id : ''))
  // D5: o aprovado fecha as notas [bloqueia]/[corrige] das rodadas anteriores que esta rodada não repetiu (`superada:rodada-N`).
  // 15/11: só o que veio NESTA chamada com "passou" é retestado; o herdado da rodada anterior não prova nota nenhuma.
  const retestados = args.criterios.filter((c) => c.resultado === 'passou').map((c) => c.id)
  const superadas = args.veredito === 'aprovado' ? fecharNotasSuperadasDaQa(a.pasta, rodada, notas, em, retestados) : []

  const idsDeCodigoDaSpec = spec.valor.criterios.filter((c) => c.provaPor === 'codigo').map((c) => c.id)
  ctx.emitir({ event: 'qa-veredito', veredito: gravado.valor.veredito, provados, total, rodada, ...(heranca.herdados.length ? { herdados: heranca.herdados.length } : {}), ...(idsDeCodigoDaSpec.length ? { deCodigo: idsDeCodigoDaSpec.length } : {}) })
  return sucesso(
    `${r.mensagem}\n\nGravado: qa.json e QA.md (${provados} de ${total} critérios de tela/API provados${idsDeCodigoDaSpec.length ? `; os de código — ${idsDeCodigoDaSpec.join(', ')} — ficam com o review e a conferência da publicação e não entram na conta` : ''}). ` +
      (heranca.herdados.filter((id) => !conhecidasHerdadas.some((x) => x.startsWith(`${id} `))).length ? `Herdados da rodada ${rodada - 1} (não foram reprovados agora; a prova leva o prefixo "rodada ${rodada - 1}: "): ${heranca.herdados.filter((id) => !conhecidasHerdadas.some((x) => x.startsWith(`${id} `))).join(', ')}. ` : '') +
      (conhecidasHerdadas.length ? `Falha conhecida herdada (defeito já registrado como pendência; a rodada não o refaz e o veredito segue reprovado por ele): ${conhecidasHerdadas.join(', ')}. ` : '') +
      `${ids.length ? `Notas na fila de achados: ${ids.join(', ')}. ` : ''}` +
      (superadas.length ? `Notas [bloqueia]/[corrige] de rodadas anteriores cujo critério citado esta rodada aprovada retestou foram fechadas como superadas (destino superada:rodada-${rodada}): ${superadas.join(', ')} — o techlead e o concluir_atividade não as veem mais. ` : '') +
      textoDosRoteiros +
      (codigoProvado.length ? `(${codigoProvado.join(', ')} é critério de código: o "passou" pela interface ficou gravado como evidência, fora da conta; o review confere o código.) ` : '') +
      (deCodigoQueVieram.length && !codigoProvado.length ? `(${deCodigoQueVieram.map((c) => c.id).join(', ')} é critério de código e não precisava vir.) ` : '') +
      (args.veredito === 'aprovado'
        ? 'A bola passou para o fechamento — a sessão agora é de outro papel; não rode mais nada.'
        : r.aClassificar?.length
          ? 'A bola voltou ao techlead, que classifica a causa de cada falha antes de qualquer correção — a sessão agora é de outro papel; não rode mais nada.'
          : 'A bola voltou ao techlead — a sessão agora é de outro papel; não rode mais nada.')
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// chamar_api
// ---------------------------------------------------------------------------------------------------------------------

const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const

export const ESQUEMA_CHAMAR_API = {
  metodo: z.enum(METODOS).describe('O método HTTP.'),
  url: z
    .string()
    .describe('O endereço completo (http:// ou https://), de um host declarado para o projeto.'),
  cabecalhos: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      'Cabeçalhos da requisição. Os sensíveis (Authorization, Cookie…) saem mascarados do que fica gravado.'
    ),
  corpo: z
    .union([z.string(), z.record(z.string(), z.unknown())])
    .optional()
    .describe(
      'O corpo: texto, ou um objeto que vira JSON (Content-Type application/json se você não disser outro). Texto de tamanho exato num campo: { "$repetir": { "texto": "a", "vezes": 501 } } (vezes de 1 a 20000; não escreva à mão).'
    ),
  esperar: z
    .object({
      status: z
        .number()
        .int()
        .optional()
        .describe('O status HTTP esperado. Sem ele não se confere o status.'),
      contem: z.string().optional().describe('Um texto que o corpo da resposta deve conter.'),
      // 7.2 da REIN (11/11): "o 245 sumiu da lista" ficou não provado porque o corpo mostrado corta em 4000 caracteres; a conferência
      // lê o corpo INTEIRO, então a ausência se prova aqui.
      nao_contem: z.string().optional().describe('Um texto que o corpo da resposta NÃO pode conter (o item apagado que sumiu da lista). Confere o corpo inteiro, mesmo quando o mostrado vem cortado.')
    })
    .optional()
    .describe(
      'A conferência: se não bater, a resposta diz o que veio e a ferramenta falha (como um `conferir` de testar_na_tela).'
    ),
  guardar_como: z
    .string()
    .optional()
    .describe(
      'PORTA-TOKENS (D4): um NOME (letras, números, - e _) para guardar o token que esta resposta trouxer — `token`/`access_token`/`jwt` no corpo JSON, o cabeçalho `Authorization` ou o `Set-Cookie`. O valor fica só na memória do servidor, NUNCA aparece na resposta nem nos arquivos; use-o nas chamadas seguintes com `usar`.'
    ),
  usar: z
    .string()
    .optional()
    .describe(
      'PORTA-TOKENS (D4): o nome de um token guardado antes com `guardar_como`. A ferramenta manda `Authorization: Bearer <valor>` (ou o cookie, se foi um Set-Cookie) sem você ver o valor. Nome que não existe devolve a lista dos guardados.'
    ),
  credencial: z
    .string()
    .optional()
    .describe(
      'O nome de um login da ficha (ex.: "suporte"). No POST da QA, o servidor troca {{usuario}} e {{senha}} do corpo JSON pelos valores do login, só no envio: você nunca os vê, e a prova guarda os marcadores. Só em host da ficha ou dos ambientes, nunca no preview. Um 401 é resposta: relate, não repita, porque 5 falhas por minuto bloqueiam o login.'
    )
}

/**
 * 05/11 (6.2 da REIN): a prova real precisa de POST /sessao com a senha do login da ficha, e a QA só tinha como mandá-la escrevendo em texto, o que a levaria
 * ao modelo e aos logs. Igual ao login da tela: a ficha nomeia as chaves, o servidor lê os valores, e só o que vai pela rede leva a troca.
 */
function credencialDoLogin(ctx: ContextoDeAgentes, nome: string): { ok: true; usuario: string; senha: string } | { ok: false; motivo: string } {
  let config: ReturnType<typeof lerConfigNavegador> = null
  try {
    config = lerConfigNavegador(ctx.pastaDoProjeto)
  } catch {
    config = null
  }
  const login = config?.logins[nome]
  if (!login) return { ok: false, motivo: `não há login "${nome}" na ficha (logins: ${Object.keys(config?.logins ?? {}).join(', ') || 'nenhum'})` }
  const chaves = chavesDeSegredo(nome, login)
  let valores: Record<string, string> = {}
  try {
    valores = lerSegredosEnv(readFileSync(join(ctx.home, 'acessos', ctx.apelido, 'segredos.env'), 'utf8'))
  } catch {
    valores = {}
  }
  const usuario = valores[chaves.usuario]
  const senha = valores[chaves.senha]
  if (!usuario || !senha) return { ok: false, motivo: `faltam no segredos.env do projeto as chaves do login "${nome}": ${[!usuario && chaves.usuario, !senha && chaves.senha].filter(Boolean).join(', ')}` }
  return { ok: true, usuario, senha }
}

/**
 * D4 (rodada 0 da REIN): `chamar_api` mascara o token do handoff na resposta e a QA não encadeou a chamada autenticada (401). O
 * porta-tokens guarda, POR ATIVIDADE e só na memória do servidor, o que a QA pediu para guardar (`guardar_como`); `usar` o manda
 * no cabeçalho. Em disco vai só `provas/qa/tokens.json` com os NOMES (nunca o valor): a prova de que a QA encadeou.
 */
export type TokenGuardado = { tipo: 'bearer' | 'cookie'; valor: string; origem: string; guardadoEm: string }

/**
 * Onde o porta-tokens guarda. O padrão é a memória do processo (a pista da VPS e a das instâncias de hoje); o roteador da VPS que atende uma
 * atividade de INSTÂNCIA (`ponte/api-pela-vps.mjs`) roda um processo por chamada e guarda em arquivo, senão o `guardar_como` de uma chamada
 * morreria antes do `usar` da seguinte.
 */
export type PortaDeTokens = {
  obter(pastaDaAtividade: string, nome: string): TokenGuardado | undefined
  guardar(pastaDaAtividade: string, nome: string, token: TokenGuardado): void
  /** Os tokens guardados da atividade, na ordem em que foram guardados. */
  entradas(pastaDaAtividade: string): Array<[string, TokenGuardado]>
}

/** O caminho de entrar na Api do sistema (7.4 da REIN, 11/11): a resposta de um 401 e a recusa do veredito o dizem. */
export const DICA_DE_LOGIN_NA_API =
  'A API pediu SESSÃO (401) — isso não é "não testável". Entre primeiro: `chamar_api` POST na rota de sessão/login da própria Api (ex.: `<base da api>/sessao`), ' +
  'com `credencial: "<um login da ficha>"`, o corpo JSON com {{usuario}} e {{senha}} nos campos que a rota pede, e `guardar_como: "sessao"`; ' +
  'depois repita a chamada com `usar: "sessao"`. Se o 401 vier do próprio login, aí sim relate o bloqueio literal. (No PREVIEW da atividade a sessão é da plataforma: sem credencial.)'
/**
 * 20/11 (beco de 13 h 49): no PREVIEW da atividade a sessão da Api é aberta pela plataforma (`sessaoDaApiDoPreview.ts`), e `chamar_api` recusa `credencial` ali
 * (a senha real não vai para o código da atividade). A dica acima mandava entrar por credencial e a guarda do veredito só mostrava a saída "nao-testavel-aqui"
 * na 3ª recusa: duas instruções que se contradizem. Aqui a nota diz a verdade, com o motivo REAL que a plataforma mediu (`motivo` vem de `obterSessaoDoPreview`).
 */
export function notaDeSessaoNoPreview(motivo: string | undefined): string {
  return (
    'A API pediu SESSÃO (401) no preview da atividade. No preview a sessão é aberta pela plataforma, não por `chamar_api` com `credencial` (a credencial da ficha é recusada ali): ' +
    (motivo
      ? `ela NÃO abriu — ${motivo}. Isso é do ambiente, não do código: marque o critério como "nao-testavel-aqui" e cite esse motivo no "porque". Nada a tentar com credencial.`
      : 'chame de novo SEM token e SEM credencial, que a plataforma põe a sessão; se ela não abrir, a resposta traz o motivo e aí o critério é "nao-testavel-aqui" citando-o.')
  )
}
/**
 * Por que a sessão do preview não abriu, por atividade (só memória, como o porta-tokens): quem mede é `chamar_api`, que pede a sessão; o veredito lê daqui.
 * Sessão que abriu apaga o motivo: ele é do momento. `undefined` = a QA não pediu ou não faltou.
 */
const MOTIVO_DA_SESSAO_DO_PREVIEW = new Map<string, string>()
export const motivoDaSessaoDoPreview = (pastaDaAtividade: string): string | undefined => MOTIVO_DA_SESSAO_DO_PREVIEW.get(pastaDaAtividade)
export function registrarMotivoDaSessaoDoPreview(pastaDaAtividade: string, motivo: string | null): void {
  if (motivo) MOTIVO_DA_SESSAO_DO_PREVIEW.set(pastaDaAtividade, motivo)
  else MOTIVO_DA_SESSAO_DO_PREVIEW.delete(pastaDaAtividade)
}
/** O porquê de um critério de API dado como impossível por falta de sessão. */
export const RE_SEM_SESSAO = /\b401\b|unauthenticated|sem sess[ãa]o|n[ãa]o (tem|h[áa]) sess[ãa]o|sess[ãa]o s[óo] (existe|nasce)|autenticar/i
const PORTA_TOKENS = new Map<string, Map<string, TokenGuardado>>()
/** O porta-tokens de sempre: em memória, por pasta de atividade. */
export const PORTA_DE_TOKENS_EM_MEMORIA: PortaDeTokens = {
  obter: (pasta, nome) => PORTA_TOKENS.get(pasta)?.get(nome),
  guardar: (pasta, nome, token) => {
    const daAtividade = PORTA_TOKENS.get(pasta) ?? new Map<string, TokenGuardado>()
    daAtividade.set(nome, token)
    PORTA_TOKENS.set(pasta, daAtividade)
  },
  entradas: (pasta) => [...(PORTA_TOKENS.get(pasta)?.entries() ?? [])]
}
const RE_NOME_DE_TOKEN = /^[a-z0-9][\w-]{0,40}$/i
/** Os nomes dos tokens guardados nesta atividade (para a resposta e para o teste). */
export function tokensGuardados(pastaDaAtividade: string): string[] {
  const daMemoria = [...(PORTA_TOKENS.get(pastaDaAtividade)?.keys() ?? [])]
  // Numa instância o porta-tokens é o da VPS (o valor nunca desce): aqui só há a lista de NOMES que o executor copiou (`provas/qa/tokens.json`).
  if (!naInstancia()) return daMemoria
  try {
    const j = JSON.parse(readFileSync(join(pastaDaAtividade, 'provas', 'qa', 'tokens.json'), 'utf8')) as { tokens?: Array<{ nome?: unknown }> }
    const doArquivo = (Array.isArray(j.tokens) ? j.tokens : []).map((t) => t?.nome).filter((n): n is string => typeof n === 'string' && !!n)
    return [...new Set([...daMemoria, ...doArquivo])]
  } catch {
    return daMemoria
  }
}
/**
 * 15/11: as tentativas de abrir sessão que FALHARAM nesta atividade — `provas/qa/<n>` de um POST numa rota de sessão/login, com a senha
 * por marcador (credencial), e resposta 4xx/5xx ou sem resposta. Chamada recusada antes de sair (ex.: credencial no preview) não grava
 * pasta e não conta.
 */
export { RE_FALTA_DE_MASSA }

/**
 * Houve tentativa de CRIAR dado desde que a rodada abriu: uma chamada de API de escrita (POST/PUT/PATCH que não é login) em provas/qa.
 * A tela não deixa rastro que dê para ler aqui; quem criou por ela declara em `dados_criados`.
 */
export function tentouCriarMassa(pastaDaAtividade: string, abertaEm: string | undefined): boolean {
  const desde = abertaEm ? Date.parse(abertaEm) : NaN
  const raiz = join(pastaDaAtividade, 'provas', 'qa')
  let nomes: string[] = []
  try {
    nomes = readdirSync(raiz)
  } catch {
    return false
  }
  for (const nome of nomes) {
    try {
      if (!Number.isNaN(desde) && statSync(join(raiz, nome)).mtimeMs < desde) continue
      const req = JSON.parse(readFileSync(join(raiz, nome, 'requisicao.json'), 'utf8')) as { metodo?: string; url?: string }
      if (!req.metodo || !/^(POST|PUT|PATCH)$/i.test(req.metodo)) continue
      if (/\/(sess[ãa]o|session|login|signin|auth|entrar|token)(\/|\?|$)/i.test(req.url ?? '')) continue
      return true
    } catch {
      // pasta que não é de chamada
    }
  }
  return false
}

/**
 * Os critérios do ambiente da atividade que o veredito deixa "nao-provado" por falta de massa, numa rodada sem `dados_criados` e sem tentativa
 * de criar. O techlead que declarou `massa_impossivel` para o critério (massa-do-techlead.json) já disse que não dá: aí não há o que recusar.
 */
export function naoProvadosPorMassaSemTentativa(
  a: { pasta: string; qa?: { rodadaAbertaEm?: string } },
  args: { criterios: ReadonlyArray<{ id: string; resultado: string; porque?: string }>; dados_criados?: readonly unknown[] },
  criteriosDoAmbiente: ReadonlySet<string> | readonly string[]
): Array<{ id: string }> {
  if (args.dados_criados?.length) return []
  const doAmbiente = new Set([...criteriosDoAmbiente].map((x) => x.toUpperCase()))
  const impossiveis = new Set((lerMassaDoTechlead(a.pasta)?.impossivel?.criterios ?? []).map((x) => x.toUpperCase()))
  const candidatos = args.criterios.filter((c) => {
    const id = c.id.trim().toUpperCase()
    return c.resultado === 'nao-provado' && RE_FALTA_DE_MASSA.test(c.porque ?? '') && doAmbiente.has(id) && !impossiveis.has(id)
  })
  if (!candidatos.length || tentouCriarMassa(a.pasta, a.qa?.rodadaAbertaEm)) return []
  return candidatos
}

/** 15/11 (rodada 4, item 5): `nao-testavel-aqui` de critério do ambiente da atividade cujo "porque" diz que a tela/rota não faz o que o critério promete. */
export function naoTestavelPorTelaQueNaoFaz(
  criterios: ReadonlyArray<{ id: string; resultado: string; porque?: string }>,
  criteriosDoAmbiente: ReadonlySet<string> | readonly string[]
): Array<{ id: string }> {
  const doAmbiente = new Set([...criteriosDoAmbiente].map((x) => x.toUpperCase()))
  return criterios.filter((c) => c.resultado === 'nao-testavel-aqui' && doAmbiente.has(c.id.trim().toUpperCase()) && RE_TELA_NAO_FAZ.test(c.porque ?? ''))
}

export function tentativasDeSessaoQueFalharam(pastaDaAtividade: string): string[] {
  const raiz = join(pastaDaAtividade, 'provas', 'qa')
  let nomes: string[] = []
  try {
    nomes = readdirSync(raiz).filter((n) => /^\d+$/.test(n)).sort((x, y) => Number(x) - Number(y))
  } catch {
    return []
  }
  const achadas: string[] = []
  for (const nome of nomes) {
    try {
      const req = JSON.parse(readFileSync(join(raiz, nome, 'requisicao.json'), 'utf8')) as { metodo?: string; url?: string; corpo?: unknown }
      if (req.metodo !== 'POST' || !req.url) continue
      let caminho = ''
      try {
        caminho = new URL(req.url).pathname
      } catch {
        continue
      }
      if (!/\/(sess[ãa]o|session|login|signin|auth|entrar|token)(\/|$)/i.test(caminho)) continue
      if (!/senha|password/i.test(typeof req.corpo === 'string' ? req.corpo : JSON.stringify(req.corpo ?? ''))) continue
      let falhou = true
      try {
        const resp = JSON.parse(readFileSync(join(raiz, nome, 'resposta.json'), 'utf8')) as { status?: number }
        if (typeof resp.status === 'number') falhou = resp.status >= 400
      } catch {
        // sem resposta (conexão que caiu): a tentativa falhou
      }
      if (falhou) achadas.push(`provas/qa/${nome}`)
    } catch {
      // pasta que não é de chamada
    }
  }
  return achadas
}

/** Recusas idênticas do veredito (mesma atividade, rodada e critérios): a 3ª muda de texto. Só em memória. */
const RECUSAS_IGUAIS = new Map<string, number>()
export function contarRecusaIgual(chave: string): number {
  const n = (RECUSAS_IGUAIS.get(chave) ?? 0) + 1
  RECUSAS_IGUAIS.set(chave, n)
  return n
}
/** Só o teste: zera o contador de recusas iguais. */
export function esquecerRecusasIguais(): void {
  RECUSAS_IGUAIS.clear()
}
/** Só o teste: esvazia o porta-tokens de uma atividade. */
export function esquecerTokens(pastaDaAtividade: string): void {
  PORTA_TOKENS.delete(pastaDaAtividade)
}

/** Acha o token numa resposta: `token`/`access_token`/`accessToken`/`jwt`/`id_token` no JSON (em qualquer nível), depois `Authorization`, depois `Set-Cookie`. */
export function extrairTokenDaResposta(corpo: string, cabecalhos: Readonly<Record<string, string>>): Omit<TokenGuardado, 'guardadoEm'> | null {
  const procurar = (v: unknown, profundidade = 0): string | null => {
    if (profundidade > 6 || !v || typeof v !== 'object') return null
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (/^(token|access_token|accessToken|jwt|id_token)$/i.test(k) && typeof x === 'string' && x.length >= 8) return x
    }
    for (const x of Object.values(v as Record<string, unknown>)) {
      const achado = procurar(x, profundidade + 1)
      if (achado) return achado
    }
    return null
  }
  try {
    const doCorpo = procurar(JSON.parse(corpo))
    if (doCorpo) return { tipo: 'bearer', valor: doCorpo.replace(/^Bearer\s+/i, ''), origem: 'o corpo JSON' }
  } catch {
    // corpo que não é JSON: sem token no corpo
  }
  const autorizacao = Object.entries(cabecalhos).find(([k]) => k.toLowerCase() === 'authorization')?.[1]
  if (autorizacao?.trim()) return { tipo: 'bearer', valor: autorizacao.replace(/^Bearer\s+/i, '').trim(), origem: 'o cabeçalho Authorization' }
  const cookie = Object.entries(cabecalhos).find(([k]) => k.toLowerCase() === 'set-cookie')?.[1]
  if (cookie?.trim()) {
    // Só o par nome=valor (o primeiro cookie): os atributos (Path, HttpOnly…) não vão de volta.
    const par = cookie.split(/,(?=\s*[\w-]+=)/)[0].split(';')[0].trim()
    if (par.includes('=')) return { tipo: 'cookie', valor: par, origem: 'o Set-Cookie' }
  }
  return null
}

function gravarNomesDosTokens(pastaDaAtividade: string, porta: PortaDeTokens): void {
  const nomes = porta.entradas(pastaDaAtividade).map(([nome, t]) => ({ nome, tipo: t.tipo, origem: t.origem, guardadoEm: t.guardadoEm }))
  const pasta = join(pastaDaAtividade, 'provas', 'qa')
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'tokens.json'), JSON.stringify({ aviso: 'só os nomes: o valor fica na memória do servidor e nunca é gravado', tokens: nomes }, null, 2) + '\n', 'utf8')
}

/** A chave do `segredos.env` cujo valor é segredo de verdade (senha, token, chave): usuário, host, porta e tipo de banco não são. */
export const CHAVE_DE_SEGREDO = /SENHA|PASS|PWD|TOKEN|KEY|SECRET|CHAVE|CREDENCIAL/i

/**
 * Os valores do `segredos.env` do projeto (`~/acessos/<apelido>/segredos.env`) que NUNCA podem sair em texto nenhum: os das
 * chaves de senha/token/chave e qualquer valor longo. Rodada 1 da REIN (28/10): mascarar todo valor de 4+ caracteres trocou
 * `teste05`, `suporte`, o tipo e a porta do banco por •••• em registros legítimos.
 */
export function segredosDoProjeto(home: string, apelido: string): string[] {
  try {
    const arquivo = join(home, 'acessos', apelido, 'segredos.env')
    if (!existsSync(arquivo)) return []
    return Object.entries(lerSegredosEnv(readFileSync(arquivo, 'utf8')))
      .filter(([chave, v]) => v.length >= 4 && (CHAVE_DE_SEGREDO.test(chave) || v.length >= 20))
      .map(([, v]) => v)
  } catch {
    return []
  }
}

/** Troca, num texto livre, os valores secretos CONHECIDOS por ••••. Sem heurística de prosa: só o que se sabe que é segredo. */
export function mascararSegredosConhecidos(
  texto: string,
  segredos: readonly string[]
): { texto: string; trocados: number } {
  let t = texto
  let trocados = 0
  for (const s of segredos) {
    if (!s || s.length < 4 || !t.includes(s)) continue
    t = t.split(s).join('••••')
    trocados++
  }
  return { texto: t, trocados }
}

/** `http://127.0.0.1:8080/api/` → `127.0.0.1:8080/api/`: a forma de entrada de `hostPermitido` (host, porta E prefixo de caminho). */
function entradaDeEndereco(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
    return `${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${u.pathname && u.pathname !== '/' ? u.pathname.toLowerCase() : ''}`
  } catch {
    return ''
  }
}

/**
 * Os endereços que o `ambientes.json` declara para cada ambiente (campos opcionais `url`, `urls`, `hosts`, `urlBase`),
 * lidos do JSON cru: `lerAmbientes` valida e reconstrói o ambiente, e o `host` dele é um alias de SSH, não um endereço http.
 */
function hostsDosAmbientes(pastaDoProjeto: string): string[] {
  try {
    const caminho = join(pastaIA(pastaDoProjeto), 'environment', 'ambientes.json')
    if (!existsSync(caminho)) return []
    const bruto = JSON.parse(readFileSync(caminho, 'utf8')) as Record<
      string,
      Record<string, unknown>
    >
    const saida: string[] = []
    for (const amb of Object.values(bruto)) {
      for (const campo of ['url', 'urlBase', 'urls', 'hosts']) {
        const v = amb?.[campo]
        for (const item of Array.isArray(v) ? v : [v]) {
          if (typeof item !== 'string' || !item.trim()) continue
          // Endereço completo vira entrada `host[:porta][/caminho]`, COM a porta e o prefixo: o ambiente é "esta máquina, esta
          // porta" (num teste local, 127.0.0.1 é de todo mundo) — só o nome da máquina deixaria passar qualquer outra porta dela.
          saida.push(/^https?:\/\//i.test(item) ? entradaDeEndereco(item) : item.trim())
        }
      }
    }
    return saida.filter(Boolean)
  } catch {
    return []
  }
}

/** Todos os hosts de prova do projeto: a ficha do navegador (hosts + os de cada login), os dos ambientes e o que o chamador somar (preview vivo). */
export function hostsDeProvaDoProjeto(
  pastaDoProjeto: string,
  extras: readonly string[] = []
): string[] {
  let config: ReturnType<typeof lerConfigNavegador> = null
  try {
    config = lerConfigNavegador(pastaDoProjeto)
  } catch {
    config = null
  }
  const dosLogins = Object.values(config?.logins ?? {}).flatMap((l) => [
    ...(l.hosts ?? []),
    ...(l.url ? [hostDe(l.url) ?? ''] : [])
  ])
  const todos = [
    ...(config?.hosts ?? []),
    ...dosLogins,
    ...hostsDosAmbientes(pastaDoProjeto),
    ...extras
  ]
  return [...new Set(todos.map((h) => h.trim().toLowerCase()).filter(Boolean))]
}

/**
 * O endereço é a própria máquina onde isto roda (`localhost`, `127.0.0.0/8`, `0.0.0.0/8`, `::`, `::1`, o mesmo em IPv6 mapeado)? Só olha o nome literal: o `URL` já
 * normaliza as formas esquisitas (`0x7f.1`, `2130706433`) para o decimal pontuado. Duas leituras da MESMA régua: numa instância, o serviço local dela segue pelo
 * caminho de sempre e todo o resto vai à VPS; na VPS, o pedido que a instância manda contra o serviço local DELA é recusado (`ponte/api-pela-vps.mjs`).
 */
export function ehAlvoDaPropriaMaquina(url: string): boolean {
  let h: string
  try {
    h = new URL(url).hostname.toLowerCase()
  } catch {
    return false
  }
  h = h.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (h === 'localhost' || h.endsWith('.localhost')) return true
  if (h === '::' || h === '::1') return true
  if (/^(127|0)\.\d+\.\d+\.\d+$/.test(h)) return true
  const mapeado = /^::ffff:(?:([0-9a-f]{1,4}):([0-9a-f]{1,4})|(\d+\.\d+\.\d+\.\d+))$/.exec(h)
  if (mapeado) {
    if (mapeado[3]) return /^(127|0)\./.test(mapeado[3])
    const alto = parseInt(mapeado[1], 16)
    return alto >> 8 === 127 || alto >> 8 === 0
  }
  return false
}

/** O maior `provas/qa/<n>` que existe (0 sem nenhum), sem criar nada. */
function maiorPastaDeProva(pastaDaAtividade: string): number {
  try {
    return readdirSync(join(pastaDaAtividade, 'provas', 'qa')).reduce((m, nome) => (/^\d+$/.test(nome) ? Math.max(m, Number(nome)) : m), 0)
  } catch {
    return 0
  }
}

/** O próximo `provas/qa/<n>`: o maior número que já existe, mais um (a pasta de uma chamada nunca é reaproveitada). */
function proximaPastaDeProva(pastaDaAtividade: string, piso = 1): {
  n: number
  pasta: string
  relativa: string
} {
  const base = join(pastaDaAtividade, 'provas', 'qa')
  mkdirSync(base, { recursive: true })
  const maior = readdirSync(base).reduce(
    (m, nome) => (/^\d+$/.test(nome) ? Math.max(m, Number(nome)) : m),
    0
  )
  // O piso: quem roda a chamada FORA da pasta da atividade (o roteador da VPS, numa pasta de saída vazia) recebe de lá o próximo número livre,
  // para a prova e o texto devolvido citarem o mesmo `provas/qa/<n>` que vai existir na atividade. A repetição depois da VPN cai em `maior + 1`.
  const n = Math.max(maior + 1, Math.floor(piso) || 1)
  const pasta = join(base, String(n))
  mkdirSync(pasta, { recursive: true })
  return { n, pasta, relativa: `provas/qa/${n}` }
}

const CABECALHOS_RELEVANTES = [
  'content-type',
  'content-length',
  'location',
  'cache-control',
  'www-authenticate',
  'retry-after',
  'x-request-id',
  'etag'
]
/** O tamanho máximo do corpo lido da resposta: o que passa daqui é cortado antes de mascarar, para um download não encher a memória. */
const MAX_BYTES_DA_RESPOSTA = 512 * 1024

export type DependenciasDaApi = {
  /** Hosts a somar aos declarados (o preview vivo da atividade). */
  hostsExtras?: readonly string[]
  /** Só o teste troca (o padrão é o `fetch` global). */
  fetchFn?: typeof fetch
  /**
   * 15/11 (ambiente por atividade, etapa 2): a sessão da Api do PREVIEW da atividade, que a plataforma abre pelo handoff (`sessaoDaApiDoPreview.ts`).
   * Com ela, uma chamada a uma URL do preview (`hostsExtras`) sem token nem Authorization próprios vai autenticada, sem a QA ver o valor; a
   * recusa 401 renova UMA vez. `arquiteta.ts` liga; sem ela nada muda.
   */
  sessaoDoPreview?: (renovar: boolean) => Promise<{ ok: true; token: string } | { ok: false; motivo: string }>
  /** 05/12: a VPN da atividade para esta URL (ver `VpnDaChamada`). `arquiteta.ts` liga; sem ela nada muda. */
  vpn?: VpnDaChamada
  /** Onde o porta-tokens guarda (ver `PortaDeTokens`). Sem ele, a memória do processo. */
  portaTokens?: PortaDeTokens
  /** O número mínimo da primeira pasta `provas/qa/<n>` desta chamada (ver `proximaPastaDeProva`). Sem ele, o próximo livre. */
  primeiraPasta?: number
  /**
   * 22/12: numa atividade de INSTÂNCIA (`naInstancia()`), quem pede a chamada à VPS pelo canal do ambiente (`funcao: 'api'`, `ponte/ambiente-por-procuracao.mjs`).
   * `arquiteta.ts` liga; a suíte injeta uma falsa. Sem ela a chamada segue pelo caminho de sempre (a rede desta máquina), que é o caso da pista da VPS.
   */
  pedirPelaVps?: PedirApiPelaVps
}

/** O pedido da chamada à VPS: o `texto` JSON `{ papel, numero, args }`, a pasta do projeto e a pasta `provas/qa` da atividade nesta instância. Devolve o que o canal devolve. */
export type PedirApiPelaVps = (p: { texto: string; pastaDoProjeto: string; destino: string }) => Promise<{ ok: boolean; saida: string }>

/**
 * 05/12 (decisão do Jean: a VPN fica ativa durante toda a atividade): quem liga a VPN do projeto para uma chamada de API ou de tela
 * (`garantirVpnParaUrl`, ponte/ambiente.mjs). `depoisDeFalha: false` é o pedido de ANTES da chamada (só sobe se o host é um alvo declarado
 * da VPN); `true` é o de depois de a conexão falhar (sobe se ela estava fora). `ligou` diz que estava fora e subiu: vale repetir a chamada.
 */
export type VpnDaChamada = (url: string, depoisDeFalha: boolean) => Promise<{ ok: boolean; ligou: boolean; saida: string }>

/**
 * O que a chamada contou a quem a envolve: a sessão automática do preview (se foi usada e o que a Api disse, para a renovação) e, desde
 * 05/12, se ela nem chegou a ter resposta (`semConexao`), que é quando a VPN desligada entra em questão.
 */
type MetaDaSessaoDoPreview = { usou?: boolean; status?: number; semConexao?: boolean }

/** A resposta com uma nota da plataforma no fim (o que ela fez por conta própria nesta chamada: ligar a VPN, repetir). */
const comNota = (r: Resposta, nota: string): Resposta => ({ ...r, texto: `${r.texto}\n\n${nota}` })

/**
 * O corpo da API com o JSON decodificado: o legado devolve "não" como ão, e o `contem` comparado com o texto cru dava falso
 * "CONFERÊNCIA FALHOU" (avaliação de 14/11, 5.6; G6a de 15/11). Corpo que não é JSON volta como veio.
 */
export function corpoDecodificado(corpo: string): string {
  try {
    return JSON.stringify(JSON.parse(corpo))
  } catch {
    return corpo
  }
}

/** O corpo contém o texto (sem diferença de caixa), no texto cru OU no corpo decodificado. */
export function corpoContemTexto(corpo: string, texto: string): boolean {
  const procurado = texto.toLowerCase()
  return corpo.toLowerCase().includes(procurado) || corpoDecodificado(corpo).toLowerCase().includes(procurado)
}

export async function chamarApi(ctx: ContextoDeAgentes, args: Parameters<typeof chamarApiUmaVez>[1], deps: DependenciasDaApi = {}): Promise<Resposta> {
  // 22/12: atividade numa instância do notebook: o serviço da própria máquina (localhost) segue por aqui, e TODO o resto vai à VPS, que tem a VPN do cliente,
  // a ficha, o `segredos.env` e o porta-tokens. A instância não decide host, papel, `credencial` nem `usar`: quem decide é a VPS.
  if (naInstancia() && deps.pedirPelaVps && !ehAlvoDaPropriaMaquina(args.url)) return chamarApiPelaVps(ctx, args, deps.pedirPelaVps)
  // 05/12: o host é um alvo declarado da VPN do projeto? Ela sobe ANTES da chamada e fica até o fim da atividade. Falha da VPN não
  // impede a tentativa: a chamada diz o que aconteceu, e a nota abaixo diz por quê.
  const vpnAntes = deps.vpn ? await deps.vpn(args.url, false).catch(() => null) : null
  const meta: MetaDaSessaoDoPreview = {}
  const r = await chamarApiUmaVez(ctx, args, deps, { renovar: false, meta })
  // 15/11: a Api recusou (401) a sessão do preview — ela pode ter morrido com o reinício do ambiente. Renova UMA vez e repete (nova pasta provas/qa/<n>).
  if (meta.usou && meta.status === 401) return chamarApiUmaVez(ctx, args, deps, { renovar: true, meta: {} })
  if (!meta.semConexao || !deps.vpn) return r
  if (vpnAntes && !vpnAntes.ok) return comNota(r, NOTA_VPN_NAO_SUBIU(vpnAntes.saida))
  // A conexão falhou. Se a VPN do projeto estava FORA, a plataforma a liga e repete a chamada UMA vez (nova pasta provas/qa/<n>): na
  // primeira atividade da Reforma Tributária (04/12) a QA parou duas vezes em "fetch failed" esperando o Jean ligar a VPN pelo botão.
  const vpnDepois = await deps.vpn(args.url, true).catch(() => null)
  if (vpnDepois?.ligou) return comNota(await chamarApiUmaVez(ctx, args, deps, { renovar: false, meta: {} }), NOTA_VPN_LIGADA)
  if (vpnDepois && !vpnDepois.ok) return comNota(r, NOTA_VPN_NAO_SUBIU(vpnDepois.saida))
  return r
}

/** As chamadas pela VPS de uma mesma atividade, uma de cada vez: o número da pasta de prova é o próximo livre DEPOIS de a anterior voltar (senão duas em paralelo pegariam o mesmo). */
const FILA_DA_API_PELA_VPS = new Map<string, Promise<unknown>>()

/**
 * O que a instância diz quando a chamada NÃO chegou ao servidor do cliente (transporte, prazo, executor, saída ilegível). Não é defeito do endereço: repetir
 * uma vez costuma bastar, e só a repetição que falha de novo é bloqueio a relatar.
 */
const naoChegouAoServidor = (motivo: string): Resposta =>
  recusa(
    `a chamada NÃO chegou ao servidor: não consegui pedi-la à VPS (${motivo.replace(/\s+/g, ' ').trim().slice(0, 300)}). Isto não é defeito do endereço nem da chamada, e nada foi gravado como prova. ` +
      'Repita a mesma chamada UMA vez; só se falhar de novo relate o bloqueio literal e marque o critério como nao-testavel-aqui.'
  )

/** O que a CLI da VPS devolve em `saida` quando a chamada rodou (ver `ponte/api-pela-vps.mjs`). */
type DesfechoDaApiNaVps = { falhou: boolean; texto: string; status?: number; semConexao?: boolean; tokens?: string[]; pastas?: number[] }

function lerDesfechoDaApi(saida: string): DesfechoDaApiNaVps | null {
  try {
    const o = JSON.parse(saida) as Record<string, unknown>
    if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.falhou !== 'boolean' || typeof o.texto !== 'string') return null
    return { falhou: o.falhou, texto: o.texto, ...(Number.isInteger(o.status) ? { status: o.status as number } : {}), ...(o.semConexao === true ? { semConexao: true } : {}) }
  } catch {
    return null
  }
}

/**
 * A chamada de uma atividade de instância, feita na VPS (`ponte/api-pela-vps.mjs`, que roda o MESMO `chamarApi`). O que volta é o texto que o agente leria e as
 * provas `provas/qa/<n>` (copiadas pelo executor para esta instância, sem apagar as de antes). Nunca lança.
 */
function chamarApiPelaVps(ctx: ContextoDeAgentes, args: Parameters<typeof chamarApiUmaVez>[1], pedir: PedirApiPelaVps): Promise<Resposta> {
  const a = ctx.atividades.obterAtiva()
  if (!a) return Promise.resolve(recusa('sem atividade ativa — a prova de API é gravada na pasta da atividade (provas/qa/<n>).'))
  const anterior = FILA_DA_API_PELA_VPS.get(a.pasta) ?? Promise.resolve()
  const minha = anterior.then(() => umaChamadaPelaVps(ctx, a.pasta, args, pedir))
  FILA_DA_API_PELA_VPS.set(a.pasta, minha.catch(() => undefined))
  return minha
}

async function umaChamadaPelaVps(ctx: ContextoDeAgentes, pastaDaAtividade: string, args: Parameters<typeof chamarApiUmaVez>[1], pedir: PedirApiPelaVps): Promise<Resposta> {
  try {
    const papel = ctx.papelAtual().papel
    // A VPS cria `provas/qa/<numero>` (e a `numero + 1` se repetir depois de ligar a VPN): o texto devolvido cita a mesma pasta que vai existir aqui.
    const numero = maiorPastaDeProva(pastaDaAtividade) + 1
    const r = await pedir({ texto: JSON.stringify({ papel, numero, args }), pastaDoProjeto: ctx.pastaDoProjeto, destino: join(pastaDaAtividade, 'provas', 'qa') })
    const saida = String(r?.saida ?? '')
    if (!r?.ok) {
      if (saida.startsWith('recusado: ')) return recusa(`Recusado, nada foi enviado: ${saida.slice('recusado: '.length)}`)
      return naoChegouAoServidor(saida || 'sem resposta da VPS')
    }
    const d = lerDesfechoDaApi(saida)
    if (!d) return naoChegouAoServidor('a VPS respondeu, mas a resposta não pôde ser lida')
    // O mesmo evento do caminho local (o rastro do app): método, a URL como a VPS a gravou (mascarada) e o status, ou `erro` quando nem houve resposta.
    if (d.status !== undefined || d.semConexao) {
      ctx.emitir({
        event: 'api',
        ator: papel,
        metodo: args.metodo,
        url: urlMascaradaDaUltimaProva(pastaDaAtividade, args.url),
        ...(d.status !== undefined ? { status: d.status } : { erro: true })
      })
    }
    return d.falhou ? recusa(d.texto) : sucesso(d.texto)
  } catch (e) {
    return naoChegouAoServidor(String((e as Error)?.message ?? e))
  }
}

/** A URL como a VPS a gravou (mascarada) na última prova desta instância; sem ela, a que o agente escreveu, passada pela máscara de nome de parâmetro. */
function urlMascaradaDaUltimaProva(pastaDaAtividade: string, url: string): string {
  try {
    const n = maiorPastaDeProva(pastaDaAtividade)
    const req = JSON.parse(readFileSync(join(pastaDaAtividade, 'provas', 'qa', String(n), 'requisicao.json'), 'utf8')) as { url?: unknown }
    if (typeof req.url === 'string' && req.url) return req.url
  } catch {
    // sem a prova copiada: a máscara abaixo
  }
  return mascararUrl(url, [])
}

const NOTA_VPN_LIGADA =
  'plataforma: a primeira tentativa não teve conexão e a VPN do projeto estava desligada. Liguei a VPN (ela fica de pé até o fim da atividade, sem pedir nada ao Jean) e repeti a chamada; o resultado acima é o da repetição, e a tentativa sem VPN ficou na pasta de prova anterior.'
const NOTA_VPN_NAO_SUBIU = (saida: string): string =>
  `plataforma: tentei ligar a VPN do projeto para esta chamada e ela não subiu (${saida.trim() || 'sem saída'}). Este é o bloqueio a relatar: não peça ao Jean para ligar pelo botão sem dizer este motivo.`

async function chamarApiUmaVez(
  ctx: ContextoDeAgentes,
  args: {
    metodo: (typeof METODOS)[number]
    url: string
    cabecalhos?: Record<string, string>
    corpo?: string | Record<string, unknown>
    esperar?: { status?: number; contem?: string; nao_contem?: string }
    guardar_como?: string
    usar?: string
    credencial?: string
  },
  deps: DependenciasDaApi,
  interno: { renovar: boolean; meta: MetaDaSessaoDoPreview }
): Promise<Resposta> {
  const a = ctx.atividades.obterAtiva()
  if (!a)
    return recusa(
      'sem atividade ativa — a prova de API é gravada na pasta da atividade (provas/qa/<n>).'
    )
  // D4: os nomes do porta-tokens são conferidos ANTES de qualquer conexão.
  const nomeParaGuardar = args.guardar_como?.trim() || undefined
  if (nomeParaGuardar && !RE_NOME_DE_TOKEN.test(nomeParaGuardar)) return recusa(`guardar_como "${nomeParaGuardar}": o nome só aceita letras, números, "-" e "_" (até 41). Nada foi enviado.`)
  const nomeParaUsar = args.usar?.trim() || undefined
  const porta = deps.portaTokens ?? PORTA_DE_TOKENS_EM_MEMORIA
  const tokenParaUsar = nomeParaUsar ? porta.obter(a.pasta, nomeParaUsar) : undefined
  if (nomeParaUsar && !tokenParaUsar) {
    const nomes = porta.entradas(a.pasta).map(([nome]) => nome)
    return recusa(`usar "${nomeParaUsar}": não há token guardado com esse nome nesta atividade (${nomes.length ? `guardados: ${nomes.join(', ')}` : 'nenhum guardado — a chamada que devolve o token leva guardar_como'}). Nada foi enviado.`)
  }
  // G.29 melhorias por agente, bloco 4 (item 16): a PO usa esta ferramenta para saber como o produto se comporta HOJE, antes de escrever o que
  // muda — só leitura. POST/PUT/PATCH/DELETE (e qualquer corpo) escrevem no sistema: fora da perna dela, antes de qualquer conexão.
  // 15/11: a Arquiteta do plano também (ensaio do roteiro de API antes do ok, foco 1.1 da avaliação de 14/11) — só leitura, como a PO.
  const quemSoConsulta = ctx.papelAtual().papel
  if ((quemSoConsulta === 'po' || quemSoConsulta === 'arquiteta') && args.metodo !== 'GET' && args.metodo !== 'HEAD') {
    return recusa(
      `Recusado, nada foi enviado: ${quemSoConsulta === 'po' ? 'a PO' : 'a Arquiteta'} só consulta — ${args.metodo} escreve no sistema. Para ela chamar_api é GET ou HEAD (ver como o produto responde hoje); o que precisa ser provado com escrita é da QA, depois do plano.`
    )
  }
  // D4: o valor do token em uso entra na lista de segredos desta chamada — nada que o contenha sai em texto.
  const segredos = [...segredosDoProjeto(ctx.home, ctx.apelido), ...(tokenParaUsar ? [tokenParaUsar.valor] : [])]

  // O host primeiro, antes de montar qualquer coisa: fora da lista não há conexão, e a recusa diz o que vale.
  const hosts = hostsDeProvaDoProjeto(ctx.pastaDoProjeto, deps.hostsExtras)
  if (!hosts.length) {
    return recusa(
      'nenhum host declarado para o projeto — o navegador.json da ficha (hosts/logins) ou o ambientes.json (url dos ambientes) dá a lista; o Jean declara. Sem host declarado a QA não chama API: marque o critério como nao-testavel-aqui, com este motivo.'
    )
  }
  const permitido = hostPermitido(args.url, hosts)
  if (!permitido.ok) return recusa(`Recusado, nada foi enviado: ${permitido.motivo}`)

  const cabecalhos: Record<string, string> = { ...(args.cabecalhos ?? {}) }
  // D4: o token guardado vai no cabeçalho certo; o que a QA escreveu com o mesmo nome perde (ela não tem o valor de verdade).
  if (tokenParaUsar) {
    const chave = tokenParaUsar.tipo === 'cookie' ? 'Cookie' : 'Authorization'
    for (const k of Object.keys(cabecalhos)) if (k.toLowerCase() === chave.toLowerCase()) delete cabecalhos[k]
    cabecalhos[chave] = tokenParaUsar.tipo === 'cookie' ? tokenParaUsar.valor : `Bearer ${tokenParaUsar.valor}`
  }
  // 15/11: URL do preview, sem token guardado, sem Authorization escrito e sem credencial: a plataforma põe a sessão da Api do preview (o valor nunca chega à QA).
  let notaDaSessaoDoPreview = ''
  if (deps.sessaoDoPreview && !tokenParaUsar && !nomeParaUsar && !args.credencial?.trim() && !Object.keys(cabecalhos).some((k) => k.toLowerCase() === 'authorization') && hostPermitido(args.url, deps.hostsExtras ?? []).ok) {
    const s = await deps.sessaoDoPreview(interno.renovar)
    registrarMotivoDaSessaoDoPreview(a.pasta, s.ok ? null : s.motivo)
    if (s.ok) {
      cabecalhos['Authorization'] = `Bearer ${s.token}`
      segredos.push(s.token)
      interno.meta.usou = true
      notaDaSessaoDoPreview = ' (autenticada com a sessão da Api do preview, aberta pela plataforma)'
    } else notaDaSessaoDoPreview = `\n(sem sessão de Api no preview: ${s.motivo}. A chamada foi sem autenticação.)`
  }
  let corpo: string | undefined
  if (args.corpo !== undefined) {
    if (typeof args.corpo === 'string') corpo = args.corpo
    else {
      // 16/11 (rodada 6): `{ "$repetir": { texto, vezes } }` num campo do corpo vira o texto do tamanho exato (o modelo não o escreve à mão).
      const expandido = expandirRepetirDoCorpo(args.corpo)
      if (!expandido.ok) return recusa(expandido.motivo)
      args = { ...args, corpo: expandido.valor as Record<string, unknown> }
      corpo = JSON.stringify(args.corpo)
      if (!Object.keys(cabecalhos).some((k) => k.toLowerCase() === 'content-type'))
        cabecalhos['Content-Type'] = 'application/json'
    }
    if (args.metodo === 'GET' || args.metodo === 'HEAD')
      return recusa(`${args.metodo} não leva corpo — use POST, PUT ou PATCH, ou tire "corpo".`)
  }

  // 05/11: a troca vale só para o que sai pela rede; `corpo`, que é o que fica gravado, segue com os marcadores.
  let corpoEnviado = corpo
  const nomeDaCredencial = args.credencial?.trim() || undefined
  if (nomeDaCredencial) {
    const nada = 'Nada foi enviado.'
    // Atividade numa instância do executor: as credenciais da ficha ficam na VPS e não descem. O host do cliente vai pela VPS (`chamarApiPelaVps`), que as tem;
    // aqui só chega o serviço da própria máquina (localhost), que não é um login da ficha. Sem `credencial` a chamada segue.
    if (naInstancia()) return recusa(`Recusado, nada foi enviado: \`credencial\` só existe na VPS. Numa atividade de instância ela vale num host do cliente (a chamada vai pela VPS), nunca no serviço da própria máquina da atividade. ${nada}`)
    if (ctx.papelAtual().papel !== 'qa') return recusa(`credencial é só da QA. ${nada}`)
    if (args.metodo !== 'POST') return recusa(`credencial é só para POST. ${nada}`)
    if (typeof args.corpo !== 'object' || corpo === undefined || !corpo.includes('{{senha}}')) return recusa(`credencial pede um corpo JSON com {{senha}}. ${nada}`)
    // O preview roda o código da atividade: a senha real não vai para ele.
    const semPreview = hostPermitido(args.url, hostsDeProvaDoProjeto(ctx.pastaDoProjeto))
    if (!semPreview.ok) return recusa(`credencial só vale em host da ficha ou dos ambientes, nunca no preview: ${semPreview.motivo} ${nada}`)
    const url = new URL(args.url)
    if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return recusa(`credencial só vai por https. ${nada}`)
    const c = credencialDoLogin(ctx, nomeDaCredencial)
    if (!c.ok) return recusa(`credencial: ${c.motivo}. ${nada}`)
    const emJson = (v: string): string => JSON.stringify(v).slice(1, -1)
    // Um servidor que ecoa o corpo devolve o valor escapado, uma ou duas vezes: a máscara do valor cru deixaria passar um pedaço. O mais longo primeiro.
    const formas = [c.senha, emJson(c.senha), emJson(emJson(c.senha)), c.usuario, emJson(c.usuario), emJson(emJson(c.usuario))]
    segredos.push(...[...new Set(formas)].sort((x, y) => y.length - x.length))
    corpoEnviado = corpo.split('{{usuario}}').join(emJson(c.usuario)).split('{{senha}}').join(emJson(c.senha))
  }

  const prova = proximaPastaDeProva(a.pasta, deps.primeiraPasta)
  const em = new Date().toISOString()
  // A requisição fica gravada ANTES de ir: se a conexão falhar, a prova da tentativa existe.
  const requisicaoMascarada = {
    em,
    metodo: args.metodo,
    url: mascararUrl(args.url, segredos),
    cabecalhos: mascararObjeto(cabecalhos, segredos),
    ...(corpo !== undefined ? { corpo: mascararCorpo(corpo, segredos) } : {})
  }
  writeFileSync(
    join(prova.pasta, 'requisicao.json'),
    JSON.stringify(requisicaoMascarada, null, 2) + '\n',
    'utf8'
  )

  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(), TETOS_DOS_AGENTES.timeoutDaApiMs)
  const inicio = Date.now()
  let resposta: Response
  try {
    resposta = await (deps.fetchFn ?? fetch)(args.url, {
      method: args.metodo,
      headers: cabecalhos,
      ...(corpoEnviado !== undefined ? { body: corpoEnviado } : {}),
      // Redirecionamento manual: seguir um 302 para fora da lista seria a saída do cercado por uma porta lateral.
      redirect: 'manual',
      signal: controle.signal
    })
  } catch (err) {
    clearTimeout(timer)
    // Sem resposta nenhuma (recusa, DNS, tempo esgotado): é o caso em que a VPN desligada entra em questão (ver `chamarApi`).
    interno.meta.semConexao = true
    const abortou = (err as Error)?.name === 'AbortError'
    const motivo = abortou
      ? `sem resposta em ${TETOS_DOS_AGENTES.timeoutDaApiMs / 1000} s`
      : `a conexão falhou: ${mascararTexto(String((err as Error)?.message ?? err), segredos)}`
    writeFileSync(
      join(prova.pasta, 'resposta.json'),
      JSON.stringify(
        { em: new Date().toISOString(), erro: motivo, ms: Date.now() - inicio },
        null,
        2
      ) + '\n',
      'utf8'
    )
    ctx.emitir({
      event: 'api',
      ator: ctx.papelAtual().papel,
      metodo: args.metodo,
      url: requisicaoMascarada.url,
      erro: true
    })
    return recusa(
      `${args.metodo} ${requisicaoMascarada.url}: ${motivo}.\nbloqueio: ${motivo} — se a causa não é óbvia, relate este bloqueio literal e marque o critério como nao-testavel-aqui; repetir a mesma chamada dá o mesmo resultado.\nGravado em: ${prova.relativa}`
    )
  }
  let texto = ''
  try {
    const bytes = new Uint8Array(await resposta.arrayBuffer())
    texto = new TextDecoder('utf-8').decode(
      bytes.length > MAX_BYTES_DA_RESPOSTA ? bytes.slice(0, MAX_BYTES_DA_RESPOSTA) : bytes
    )
  } catch {
    texto = ''
  } finally {
    clearTimeout(timer)
  }
  const ms = Date.now() - inicio
  interno.meta.status = resposta.status
  const todosOsCabecalhos: Record<string, string> = {}
  resposta.headers.forEach((v, k) => (todosOsCabecalhos[k] = v))
  // D4: o token é extraído do que veio CRU e guardado antes de mascarar; o valor entra nos segredos desta resposta.
  let notaDoToken = ''
  if (nomeParaGuardar) {
    const achado = extrairTokenDaResposta(texto, todosOsCabecalhos)
    if (achado) {
      porta.guardar(a.pasta, nomeParaGuardar, { ...achado, guardadoEm: new Date().toISOString() })
      segredos.push(achado.valor)
      try {
        gravarNomesDosTokens(a.pasta, porta)
      } catch {
        // a lista de nomes é rastro, não condição
      }
      notaDoToken = `\nToken guardado como "${nomeParaGuardar}" (${achado.tipo === 'cookie' ? 'cookie' : 'bearer'}, de ${achado.origem}; o valor nunca aparece) — nas chamadas seguintes, usar: "${nomeParaGuardar}".`
    } else {
      notaDoToken = `\nNada para guardar como "${nomeParaGuardar}": a resposta não trouxe token/access_token/jwt no corpo JSON, nem Authorization, nem Set-Cookie.`
    }
  }
  // set-cookie é lista, e o forEach a junta em uma linha: a chave sensível já mascara o valor inteiro.
  const cabecalhosMascarados = mascararObjeto(todosOsCabecalhos, segredos) as Record<string, string>
  const corpoMascarado = mascararCorpo(texto, segredos)
  writeFileSync(
    join(prova.pasta, 'resposta.json'),
    JSON.stringify(
      {
        em: new Date().toISOString(),
        status: resposta.status,
        statusText: resposta.statusText,
        cabecalhos: cabecalhosMascarados,
        corpo: corpoMascarado,
        ms
      },
      null,
      2
    ) + '\n',
    'utf8'
  )
  ctx.emitir({
    event: 'api',
    ator: ctx.papelAtual().papel,
    metodo: args.metodo,
    url: requisicaoMascarada.url,
    status: resposta.status
  })

  const relevantes = Object.entries(cabecalhosMascarados).filter(
    ([k]) => CABECALHOS_RELEVANTES.includes(k.toLowerCase()) || /cookie/i.test(k)
  )
  const conferencias: string[] = []
  if (args.esperar?.status !== undefined && resposta.status !== args.esperar.status)
    conferencias.push(`esperava status ${args.esperar.status}, veio ${resposta.status}`)
  if (args.esperar?.contem !== undefined && !corpoContemTexto(corpoMascarado, args.esperar.contem))
    conferencias.push(`o corpo não contém "${args.esperar.contem}"`)
  if (args.esperar?.nao_contem !== undefined && corpoContemTexto(corpoMascarado, args.esperar.nao_contem))
    conferencias.push(`o corpo contém "${args.esperar.nao_contem}", que não devia estar lá`)
  const cabeca =
    `${args.metodo} ${requisicaoMascarada.url} → ${resposta.status} ${resposta.statusText} (${ms} ms)` +
    (resposta.status >= 300 && resposta.status < 400
      ? ' — redirecionamento NÃO seguido (a URL de destino precisaria estar na lista de hosts; chame-a você mesma se estiver)'
      : '')
  const corpoCortado =
    corpoMascarado.length > TETOS_DOS_AGENTES.corpoDaApi
      ? `${corpoMascarado.slice(0, TETOS_DOS_AGENTES.corpoDaApi)}\n…(cortado: o corpo inteiro, mascarado, está em ${prova.relativa}/resposta.json. Para provar o que não aparece aqui, chame de novo com esperar.contem ou esperar.nao_contem: a conferência lê o corpo inteiro)`
      : corpoMascarado
  // 11/11 (7.4 da REIN): duas rodadas deram o C5 como impossível ("chamar_api sem sessão devolve 401"); na terceira a QA entrou pela
  // rota de sessão da Api com credencial + guardar_como e provou. O 401 de uma chamada sem token é o aviso de que falta entrar.
  // 20/11: no preview a dica é outra (a credencial é recusada lá): ver `notaDeSessaoNoPreview`.
  const noPreview = hostPermitido(args.url, deps.hostsExtras ?? []).ok
  const notaDoLogin = resposta.status === 401 && !tokenParaUsar && !args.credencial && !interno.meta.usou ? `\n\n${noPreview ? notaDeSessaoNoPreview(motivoDaSessaoDoPreview(a.pasta)) : DICA_DE_LOGIN_NA_API}` : ''
  const texto2 =
    `${cabeca}${tokenParaUsar ? ` (autenticada com o token "${nomeParaUsar}")` : ''}${notaDaSessaoDoPreview}\nCabeçalhos relevantes:\n${relevantes.length ? relevantes.map(([k, v]) => `  ${k}: ${v}`).join('\n') : '  (nenhum dos acompanhados)'}\n` +
    `Corpo (mascarado):\n\`\`\`\n${corpoCortado || '(vazio)'}\n\`\`\`${notaDoToken}${notaDoLogin}\nGravado em: ${prova.relativa}/ (requisicao.json e resposta.json) — cite essa pasta em "prova" do critério.`
  if (conferencias.length)
    return recusa(`CONFERÊNCIA FALHOU: ${conferencias.join('; ')}.\n${texto2}`)
  return sucesso(`${args.esperar ? 'Conferência passou. ' : ''}${texto2}`)
}

/** O corpo como texto mascarado: JSON passa chave a chave (chave sensível perde o valor), o resto por `mascararTexto`. */
function mascararCorpo(corpo: string, segredos: readonly string[]): string {
  try {
    return JSON.stringify(mascararObjeto(JSON.parse(corpo), segredos))
  } catch {
    return mascararTexto(corpo, segredos)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// ver_tela (G.29 melhorias por agente, bloco 4 item 16 e bloco 5 item 20)
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_VER_TELA = {
  url: z
    .string()
    .describe('O endereço completo (http:// ou https://) de um host declarado para o projeto (o navegador.json da ficha, ou o preview vivo da atividade).'),
  esperar: z
    .string()
    .optional()
    .describe('Um texto curto que precisa aparecer na tela antes de ela ser lida (espera até 10 s). Sem ele a tela é lida como carregou.'),
  entrar_como: z
    .string()
    .optional()
    .describe('O login da ficha a usar, quando há mais de um. Sem ele a ferramenta escolhe o login da ficha que serve ao host da URL; sem login para o host, abre sem entrar.')
}

export type DependenciasDaTela = {
  /** `~/mikoshi-ponte/navegador.mjs`: o processo filho que tem o Playwright. */
  navegadorMjs: string
  /** O preview vivo da atividade, que também é host permitido. */
  hostsExtras?: readonly string[]
  /** Só o teste troca: o padrão é `executarNaTela`. */
  executar?: typeof executarNaTela
  /** O evento `tela` do log (números, nunca o texto da tela): quem sabe montá-lo é `arquiteta.ts`. */
  aoTerminar?: (r: RespostaDaTela) => void
  /** 05/12: a VPN da atividade para a URL (ver `VpnDaChamada`). Na tela vale só o pedido de antes: o host é alvo declarado da VPN. */
  vpn?: VpnDaChamada
}

/**
 * O login da ficha que serve a esta URL: o que declara o host dela (`hosts` ou o da `url` do login); sem esse, o login ÚNICO da ficha se a
 * URL é um dos `hosts` dela. Preview vivo ou host sem login: nenhum — entrar numa tela que não pede login só faria a leitura falhar.
 */
export function loginParaAUrl(config: ConfigNavegador | null, url: string): string | undefined {
  const nomes = Object.keys(config?.logins ?? {})
  if (!config || !nomes.length) return undefined
  const proprios = nomes.filter((n) => {
    const l = config.logins[n]!
    const hosts = [...(l.hosts ?? []), ...(l.url ? [hostDe(l.url) ?? ''] : [])].filter(Boolean)
    return hosts.length > 0 && hostPermitido(url, hosts).ok
  })
  if (proprios.length) return proprios[0]
  if (nomes.length === 1 && config.hosts?.length && hostPermitido(url, config.hosts).ok) return nomes[0]
  return undefined
}

/**
 * Abre UMA URL, entra com o login da ficha se houver, lê o texto visível e tira uma foto — sem roteiro. É `executarNaTela` com um roteiro de
 * quatro passos que o harness escreve (abrir, esperar, ler, foto): a MESMA máquina, os mesmos hosts, a mesma máscara e o mesmo teto de
 * `testar_na_tela`, e nenhum caminho paralelo para a QA (ou a PO) chegar a um host que a ficha não declara. Grava o essencial em
 * `provas/qa/<n>/` (`tela.png`, `texto.txt`); a prova completa (rede, console) fica na `provas/tela-<hora>/` de sempre.
 */
export async function verTela(
  ctx: ContextoDeAgentes,
  args: { url: string; esperar?: string; entrar_como?: string },
  deps: DependenciasDaTela
): Promise<Resposta> {
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa — a foto e o texto da tela são gravados na pasta da atividade (provas/qa/<n>); abra a atividade antes.')
  const esperar = args.esperar?.trim()
  if (esperar) {
    const problema = ctx.validarTetos({ esperar }, { esperar: [1, TETOS_DOS_AGENTES.esperarDaTela, undefined, 'um texto curto que precisa aparecer na tela (o rótulo, o título).'] })
    if (problema) return recusa(problema)
  }
  let config: ConfigNavegador | null
  try {
    config = lerConfigNavegador(ctx.pastaDoProjeto)
  } catch (err) {
    return recusa(`não consegui ler a ficha do navegador: ${String((err as Error).message ?? err)}`)
  }
  // D1 (rodada 0): numa URL do preview o login padrão é `preview` (a entrada de demonstração), e o login da ficha hospedada é
  // recusado — só vale quando o preview está de pé (`hostsExtras` vem de quem conferiu o processo) e o `preview-ativo.json` existe.
  const preview = deps.hostsExtras?.length ? lerPreviewAtivo(a.pasta) : null
  const decisao = decidirLoginDaChamada({ entrarComo: args.entrar_como, url: args.url, preview, config })
  if (!decisao.ok) return recusa(`Recusado, nada foi aberto: ${decisao.motivo}`)
  // Fora do preview (ou sem preview) vale a regra de sempre: o login da ficha que serve ao host da URL.
  const entrarComo = decisao.entrarComo ?? loginParaAUrl(config, args.url)
  const configDaChamada = fichaComPreview(config, preview)
  const passos = [
    { acao: 'abrir', url: args.url },
    ...(esperar ? [{ acao: 'esperar', alvo: esperar, ms: TETOS_DOS_AGENTES.esperaDaTelaMs }] : []),
    { acao: 'ler' },
    { acao: 'foto', nome: 'tela' }
  ]
  // 05/12: tela atrás da VPN do projeto (host declarado como alvo): a VPN da atividade sobe antes de o navegador abrir.
  const vpn = deps.vpn ? await deps.vpn(args.url, false).catch(() => null) : null
  if (vpn && !vpn.ok) return recusa(`Recusado, nada foi aberto: a tela fica atrás da VPN do projeto e ela não subiu (${vpn.saida.trim() || 'sem saída'}). Relate este bloqueio literal.`)
  const r = await (deps.executar ?? executarNaTela)({
    navegadorMjs: deps.navegadorMjs,
    pastaDaAtividade: a.pasta,
    apelido: ctx.apelido,
    pastaDoProjeto: ctx.pastaDoProjeto,
    entrarComo,
    passos,
    config: configDaChamada,
    ...(deps.hostsExtras?.length ? { hostsExtras: deps.hostsExtras } : {})
  })
  deps.aoTerminar?.(r)
  const segredos = segredosDoProjeto(ctx.home, ctx.apelido)
  // Recusada (host fora da ficha, login que não existe…): não abriu navegador nem colheu nada.
  if (r.recusada) return recusa(r.texto)
  const lido = r.resultado?.passos.find((p) => p.fase === 'prova' && p.acao === 'ler' && p.estado === 'ok')?.lido
  if (!r.ok || lido === undefined) {
    const bloqueioBruto = r.resultado?.bloqueio === 'login' ? (diagnosticoDaApiFora(r.resultado.rede, r.resultado.urlFinal) ?? 'login') : r.resultado?.bloqueio
    const bloqueio = bloqueioBruto ?? r.resultado?.passos.find((p) => p.estado === 'falhou')?.detalhe ?? 'a tela não foi lida'
    return recusa(
      `${r.texto}\nbloqueio: ${bloqueio} — se a causa não é óbvia, relate este bloqueio literal; abrir a mesma tela de novo dá o mesmo resultado. Nada foi gravado em provas/qa/.`
    )
  }
  const prova = proximaPastaDeProva(a.pasta)
  const texto = mascararSegredosConhecidos(lido, segredos).texto
  const fotos = r.resultado?.fotos ?? []
  // 14/12: a URL entregou um ARQUIVO (a DANFE em PDF, o XML): o `ler` trouxe o texto dele, e a foto é a da 1ª página do PDF.
  const arquivos = r.resultado?.arquivos ?? []
  const ehArquivo = arquivos.length > 0
  const nomeDaFoto = fotos.includes('tela.png') ? 'tela.png' : ehArquivo ? undefined : fotos[fotos.length - 1]
  let comFoto = false
  if (r.pasta && nomeDaFoto && !/[\\/]/.test(nomeDaFoto) && existsSync(join(r.pasta, nomeDaFoto))) {
    copyFileSync(join(r.pasta, nomeDaFoto), join(prova.pasta, 'tela.png'))
    comFoto = true
  }
  writeFileSync(join(prova.pasta, 'texto.txt'), `${texto}\n`, 'utf8')
  const provaCompleta = r.pasta ? relative(a.pasta, r.pasta).replace(/\\/g, '/') : null
  writeFileSync(
    join(prova.pasta, 'origem.json'),
    JSON.stringify({ em: new Date().toISOString(), url: mascararUrl(args.url, segredos), urlFinal: r.resultado?.urlFinal, entrouComo: entrarComo ?? null, provaCompleta }, null, 2) + '\n',
    'utf8'
  )
  // Arquivo: o teto é o do documento (uma página de DANFE passa dos 4 mil da tela), e o resto se lê por página ou por trecho.
  const corte = ehArquivo ? MAX_TEXTO_DE_DOCUMENTO : TETOS_DOS_AGENTES.textoDaTela
  const devolvido =
    texto.length > corte
      ? `${texto.slice(0, corte)}\n…(cortado: ${ehArquivo ? 'o resto se lê com testar_na_tela — `abrir` a mesma URL e `ler` com `pagina` ou `alvo`' : `o texto inteiro está em ${prova.relativa}/texto.txt`})`
      : texto
  const rede = r.resultado?.rede
  return sucesso(
    (ehArquivo
      ? `${mascararUrl(args.url, segredos)} entregou um ARQUIVO, não uma página: ${arquivos.join('; ')} — baixado e lido${comFoto ? ' (tela.png é a foto da 1ª página)' : ''}${entrarComo ? ` (entrou como "${entrarComo}")` : ''}.\n`
      : `Tela de ${mascararUrl(args.url, segredos)}: lida${comFoto ? ' e fotografada' : ' (a foto não saiu)'}${entrarComo ? ` (entrou como "${entrarComo}")` : ''}${r.resultado?.urlFinal ? `; terminou em ${r.resultado.urlFinal}` : ''}.\n`) +
      `${ehArquivo ? 'Texto do arquivo' : 'Texto visível'} (${texto.length} caractere(s)):\n\`\`\`\n${devolvido || '(vazio)'}\n\`\`\`\n` +
      (rede ? `Rede: ${rede.total} requisição(ões), ${rede.falhas.length + rede.cortadas.falhas} com status >= 400 ou falha. ` : '') +
      (r.resultado ? `Console: ${r.resultado.console.erros} erro(s).\n` : '\n') +
      `Gravado em: ${prova.relativa}/ (${comFoto ? 'tela.png, ' : ''}texto.txt) — cite essa pasta em "prova" do critério; a prova completa (rede e console) está em ${provaCompleta ?? 'provas/'}/.`
  )
}

// ---------------------------------------------------------------------------------------------------------------------
// dados_de_teste (G.29 melhorias por agente, bloco 5 item 20)
// ---------------------------------------------------------------------------------------------------------------------

export const ESQUEMA_DADOS_DE_TESTE = {
  acao: z
    .enum(['criar', 'limpar'])
    .describe('"criar" roda os comandos de dadosDeTeste.criar da ficha (monta a massa de teste); "limpar" roda os de dadosDeTeste.limpar (apaga o que a prova criou).'),
  ambiente: z
    .string()
    .optional()
    .describe('O ambiente de teste. Sem ele vale o `ambienteDeTeste` da ficha; se vier, precisa ser exatamente esse. Produção (nome com "prod") é sempre recusada.')
}

export type ModuloDeAmbienteDosDados = {
  avaliarEscrita: (pastaDoProjeto: string, ambiente: string, comando: string) => { ok: boolean; motivo?: string; pasta?: string }
  comandoEscrita: (pastaDoProjeto: string, ambiente: string, comando: string) => Promise<{ ok: boolean; saida: string; truncado: boolean; duracaoMs: number }>
  /** B3b: sob a instância os comandos NÃO rodam daqui: a VPS os roda com a ficha dela (`cartao` = o id do cartão em que o dono deu o Executar). */
  dadosDeTesteNaVps?: (pastaDoProjeto: string, ambiente: string, operacao: 'criar' | 'limpar', opcoes?: { cartao?: string }) => Promise<{ ok: boolean; saida: string; truncado?: boolean; duracaoMs?: number }>
}

export type DependenciasDosDados = {
  /** `import(ambiente.mjs)`: a MESMA ponte (guarda, VPN, SSH) de `executar_no_ambiente`; falha ao importar vira texto. */
  carregarAmbiente: () => Promise<ModuloDeAmbienteDosDados>
  /** O cartão do Jean, quando a ficha não pré-aprova (`podeCriarDados`). `perguntaId` é o do cartão (B3b: a VPS o confere pelo executor). */
  perguntar: (cartao: Record<string, unknown>) => Promise<{ texto: string; perguntaId?: string }>
  /** O botão que roda (o texto da resposta começa por ele): o mesmo de `executar_no_ambiente`. */
  rotuloDoBotao: string
  /** Cada comando que chegou a rodar entra no índice do projeto (rastro do que mudou no servidor). */
  aoRodar?: (ambiente: string, comando: string, ok: boolean) => void
}

export { ehAmbienteDeProducao }

/**
 * Roda os comandos de `dadosDeTeste.criar|limpar` da ficha no ambiente de teste da ficha (`ambienteDeTeste`), pela via de
 * `executar_no_ambiente`. A decisão do Jean (item 20): SEM cartão quando a ficha diz `podeCriarDados` e o ambiente não é produção; COM
 * o cartão de sempre caso contrário; produção nunca, de jeito nenhum. A guarda de escrita de sempre roda ANTES, em todos os comandos: um
 * comando que ela recusaria (sudo, fora da pasta do ambiente, ambiente sem `escrita: true`) recusa a lista inteira, sem rodar nada e sem
 * cartão. A saída (mascarada) fica em `provas/qa/dados-<acao>-<n>.txt`.
 *
 * B3b (19/12): numa instância do executor os comandos rodam NA VPS (com a ficha e a VPN de lá): a decisão local de pedir ou não o cartão continua,
 * pela ficha desta atividade, mas quem decide de verdade é a VPS; se ela exige o cartão que a ficha local dispensava, o cartão abre e a VPS é pedida uma vez mais.
 */
export async function dadosDeTeste(
  ctx: ContextoDeAgentes,
  args: { acao: 'criar' | 'limpar'; ambiente?: string },
  deps: DependenciasDosDados
): Promise<Resposta> {
  if (ctx.papelAtual().papel === 'po') return recusa('a PO não cria nem apaga dado: ela só olha o produto (ver_tela e chamar_api de leitura). Massa de teste é da QA, depois do plano.')
  const naInst = naInstancia()
  const a = ctx.atividades.obterAtiva()
  if (!a) return recusa('sem atividade ativa — a saída dos comandos é gravada na pasta da atividade (provas/qa/dados-<acao>-<n>.txt).')
  let config: ConfigNavegador | null
  try {
    config = lerConfigNavegador(ctx.pastaDoProjeto)
  } catch (err) {
    return recusa(`não consegui ler a ficha do navegador: ${String((err as Error).message ?? err)}`)
  }
  const decisao = decidirDadosDeTeste(config, args)
  if ('motivo' in decisao) return recusa(decisao.motivo)
  const { ambiente, comandos, semCartao } = decisao

  let mod: ModuloDeAmbienteDosDados
  try {
    mod = await deps.carregarAmbiente()
  } catch (err) {
    return recusa(`não consegui chamar a ponte de ambientes (ambiente.mjs): ${String(err)}`)
  }
  // A guarda ANTES de tudo, em cada comando: um só recusado recusa a lista (nada rodou, ninguém foi acordado).
  const daGuarda = recusaDosComandosDeDados(mod, ctx.pastaDoProjeto, ambiente, comandos)
  if (daGuarda) return recusa(daGuarda)

  /** O cartão do Jean para estes comandos: aprovou (com o id do cartão) ou a resposta pronta para devolver. */
  const pedirOk = async (motivoDoCartao: string): Promise<{ aprovado: true; perguntaId?: string } | { aprovado: false; resposta: Resposta }> => {
    const acao = acaoDeDadosDoCartao(ctx.pastaDoProjeto, ambiente, args.acao, homedir())
    const daVps = naInst
      ? '\n\nEsta atividade roda numa instância do notebook: os comandos que RODAM são os da ficha de QA do projeto NA VPS (os de cima são os da ficha desta atividade, que a VPS refaz e confere).'
      : ''
    const resposta = await deps.perguntar({
      tipo: 'pergunta',
      natureza: 'permissao',
      rotulo: 'Permissão · dados de teste',
      texto: `Posso ${args.acao === 'criar' ? 'CRIAR' : 'LIMPAR'} dados de teste em "${ambiente}" (${motivoDoCartao})?\n\n${comandos.map((c, i) => `${i + 1}. \`${c}\``).join('\n')}${daVps}\n\nSó o botão "${deps.rotuloDoBotao}" roda os comandos, em ordem, uma vez. Qualquer outra resposta não roda nada.`,
      frase: `A QA quer ${args.acao === 'criar' ? 'criar' : 'limpar'} dados de teste em ${ambiente}. Os comandos exatos estão no cartão.`,
      opcoes: [
        { rotulo: deps.rotuloDoBotao, porque: 'Roda exatamente estes comandos, em ordem, uma vez, no ambiente de teste.' },
        { rotulo: 'Não executar', porque: 'Nada roda; a QA segue sem a massa e marca o critério como não testável aqui.' }
      ],
      ...(acao ? { acao } : {})
    })
    if (!resposta.texto.startsWith(`${deps.rotuloDoBotao} — `)) {
      return { aprovado: false, resposta: sucesso(`O Jean NÃO aprovou; nada rodou. O que ele disse: ${resposta.texto}\nSem a massa de teste, o critério que depende dela é nao-testavel-aqui (com este motivo) — não contorne.`) }
    }
    return { aprovado: true, perguntaId: resposta.perguntaId }
  }
  // O executor só aceita nome de ambiente de 1 a 60 letras, números, "_", "." e "-": recusa aqui, antes de qualquer cartão, o que ele recusaria depois do ok.
  if (naInst && !AMBIENTE_NOME_DO_EXECUTOR_OK.test(ambiente)) return recusa(`recusado: o nome do ambiente "${ambiente}" tem caractere que o executor não aceita (de 1 a 60 letras, números, "_", "." e "-"). Nada rodou.`)
  const semId = (): Resposta => recusa('o cartão foi aprovado mas não devolveu o id dele; a VPS só roda com o cartão conferido pelo executor. Nada rodou — tente de novo.')

  const segredos = segredosDoProjeto(ctx.home, ctx.apelido)
  const mascarar = (saida: string): string => mascararSegredosConhecidos(saida, segredos).texto
  let comCartao = !semCartao
  let blocos: string[]
  let rodaram: number
  let falhou: boolean
  if (!naInst) {
    if (!semCartao) {
      const ok = await pedirOk('a ficha de QA não marca podeCriarDados')
      if (!ok.aprovado) return ok.resposta
    }
    ;({ blocos, rodaram, falhou } = await rodarComandosDeDados(comandos, (c) => mod.comandoEscrita(ctx.pastaDoProjeto, ambiente, c), mascarar, (c, ok) => deps.aoRodar?.(ambiente, c, ok)))
  } else {
    if (!mod.dadosDeTesteNaVps) return recusa('a ponte de ambientes desta atividade é antiga demais para pedir os dados de teste à VPS (dadosDeTesteNaVps ausente).')
    let cartao: string | undefined
    if (!semCartao) {
      const ok = await pedirOk('a ficha de QA não marca podeCriarDados')
      if (!ok.aprovado) return ok.resposta
      cartao = ok.perguntaId
      if (!cartao) return semId()
    }
    let r = await mod.dadosDeTesteNaVps(ctx.pastaDoProjeto, ambiente, args.acao, cartao ? { cartao } : undefined)
    // A ficha que vale é a da VPS: se ela não dispensa o cartão que a local dispensava, o cartão abre agora e a VPS é pedida UMA vez mais.
    if (!cartao && !r.ok && r.saida.startsWith(RECUSA_DADOS_SEM_CARTAO_DA_VPS)) {
      const ok = await pedirOk('a ficha de QA da VPS não marca podeCriarDados; a desta atividade marcava')
      if (!ok.aprovado) return ok.resposta
      cartao = ok.perguntaId
      if (!cartao) return semId()
      r = await mod.dadosDeTesteNaVps(ctx.pastaDoProjeto, ambiente, args.acao, { cartao })
    }
    // Não chegou ao servidor (sem acesso pela VPS, ou a VPS recusou antes de tocá-lo): nada rodou, então nada vira arquivo, índice ou evento de "dados criados".
    if (!r.ok && !chegouAoServidor({ ok: r.ok, saida: r.saida })) {
      return recusa(`Os dados de teste NÃO rodaram: ${r.saida.slice(0, 2000)}\nNada foi criado nem apagado em "${ambiente}"; não dê a massa por pronta. A ficha que vale é a da VPS.`)
    }
    comCartao = Boolean(cartao)
    const textoDaVps = mascarar(r.saida)
    const lidos = comandosRodadosDoTexto(textoDaVps)
    for (const l of lidos) deps.aoRodar?.(ambiente, l.comando || `dados_de_teste ${args.acao} (comando ${l.n})`, l.ok)
    blocos = [textoDaVps]
    rodaram = lidos.length
    falhou = !r.ok
  }
  const pasta = join(a.pasta, 'provas', 'qa')
  mkdirSync(pasta, { recursive: true })
  const prefixo = `dados-${args.acao}-`
  const maior = readdirSync(pasta).reduce((m, nome) => {
    const x = new RegExp(`^${prefixo}(\\d+)\\.txt$`).exec(nome)
    return x ? Math.max(m, Number(x[1])) : m
  }, 0)
  const nomeDoArquivo = `${prefixo}${maior + 1}.txt`
  // Sob a instância "sem cartão" é o que de fato aconteceu (a VPS rodou sem cartão), não o que a ficha local dizia.
  const semCartaoNaPratica = naInst ? !comCartao : semCartao
  const cabeca = `# dados_de_teste ${args.acao} em "${ambiente}" — ${new Date().toISOString()} — ${semCartaoNaPratica ? 'sem cartão (podeCriarDados na ficha)' : 'com o ok do Jean'}`
  const completo = `${cabeca}\n\n${blocos.join('\n\n')}\n`
  writeFileSync(join(pasta, nomeDoArquivo), completo, 'utf8')
  const relativa = `provas/qa/${nomeDoArquivo}`
  const corte = TETOS_DOS_AGENTES.saidaDosDadosDeTeste
  const mostrado = completo.length > corte ? `${completo.slice(0, corte)}\n…(cortado: a saída inteira está em ${relativa})` : completo
  const resumo = `Dados de teste (${args.acao}) em "${ambiente}": ${falhou ? `FALHOU — ${rodaram} de ${comandos.length} comando(s) rodaram, o último falhou e os seguintes não rodaram` : `${rodaram} de ${comandos.length} comando(s) rodaram`}; ${semCartaoNaPratica ? 'sem cartão (a ficha marca podeCriarDados)' : 'com o ok do Jean'}.`
  ctx.emitir({ event: 'dados-de-teste', ator: ctx.papelAtual().papel, acao: args.acao, ambiente, comandos: comandos.length, rodaram, ok: !falhou, semCartao: semCartaoNaPratica })
  const texto = `${resumo}\n\`\`\`\n${mostrado}\`\`\`\nGravado em: ${relativa}${args.acao === 'criar' && !falhou ? ' — depois da prova, dados_de_teste limpar apaga o que foi criado.' : ''}`
  return falhou ? recusa(texto) : sucesso(texto)
}

// ---------------------------------------------------------------------------------------------------------------------
// ler_tela_no_codigo (FLUXO-V3 F7, decidido pelo Jean em 30/10)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A QA não lê código para JULGAR (o review final é de outro papel), mas gasta provas de tela adivinhando seletor, rota, `data-testid` e o
 * texto do botão — na quinta atividade da REIN foram 66 provas e 18 falhas. Esta é a ferramenta de leitura SÓ dela: buscar/ler/listar dentro
 * das pastas de interface e de rotas, em Node puro (`fs`, sem `grep` externo, sem shell), com o cercado abaixo.
 */
export const TETO_DA_LEITURA_DA_QA = 6 * 1024
export const MAX_OCORRENCIAS_DA_BUSCA_DA_QA = 40
export const MAX_NOMES_DA_LISTA_DA_QA = 200
/** As pastas (primeiro nível do repositório) em que tudo o que não é binário pode ser lido. */
const PASTAS_DE_INTERFACE = new Set(['src', 'app', 'resources', 'routes', 'public', 'templates', 'views', 'pages', 'components'])
/** Fora das pastas acima, só estas extensões (as da tela e das rotas). */
const EXTENSOES_DE_TELA = new Set(['.php', '.tsx', '.jsx', '.vue', '.svelte', '.html', '.js', '.mjs', '.cjs', '.ts'])
/** Nunca entram, nem na busca nem na lista: dependência e artefato. */
const PASTAS_FORA = new Set(['vendor', 'node_modules', 'dist', 'build', '.git'])
const TETO_DE_ARQUIVO_LIDO = 1024 * 1024
const TETO_DE_ARQUIVOS_VISTOS = 4000

/** Por que este caminho (relativo ao repositório, com `/`) é sensível, ou `null`. Vale para qualquer segmento do caminho. */
function motivoDeSensivel(rel: string): string | null {
  const segs = rel.split('/').filter(Boolean)
  const baixo = segs.map((s) => s.toLowerCase())
  if (baixo.includes('.git')) return 'a pasta .git'
  if (baixo.some((s) => s === '.env' || s.startsWith('.env.') || s.endsWith('.env'))) return 'um arquivo .env (segredo)'
  for (let i = 0; i < baixo.length - 1; i++) if (baixo[i] === '.ia' && baixo[i + 1] === 'environment') return 'docs/.IA/environment (ficha de acesso)'
  // Segmento que É a pasta/arquivo de acessos ("acessos/", "segredos.env"); um AcessosController.php de um módulo do produto não é.
  if (baixo.some((s) => /^(acessos|segredos|credentials?)(\.|$)/.test(s))) return 'acessos/segredos'
  if (baixo.some((s) => /\.(pem|key|p12|pfx)$/.test(s) || s === 'id_rsa' || s === 'id_ed25519')) return 'chave ou certificado (.pem, .key…)'
  return null
}

/** Dentro das pastas de dependência/artefato? (`vendor/`, `node_modules/`, `dist/`, `build/` em qualquer nível.) */
const emPastaFora = (rel: string): boolean => rel.split('/').some((s) => PASTAS_FORA.has(s.toLowerCase()))

/** Este ARQUIVO é da tela/rota? Dentro de uma pasta de interface (1º nível) qualquer texto; fora dela, só as extensões de tela. */
function arquivoDeTela(rel: string): boolean {
  const segs = rel.split('/').filter(Boolean)
  if (segs.length > 1 && PASTAS_DE_INTERFACE.has(segs[0].toLowerCase())) return true
  return EXTENSOES_DE_TELA.has(extname(rel).toLowerCase())
}

const ehBinario = (buf: Buffer): boolean => buf.subarray(0, 4096).includes(0)

export const ESQUEMA_LER_TELA_NO_CODIGO = {
  repositorio: z.string().optional().describe('O nome do repositório. Obrigatório quando o projeto tem vários; num projeto de uma pasta só, omita.'),
  acao: z.enum(['buscar', 'ler', 'listar']).describe('"buscar" procura `padrao` (regex ou texto) e devolve `arquivo:linha: trecho`; "ler" devolve um arquivo (ou o trecho `linhas`); "listar" mostra os nomes de uma pasta.'),
  padrao: z.string().optional().describe('Só em "buscar": o texto ou a expressão regular (sem diferenciar maiúsculas), ex.: "data-testid", "Salvar", "/os/novo".'),
  caminho: z.string().optional().describe('Arquivo ou pasta, relativo ao repositório (ex.: "src/pages/os"). Em "buscar" e "listar" omitido é a raiz; em "ler" é obrigatório.'),
  linhas: z.string().optional().describe('Só em "ler": o trecho, "120-160" (ou só "120"). Sem ele vêm as primeiras linhas, até o teto.')
}

export const DESCRICAO_LER_TELA_NO_CODIGO =
  `Lê o código da INTERFACE e das ROTAS para você achar o que a prova precisa: o seletor, a rota, o \`data-testid\`, o texto exato do botão ou do rótulo — e escrever o roteiro de \`testar_na_tela\` sem adivinhar (a quinta atividade da REIN gastou 66 provas e 18 falhas procurando campo). ` +
  `NUNCA para julgar: você não avalia qualidade, arquitetura nem se o código está certo, e o resultado de um critério continua sendo decidido pela INTERFACE (tela ou API), com prova em \`provas/\`. Código lido não é prova. ` +
  `\`acao\`: \`buscar\` (\`padrao\` em regex ou texto, até ${MAX_OCORRENCIAS_DA_BUSCA_DA_QA} ocorrências \`arquivo:linha: trecho\`), \`ler\` (\`caminho\` de um arquivo, \`linhas\` "120-160" para um trecho) e \`listar\` (os nomes de uma pasta, até ${MAX_NOMES_DA_LISTA_DA_QA}). Cada resposta cabe em ${TETO_DA_LEITURA_DA_QA / 1024} KB; o que passa é cortado com "…": refine o padrão ou o caminho. ` +
  `Só entra o que é de tela e de rota: \`src/\`, \`app/\`, \`resources/\`, \`routes/\`, \`public/\`, \`templates/\`, \`views/\`, \`pages/\`, \`components/\` e arquivos .php, .blade.php, .tsx, .vue, .html, .js, .ts fora de \`vendor/\`, \`node_modules/\`, \`dist/\` e \`build/\`. ` +
  `Nunca: \`.env*\`, \`docs/.IA/environment/\`, acessos, segredos, chaves (.pem, .key) e \`.git/\` — recusados com o motivo. \`repositorio\` é obrigatório em projeto com vários repositórios. Só leitura; não executa nada.`

export type EntradaLerTelaNoCodigo = {
  repositorio?: string
  acao: 'buscar' | 'ler' | 'listar'
  padrao?: string
  caminho?: string
  linhas?: string
}

/** O resultado cortado no teto, com o aviso do corte. */
function cortarNoTeto(texto: string, aviso: string): string {
  if (texto.length <= TETO_DA_LEITURA_DA_QA) return texto
  return `${texto.slice(0, TETO_DA_LEITURA_DA_QA)}\n…(${aviso})`
}

/**
 * 14/11 (ponto 1 da avaliação da semana): a leitura que a recusa do teto de falhas manda fazer agora reabre a rodada — antes, depois de 5 falhas
 * nenhuma prova passava até o fim dela, mesmo com a leitura feita. Só na perna da QA, com a rodada parada no teto.
 */
export function lerTelaNoCodigo(ctx: ContextoDeAgentes, args: EntradaLerTelaNoCodigo): Resposta {
  const r = lerTelaNoCodigoSemLiberar(ctx, args)
  // Sem o serviço (o lab que monta só a leitura), a liberação não tem o que medir: a leitura vale como sempre.
  const a = (ctx.atividades as Partial<typeof ctx.atividades> | undefined)?.obterAtiva?.() ?? null
  if (!r.ok || !a || a.estado !== 'qa' || ctx.papelAtual().papel !== 'qa') return r
  const rodada = (a.qa?.rodada ?? 0) + 1
  // 16/11 (rodada 6): a leitura feita conta — a primeira prova de tela da rodada só passa depois de uma (ver `avaliarLimiteDeProvas`).
  const lido = lerHistoricoDeProvas(a.pasta, rodada)
  const comLeitura = { ...lido, leituras: (lido.leituras ?? 0) + 1 }
  const liberado = liberarRodadaPelaLeitura(comLeitura, TETOS_DOS_AGENTES.falhasNaRodadaDeTela)
  if (!liberado) {
    gravarHistoricoDeProvas(a.pasta, rodada, comLeitura)
    return r
  }
  gravarHistoricoDeProvas(a.pasta, rodada, liberado)
  return {
    ok: true,
    texto: `${r.texto}\n\nA rodada estava parada no teto de falhas de tela: esta leitura reabriu ${FALHAS_LIBERADAS_POR_LEITURA} tentativas (liberação ${liberado.liberacoes} de ${TETO_DE_LIBERACOES_POR_LEITURA}). Prove com o que a leitura mostrou.`
  }
}

function lerTelaNoCodigoSemLiberar(ctx: ContextoDeAgentes, args: EntradaLerTelaNoCodigo): Resposta {
  if (ctx.papelAtual().papel !== 'qa') return recusa('ler_tela_no_codigo é só da QA: achar seletor, rota e texto da tela para escrever a prova. Os outros papéis têm as próprias ferramentas de leitura.')
  const acao = args.acao
  const caminhoDito = (args.caminho ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')

  // O repositório: num projeto de vários o nome é obrigatório; num de uma pasta só, a própria pasta do projeto.
  const repos = ctx.repositorios ?? []
  let nomeDoRepo = ''
  let raiz = ctx.pastaDoProjeto
  if (repos.length >= 2) {
    // 08/11 (6.4 da REIN): a QA lê TELA; sem o nome, vale o único repositório com "web" no nome (o Ctrle7Web) — antes era recusa.
    const daWeb = repos.filter((r) => /web/i.test(r.nome))
    const nome = args.repositorio?.trim() || (daWeb.length === 1 ? daWeb[0].nome : '')
    if (!nome) return recusa(`este projeto tem vários repositórios — diga em qual procurar ("repositorio": ${repos.map((r) => r.nome).join(', ')}).`)
    const achado = repos.find((r) => r.nome === nome)
    if (!achado) return recusa(`o repositório "${nome}" não existe neste projeto (os que existem: ${repos.map((r) => r.nome).join(', ')}).`)
    nomeDoRepo = achado.nome
    raiz = achado.pasta
  } else if (repos.length === 1) {
    if (args.repositorio?.trim() && args.repositorio.trim() !== repos[0].nome) return recusa(`o repositório "${args.repositorio.trim()}" não existe neste projeto (o único é "${repos[0].nome}").`)
    nomeDoRepo = repos[0].nome
    raiz = repos[0].pasta
  } else if (args.repositorio?.trim()) {
    return recusa('este projeto tem uma pasta só: omita "repositorio".')
  }
  let raizReal: string
  try {
    raizReal = realpathSync(raiz)
  } catch {
    return recusa(`a pasta do repositório${nomeDoRepo ? ` "${nomeDoRepo}"` : ''} não está nesta máquina (${raiz}) — diga isso no relato e prove só pela interface.`)
  }

  // O caminho: dentro do repositório (sem `..`, sem caminho absoluto, sem link que saia dele) e fora do que é sensível.
  if (caminhoDito) {
    if (isAbsolute(caminhoDito) || /^[a-z]:/i.test(caminhoDito) || caminhoDito.split('/').includes('..')) return recusa(`"${args.caminho}": use um caminho relativo ao repositório, sem ".." (ex.: "src/pages/os").`)
    const sensivel = motivoDeSensivel(caminhoDito)
    if (sensivel) return recusa(`"${args.caminho}" é ${sensivel} — a QA não lê isso, nem para achar seletor. Recusado.`)
    if (emPastaFora(caminhoDito)) return recusa(`"${args.caminho}" está em vendor/node_modules/dist/build — dependência e artefato não são a tela do projeto. Recusado.`)
  }
  const alvo = resolve(raizReal, caminhoDito || '.')
  let alvoReal: string
  try {
    alvoReal = realpathSync(alvo)
  } catch {
    return recusa(`"${args.caminho ?? '.'}" não existe${nomeDoRepo ? ` em ${nomeDoRepo}` : ' no projeto'}. Use \`listar\` para ver o que há.`)
  }
  const relAlvo = relative(raizReal, alvoReal).replace(/\\/g, '/')
  if (relAlvo.startsWith('..') || isAbsolute(relAlvo)) return recusa(`"${args.caminho}" sai do repositório (link simbólico?). Recusado.`)
  // O destino real, depois de seguir links, também passa pelo cercado.
  const sensivelReal = relAlvo ? motivoDeSensivel(relAlvo) : null
  if (sensivelReal) return recusa(`"${args.caminho}" leva a ${sensivelReal} — a QA não lê isso. Recusado.`)
  if (relAlvo && emPastaFora(relAlvo)) return recusa(`"${args.caminho}" leva a vendor/node_modules/dist/build. Recusado.`)

  let st: Stats
  try {
    st = statSync(alvoReal)
  } catch {
    return recusa(`"${args.caminho ?? '.'}" não pôde ser lido.`)
  }
  const segredos = segredosDoProjeto(ctx.home, ctx.apelido)
  const saida = (texto: string): Resposta => sucesso(mascararSegredosConhecidos(texto, segredos).texto)
  const onde = nomeDoRepo ? `${nomeDoRepo}:` : ''
  const emitir = (): void => ctx.emitir({ event: 'leitura-da-qa', acao, repositorio: nomeDoRepo || null, caminho: caminhoDito || '.', ...(acao === 'buscar' ? { padrao: args.padrao } : {}) })

  // As entradas de uma pasta, já filtradas pelo cercado (a mesma régua da busca e da lista).
  const entradasDe = (pastaReal: string): Array<{ nome: string; rel: string; pasta: boolean; real: string }> => {
    const saida: Array<{ nome: string; rel: string; pasta: boolean; real: string }> = []
    let nomes: string[] = []
    try {
      nomes = readdirSync(pastaReal).sort()
    } catch {
      return saida
    }
    for (const nome of nomes) {
      const completo = join(pastaReal, nome)
      let real: string
      let s: Stats
      try {
        real = realpathSync(completo)
        s = statSync(real)
      } catch {
        continue
      }
      const rel = relative(raizReal, completo).replace(/\\/g, '/')
      const relReal = relative(raizReal, real).replace(/\\/g, '/')
      if (relReal.startsWith('..') || isAbsolute(relReal)) continue
      if (motivoDeSensivel(rel) || motivoDeSensivel(relReal) || emPastaFora(rel) || emPastaFora(relReal)) continue
      if (s.isDirectory()) saida.push({ nome, rel, pasta: true, real })
      else if (s.isFile() && arquivoDeTela(rel)) saida.push({ nome, rel, pasta: false, real })
    }
    return saida
  }

  if (acao === 'listar') {
    if (!st.isDirectory()) return recusa(`"${args.caminho}" é um arquivo — \`listar\` é de pasta (use \`ler\`).`)
    const itens = entradasDe(alvoReal)
    emitir()
    const nomes = itens.slice(0, MAX_NOMES_DA_LISTA_DA_QA).map((e) => (e.pasta ? `${e.nome}/` : e.nome))
    const corte = itens.length > MAX_NOMES_DA_LISTA_DA_QA ? `\n…(${itens.length - MAX_NOMES_DA_LISTA_DA_QA} nome(s) a mais: use \`buscar\` ou uma subpasta)` : ''
    return saida(cortarNoTeto(`${onde}${relAlvo || '.'}/ — ${itens.length} item(ns) de tela/rota:\n${nomes.join('\n') || '(nada de tela ou rota aqui)'}${corte}`, 'a lista passou do teto: use uma subpasta'))
  }

  if (acao === 'ler') {
    if (!caminhoDito) return recusa('`ler` precisa de "caminho" (o arquivo, relativo ao repositório). Use `listar` ou `buscar` para achá-lo.')
    if (!st.isFile()) return recusa(`"${args.caminho}" é uma pasta — \`ler\` é de arquivo (use \`listar\`).`)
    if (!arquivoDeTela(relAlvo)) return recusa(`"${args.caminho}" não é arquivo de tela nem de rota (as pastas src/, app/, resources/, routes/, public/, templates/, views/, pages/, components/ e as extensões .php, .blade.php, .tsx, .vue, .html, .js, .ts). Recusado.`)
    if (st.size > TETO_DE_ARQUIVO_LIDO * 4) return recusa(`"${args.caminho}" tem ${Math.round(st.size / 1024)} KB — grande demais para ler inteiro; use \`buscar\` com o padrão do que você procura.`)
    let buf: Buffer
    try {
      buf = readFileSync(alvoReal)
    } catch (err) {
      return recusa(`não consegui ler "${args.caminho}": ${String((err as Error).message ?? err)}`)
    }
    if (ehBinario(buf)) return recusa(`"${args.caminho}" é binário — não há texto de tela nele.`)
    const todas = buf.toString('utf8').split(/\r?\n/)
    // O "\n" final não abre uma linha a mais.
    if (todas.length > 1 && todas[todas.length - 1] === '') todas.pop()
    let de = 1
    let ate = todas.length
    const pedido = args.linhas?.trim()
    if (pedido) {
      const m = /^(\d+)(?:\s*[-–:]\s*(\d+))?$/.exec(pedido)
      if (!m) return recusa(`"linhas" é "120-160" (ou só "120"): recebi "${pedido}".`)
      de = Math.max(1, Number(m[1]))
      ate = m[2] ? Number(m[2]) : de
      if (ate < de) return recusa(`"linhas" ${pedido}: o fim vem antes do começo.`)
      if (de > todas.length) return recusa(`"${args.caminho}" tem só ${todas.length} linha(s).`)
      ate = Math.min(ate, todas.length)
    }
    const trecho = todas.slice(de - 1, ate).map((l, i) => `${de + i}: ${l}`).join('\n')
    emitir()
    return saida(cortarNoTeto(`${onde}${relAlvo} (linhas ${de}-${ate} de ${todas.length}):\n${trecho}`, `cortado em ${TETO_DA_LEITURA_DA_QA / 1024} KB: peça o resto com "linhas": "${de}-${ate}" em pedaços menores`))
  }

  // buscar
  const padrao = args.padrao?.trim()
  if (!padrao) return recusa('`buscar` precisa de "padrao" (o texto ou a regex do que você procura: "data-testid", "Salvar", "/os/novo").')
  let re: RegExp
  try {
    re = new RegExp(padrao, 'i')
  } catch {
    // Regex inválida (um "(" solto de quem procurou texto): vale como texto literal.
    re = new RegExp(padrao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
  }
  const achados: string[] = []
  let vistos = 0
  let truncou = false
  const olhar = (real: string, rel: string): void => {
    if (achados.length >= MAX_OCORRENCIAS_DA_BUSCA_DA_QA || vistos >= TETO_DE_ARQUIVOS_VISTOS) return
    vistos++
    let buf: Buffer
    try {
      if (statSync(real).size > TETO_DE_ARQUIVO_LIDO) return
      buf = readFileSync(real)
    } catch {
      return
    }
    if (ehBinario(buf)) return
    const linhas = buf.toString('utf8').split(/\r?\n/)
    for (let i = 0; i < linhas.length; i++) {
      if (!re.test(linhas[i])) continue
      if (achados.length >= MAX_OCORRENCIAS_DA_BUSCA_DA_QA) {
        truncou = true
        return
      }
      const trecho = linhas[i].trim()
      achados.push(`${rel}:${i + 1}: ${trecho.length > 200 ? `${trecho.slice(0, 200)}…` : trecho}`)
    }
  }
  const percorrer = (pastaReal: string, profundidade: number): void => {
    if (profundidade > 12 || achados.length >= MAX_OCORRENCIAS_DA_BUSCA_DA_QA || vistos >= TETO_DE_ARQUIVOS_VISTOS) return
    for (const e of entradasDe(pastaReal)) {
      if (achados.length >= MAX_OCORRENCIAS_DA_BUSCA_DA_QA) {
        truncou = true
        return
      }
      if (e.pasta) percorrer(e.real, profundidade + 1)
      else olhar(e.real, e.rel)
    }
  }
  if (st.isFile()) {
    if (!arquivoDeTela(relAlvo)) return recusa(`"${args.caminho}" não é arquivo de tela nem de rota. Recusado.`)
    olhar(alvoReal, relAlvo)
  } else {
    percorrer(alvoReal, 0)
  }
  emitir()
  const cabeca = `Busca de /${padrao}/ em ${onde}${relAlvo || '.'}: ${achados.length}${truncou ? '+' : ''} ocorrência(s) em ${vistos} arquivo(s) de tela/rota.`
  if (!achados.length) return saida(`${cabeca} Nada achado — tente um padrão mais curto ou outro caminho (\`listar\` mostra o que há).`)
  const aviso = truncou ? `\n…(há mais de ${MAX_OCORRENCIAS_DA_BUSCA_DA_QA} ocorrências: refine o padrão ou o caminho)` : ''
  return saida(cortarNoTeto(`${cabeca}\n${achados.join('\n')}${aviso}`, 'a busca passou do teto: refine o padrão ou o caminho'))
}

/** A linha "Ficha de QA: …" do `estado_da_atividade` da QA:o que a ficha do projeto declara para ela agir (ou que não declara nada). */
export function linhaDaFichaDeQa(config: ConfigNavegador | null, preview: PreviewAtivo | null = null): string {
  // D1: o preview de pé é a primeira coisa que a QA lê — com a entrada de demonstração e o login `preview`, que não é o da ficha.
  const doPreview = preview ? ` · PREVIEW DE PÉ: ${preview.url} — entre pelo login "${LOGIN_DO_PREVIEW}" (abre ${preview.entrada} e espera "Início"; sem usuário nem senha); o login da ficha hospedada NÃO entra no preview e é recusado lá` : ''
  if (!config) return `Ficha de QA: o projeto não tem navegador.json (sem hosts de tela nem de API declarados, a QA só prova pelo preview vivo da atividade, se houver)${doPreview}.`
  const partes: string[] = []
  partes.push(`hosts: ${config.hosts?.length ? config.hosts.join(', ') : 'nenhum declarado'}`)
  partes.push(`logins: ${[...Object.keys(config.logins), ...(preview ? [LOGIN_DO_PREVIEW] : [])].join(', ') || 'nenhum'}${doPreview}`)
  partes.push(`ambiente de teste: ${config.ambienteDeTeste ?? 'não declarado (dados_de_teste recusa)'}`)
  if (config.ambienteDeTeste) partes.push(`criar dado sem cartão: ${config.podeCriarDados === true ? 'sim (podeCriarDados)' : 'não — cada dados_de_teste pede o cartão do Jean'}`)
  const d = config.dadosDeTeste
  if (d) partes.push(`dados de teste: ${d.criar.length} comando(s) para criar, ${d.limpar.length} para limpar`)
  if (config.observacoes) partes.push(`observações do Jean: ${config.observacoes}`)
  // Roteiros do projeto (PENDENCIAS-V3 1.21/1.35): a QA da REIN procurou a tela em três atividades seguidas; o caminho que anda já está na ficha.
  if (config.roteiros?.length) {
    const lista = config.roteiros.map((r) => `"${r.nome}" — ${r.para}${r.nota ? ` (${r.nota})` : ''}: passos ${JSON.stringify(r.passos)}`).join('\n  · ')
    partes.push(
      `ROTEIROS DE TELA do projeto (passos prontos de testar_na_tela) — comece por eles; se um roteiro falhar, diga na nota o passo e o que mudou:\n  · ${lista}`
    )
  }
  return `Ficha de QA: ${partes.join(' · ')}`
}

/** 16/11 (rodada 6): o texto do critério apaga, remove, exclui, limpa ou cancela dado — a abertura da QA o marca para ser provado por último. */
export const RE_CRITERIO_DESTRUTIVO = /\b(?:apag|remov|exclu|limp|cancel)\w*/i

/**
 * 16/11 (rodada 6 da REIN): num corpo de `chamar_api`, `{ "$repetir": { "texto": "a", "vezes": 501 } }` no lugar de um valor vira o texto de tamanho
 * exato (o modelo escreve "501 caracteres" à mão e saem 511). Mesma régua do passo `digitar` de `testar_na_tela`: vezes de 1 a 20000, texto de 1 a 200.
 */
export function expandirRepetirDoCorpo(valor: unknown): { ok: true; valor: unknown } | { ok: false; motivo: string } {
  if (Array.isArray(valor)) {
    const saida: unknown[] = []
    for (const v of valor) {
      const r = expandirRepetirDoCorpo(v)
      if (!r.ok) return r
      saida.push(r.valor)
    }
    return { ok: true, valor: saida }
  }
  if (valor && typeof valor === 'object') {
    const o = valor as Record<string, unknown>
    if ('$repetir' in o) {
      const r = o.$repetir as { texto?: unknown; vezes?: unknown } | null
      if (Object.keys(o).length > 1) return { ok: false, motivo: '"$repetir" ocupa o lugar do valor inteiro: não pode vir com outros campos no mesmo objeto.' }
      if (!r || typeof r !== 'object' || typeof r.texto !== 'string' || r.texto.length < 1 || r.texto.length > 200) return { ok: false, motivo: '"$repetir.texto" precisa ter de 1 a 200 caracteres.' }
      if (typeof r.vezes !== 'number' || !Number.isInteger(r.vezes) || r.vezes < 1 || r.vezes > TETO_DO_REPETIR_DE_TELA) return { ok: false, motivo: `"$repetir.vezes" precisa ser um inteiro de 1 a ${TETO_DO_REPETIR_DE_TELA}.` }
      if (r.texto.length * r.vezes > TETO_DO_REPETIR_DE_TELA) return { ok: false, motivo: `o texto montado por "$repetir" passa de ${TETO_DO_REPETIR_DE_TELA} caracteres.` }
      return { ok: true, valor: r.texto.repeat(r.vezes) }
    }
    const saida: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(o)) {
      const r = expandirRepetirDoCorpo(v)
      if (!r.ok) return r
      saida[k] = r.valor
    }
    return { ok: true, valor: saida }
  }
  return { ok: true, valor }
}
