/**
 * O que muda quando a atividade roda DENTRO de uma instância do executor (projeto com `executor`, 18/12).
 *
 * A ponte da atividade roda no notebook do dono e o processo dela tem `MIKOSHI_ACAO_BASE` no ambiente (o mesmo sinal do git por procuração,
 * `gitPorProcuracao.ts`). A instância NÃO tem a VPN do cliente, nem `~/acessos/<apelido>/segredos.env`, nem ssh para os servidores do
 * cliente, nem o navegador com as sessões de tela: isso fica na VPS, por decisão do dono. Este arquivo é o lugar único de duas coisas:
 *  - o texto da recusa do que ainda não roda ali (uma frase só, para o próximo lote trocar a recusa pela procuração num lugar; o B3b tirou dela o envio de arquivos, os dados de teste e o legado, o B4 a publicação por plano: sobra o preview);
 *  - o arquivo `nomes-do-ambiente.json` que o executor grava na instância com os NOMES (nunca valores) do ambiente do cliente.
 *
 * Sem `MIKOSHI_ACAO_BASE` nada daqui faz nada: a VPS e o projeto sem executor seguem como sempre.
 */
import { VARIAVEL_DA_ACAO } from './gitPorProcuracao'

type Ambiente = Record<string, string | undefined>

/** A atividade roda numa instância do executor? Lê o ambiente a cada chamada (o teste e a CLI da VPS o trocam). */
export function naInstancia(ambiente: Ambiente = process.env): boolean {
  return Boolean(ambiente[VARIAVEL_DA_ACAO])
}

/**
 * O começo da `saida` quando a LEITURA do ambiente por procuração não chegou a rodar na VPS (recusa do executor, transporte, tempo). É um
 * prefixo de propósito: `chegouAoServidor` (arquiteta.ts) decide por ele que a chamada NÃO chegou ao servidor e não abre fase de ambiente
 * nem vira evidência. O cliente do canal (`ponte/ambiente-por-procuracao.mjs`) tem a mesma constante; a suíte confere que são iguais.
 */
export const PREFIXO_SEM_ACESSO_PELA_VPS = 'sem acesso ao ambiente pela VPS'

/**
 * A frase da recusa de `oQue` (o que o agente tentou, no infinitivo ou como substantivo) numa instância; `null` fora dela. Sem o prefixo
 * `recusado: `: quem decide por ele (a saída das funções de ambiente) usa `recusadoNaInstancia`. Não é falta de configuração: nenhum texto
 * daqui pode mandar o dono gravar valor ou configurar algo, porque não há o que configurar.
 */
export function recusaNaInstancia(oQue: string, ambiente: Ambiente = process.env): string | null {
  if (!naInstancia(ambiente)) return null
  return (
    `esta atividade roda numa instância do notebook do dono, e ${oQue} ainda só roda numa atividade aberta na VPS. ` +
    'LER o ambiente do cliente funciona aqui (consultar_ambiente, o banco e os comandos de leitura), e rodar um comando de escrita também (executar_no_ambiente, com o Executar do dono no cartão); o envio de arquivos (enviar_ao_ambiente, com o Executar do dono no cartão), os dados de teste (dados_de_teste) e a leitura do legado (ler_legado) também rodam, na VPS e com a ficha dela; a publicação por plano (publicar_no_ambiente, e a publicação depois do merge) também roda: os builds rodam aqui, na instância, e o resto do plano vai inteiro à VPS, com o Executar do dono no cartão (ou o ok do plano ou do merge, onde a ficha da VPS o dispensa); a prova de tela num endereço do cliente também (testar_na_tela e ver_tela: o navegador roda na VPS, numa fila de um por vez) e o chamar_api num host do cliente também (com a VPN, a `credencial` e o porta-tokens da VPS). ' +
    'Continua fora só o preview (e, portanto, a prova de tela e o chamar_api no preview). ' +
    'Não é falta de configuração e não há o que o dono configurar: termine o que dá para terminar nesta atividade e registre o que faltou ' +
    'como pendência para uma atividade na VPS (no relato, ou em registrar_pendencias se a sua função tem a ferramenta). Nada foi enviado nem rodado.'
  )
}

/** A mesma frase com o `recusado: ` na frente, para onde o chamador decide por esse prefixo (a `saida` das ferramentas de ambiente). */
export function recusadoNaInstancia(oQue: string, ambiente: Ambiente = process.env): string | null {
  const frase = recusaNaInstancia(oQue, ambiente)
  return frase === null ? null : `recusado: ${frase}`
}

/** O arquivo que o executor grava (modo 600) na instância: `~/acessos/<apelido>/nomes-do-ambiente.json`. */
export const ARQUIVO_NOMES_DO_AMBIENTE = 'nomes-do-ambiente.json'

export type NomesDoAmbiente = {
  /** `HML_`, `DEV_` e os bancos secundários pelo nome exato (`HML_CORE_`): só os nomes dos prefixos que têm banco na ficha da plataforma. */
  prefixosDoBanco: string[]
  /** Só o tipo e a marca da VPN do projeto (nunca perfil, host ou alvo). */
  vpn: { tipo: string; ligarNaAtividade: boolean }
}

/**
 * A forma de um prefixo de banco: `HML_`/`DEV_` ou o secundário exato (`HML_CORE_`). Validada por forma e não por lista, para um banco novo da
 * ficha chegar à instância sem mudar código. É a régua do `executor/` (`^[A-Z0-9_]{1,40}$`) mais estreita: só esses dois começos.
 */
const FORMA_DE_PREFIXO_DE_BANCO = /^(?:HML|DEV)_(?:[A-Z0-9]+_)*$/
const MAX_PREFIXOS_DE_BANCO = 20
const TIPOS_DE_VPN = ['nenhuma', 'openvpn3', 'snx-rs', 'invalida']

/**
 * Valida o conteúdo de `nomes-do-ambiente.json` com régua estreita: o que não for exatamente o formato vira `null` (e a linha do banco
 * fica como antes), porque o arquivo desce de outra máquina e só pode dizer NOMES. A lista só aceita prefixos da forma de banco (`HML_`, `DEV_`, `HML_CORE_`).
 */
export function interpretarNomesDoAmbiente(bruto: unknown): NomesDoAmbiente | null {
  if (!bruto || typeof bruto !== 'object') return null
  const o = bruto as { prefixosDoBanco?: unknown; vpn?: unknown }
  if (!Array.isArray(o.prefixosDoBanco) || o.prefixosDoBanco.length > MAX_PREFIXOS_DE_BANCO) return null
  if (!o.prefixosDoBanco.every((p) => typeof p === 'string' && p.length <= 40 && FORMA_DE_PREFIXO_DE_BANCO.test(p))) return null
  const v = o.vpn as { tipo?: unknown; ligarNaAtividade?: unknown } | null | undefined
  if (!v || typeof v !== 'object' || typeof v.tipo !== 'string' || !TIPOS_DE_VPN.includes(v.tipo) || typeof v.ligarNaAtividade !== 'boolean') return null
  return { prefixosDoBanco: [...new Set(o.prefixosDoBanco as string[])], vpn: { tipo: v.tipo, ligarNaAtividade: v.ligarNaAtividade } }
}

/**
 * Os nomes do ambiente que o executor gravou na instância; `null` fora dela, sem o arquivo ou com o arquivo torto. Só vale sob a
 * instância: na VPS um arquivo solto desses nunca muda o que a plataforma enxerga.
 */
export function lerNomesDoAmbiente(
  arquivo: string,
  fs: { existsSync: (p: string) => boolean; readFileSync: (p: string, enc: 'utf8') => string },
  ambiente: Ambiente = process.env
): NomesDoAmbiente | null {
  if (!naInstancia(ambiente)) return null
  try {
    if (!fs.existsSync(arquivo)) return null
    return interpretarNomesDoAmbiente(JSON.parse(fs.readFileSync(arquivo, 'utf8')))
  } catch {
    return null
  }
}
