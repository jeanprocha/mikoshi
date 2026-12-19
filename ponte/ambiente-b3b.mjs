// O LADO DA VPS DO ENVIO DE ARQUIVOS, DOS DADOS DE TESTE E DA LEITURA DO LEGADO (lote B3b, 19/12/2026).
//
// Uma atividade que roda numa instância do notebook não tem VPN, credencial nem ssh para o servidor do cliente: ela pede à VPS (`ambiente-por-procuracao.mjs`),
// e o executor roda, na VPS, `node ambiente.mjs <pastaProjeto> <subcomando> …`, que despacha para cá. Tudo o que decide SE pode rodar sem cartão sai da ficha
// DA VPS (nunca do pedido: a instância não é confiável, o agente tem shell lá); com cartão, o ok do dono já foi conferido pelo EXECUTOR antes de chamar.
// As regras (guardas, ficha de QA, kit) são as de `ambiente.mjs` e de `src/main/escritasNaVps.ts` (bundle `ambientes.bundle.mjs`): as mesmas que a
// ferramenta usa fora da instância, sem cópia.
//
// Subcomandos (cada um imprime UMA linha de JSON `{ ok, saida, truncado, duracaoMs }` por quem chama; o roteador de `ambiente.mjs` já apaga
// `MIKOSHI_ACAO_BASE`/`MIKOSHI_EXECUTOR`, mascara a saída e sai com 0 ou 1):
//   envio <ambiente> <pasta de espera absoluta> <destino>           — com o ok do dono; `MIKOSHI_DIGEST_ESPERADO` (a impressão digital do cartão) é
//                                                                      conferida contra a pasta de espera ANTES de tocar o servidor;
//   envio-de-prova <ambiente> <pasta de espera> <destino>           — sem cartão: só se a ficha da VPS reconhece o destino como prova;
//   dados-de-teste <criar|limpar> [ambiente]                        — com o ok do dono, os comandos são os de `dadosDeTeste` da ficha de QA da VPS;
//   dados-de-teste-sem-cartao <criar|limpar> [ambiente]             — só se a ficha de QA da VPS dispensa o cartão (`podeCriarDados`, nunca produção);
//   ler-legado <ambiente>  com `{ "rotas": [...] }` no stdin        — o kit da ficha DA VPS, enviado à pasta de prova, e a leitura de cada rota.
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import {
  RECUSA_ENVIO_SEM_CARTAO_DA_VPS,
  executarLeituraDoLegado,
  kitsDeProvaDoProjeto,
  mascararSegredosNaSaida,
  rodarDadosDeTesteNaVps,
  saidaDoLegado
} from './ambientes.bundle.mjs'
import { lerConfigNavegador } from './navegador.bundle.mjs'
import * as amb from './ambiente.mjs'

const recusa = (motivo, inicio = Date.now()) => ({ ok: false, saida: `recusado: ${motivo}`, truncado: false, duracaoMs: Date.now() - inicio })
/** O mesmo formato de toda função de ambiente, qualquer que seja o que a de baixo devolveu. */
const resultadoCompleto = (r, inicio) => ({ ...r, ok: r.ok === true, saida: String(r.saida ?? ''), truncado: r.truncado === true, duracaoMs: Number.isFinite(r.duracaoMs) && r.duracaoMs > 0 ? r.duracaoMs : Date.now() - inicio })

/** O teto de cada arquivo do kit copiado, o mesmo da cópia que a ferramenta faz para a `provas/` da atividade (`copiarKitsDeProva`). */
const TETO_DO_ARQUIVO_DO_KIT = 200_000

/**
 * A pasta de espera chegou como o dono a aprovou? `MIKOSHI_DIGEST_ESPERADO` é a impressão digital que o cartão levava (a de `impressaoDigitalLocal` da origem
 * na instância); o executor copiou a origem para a espera e aqui se confere antes de tocar o servidor. Variável ausente = nada a conferir (o executor decide
 * se a exige: no envio com cartão ele a manda sempre). `null` = confere; senão o resultado de recusa.
 */
function recusaDeConteudoMudado(pastaDeEspera) {
  const esperado = process.env.MIKOSHI_DIGEST_ESPERADO
  if (esperado === undefined || esperado === '') return null
  let local = null
  try {
    local = amb.impressaoDigitalLocal(pastaDeEspera)
  } catch {
    local = null
  }
  if (!local) return recusa('não consegui calcular a impressão digital da pasta de espera, então não dá para provar que ela é a que o Jean aprovou')
  if (local !== esperado.trim().toLowerCase()) return recusa('o conteúdo mudou depois do ok do Jean')
  return null
}

async function envio(pastaProjeto, semCartao, [nomeAmbiente, pastaDeEspera, destino]) {
  if (!nomeAmbiente || !pastaDeEspera || !destino) return recusa(`uso: envio${semCartao ? '-de-prova' : ''} <ambiente> <pasta de espera> <destino>`)
  if (!isAbsolute(pastaDeEspera)) return recusa('a pasta de espera precisa ser um caminho absoluto')
  const espera = resolve(pastaDeEspera)
  // Sem cartão a ficha DA VPS decide: a da instância pode ser outra, e a instância não é confiável para dizer o que é prova.
  if (semCartao) {
    const prova = amb.envioDeProvaSemCartao(pastaProjeto, nomeAmbiente, destino)
    if (!prova.semCartao) return recusa(`${RECUSA_ENVIO_SEM_CARTAO_DA_VPS.replace(/^recusado: /, '')} (a ficha da VPS não o reconhece como prova sem cartão)`)
  }
  const mudou = recusaDeConteudoMudado(espera)
  if (mudou) return mudou
  // A origem permitida é a pasta de espera (fora do projeto): ela entra como origem extra, e o resto da guarda de hoje vale igual
  // (segredo no nome, destino novo, `mkdir` sem `-p`, impressão digital local × remota).
  return await amb.enviarParaAmbiente(pastaProjeto, nomeAmbiente, espera, destino, [espera])
}

async function dadosDeTeste(pastaProjeto, comCartao, [operacao, ambiente]) {
  if (operacao !== 'criar' && operacao !== 'limpar') return recusa(`uso: dados-de-teste${comCartao ? '' : '-sem-cartao'} <criar|limpar> [ambiente]`)
  let config
  try {
    config = lerConfigNavegador(pastaProjeto)
  } catch (e) {
    return recusa(`não consegui ler a ficha do navegador: ${String(e?.message ?? e)}`)
  }
  return await rodarDadosDeTesteNaVps({
    pastaDoProjeto: pastaProjeto,
    config,
    operacao,
    ...(ambiente ? { ambiente } : {}),
    comCartao,
    mod: { avaliarEscrita: amb.avaliarEscrita, comandoEscrita: (p, a, c) => amb.comandoEscrita(p, a, c) },
    mascarar: mascararSegredosNaSaida
  })
}

/** O kit da ficha da VPS copiado para uma pasta temporária (só os arquivos que a ferramenta também copia: até 20, de até 200 KB cada). */
function copiarKitParaEspera(kit) {
  const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-kit-'))
  for (const nome of kit.arquivos) {
    if (statSync(join(kit.origem, nome)).size <= TETO_DO_ARQUIVO_DO_KIT) copyFileSync(join(kit.origem, nome), join(pasta, nome))
  }
  return pasta
}

async function lerLegado(pastaProjeto, [nomeAmbiente]) {
  let rotas
  try {
    const corpo = JSON.parse(readFileSync(0, 'utf8'))
    rotas = corpo?.rotas
  } catch {
    return recusa('o stdin do ler-legado precisa ser { "rotas": [...] }')
  }
  if (!Array.isArray(rotas) || rotas.length < 1 || rotas.length > 5 || rotas.some((r) => typeof r !== 'string')) return recusa('o ler-legado leva de 1 a 5 rotas (lista de textos)')
  const temporarias = []
  try {
    const feito = await executarLeituraDoLegado({
      pastaDoProjeto: pastaProjeto,
      rotas,
      ...(nomeAmbiente ? { ambiente: nomeAmbiente } : {}),
      mod: amb,
      // O kit é o da `.IA/environment` do projeto NA VPS (o que o dono configurou), nunca a cópia que a atividade tem na instância.
      origemDoKit: (nome) => {
        const kit = kitsDeProvaDoProjeto(pastaProjeto).find((k) => k.ambiente === nome)
        if (!kit) return ''
        const espera = copiarKitParaEspera(kit)
        temporarias.push(espera)
        return espera
      },
      origensExtras: temporarias
    })
    // Antes de rodar (ou o kit não subiu): `recusado: ` para quem chama saber que a leitura não chegou a medir nada.
    if ('erro' in feito) return recusa(feito.erro)
    return { ok: feito.r.ok === true, saida: saidaDoLegado(feito.r.saida), truncado: false, duracaoMs: 0 }
  } finally {
    for (const t of temporarias) rmSync(t, { recursive: true, force: true })
  }
}

/** Despacha um dos subcomandos de B3b. Nunca lança: o roteador de `ambiente.mjs` ainda protege, mas aqui o erro já sai no formato. */
export async function rodarSubcomandoB3b(pastaProjeto, subcomando, resto) {
  const inicio = Date.now()
  try {
    let r
    if (subcomando === 'envio' || subcomando === 'envio-de-prova') r = await envio(pastaProjeto, subcomando === 'envio-de-prova', resto)
    else if (subcomando === 'dados-de-teste' || subcomando === 'dados-de-teste-sem-cartao') r = await dadosDeTeste(pastaProjeto, subcomando === 'dados-de-teste', resto)
    else if (subcomando === 'ler-legado') r = await lerLegado(pastaProjeto, resto)
    else r = recusa(`subcomando desconhecido: "${subcomando}"`)
    return resultadoCompleto(r, inicio)
  } catch (e) {
    return resultadoCompleto({ ok: false, saida: `erro inesperado: ${e?.message ?? String(e)}` }, inicio)
  }
}
