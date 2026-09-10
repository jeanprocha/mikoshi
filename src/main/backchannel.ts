import { secaoDaPersona, sortearFrase } from './persona'

/**
 * G.10.10 (docs/G10-CONVERSA.md §10.10) — backchannel: um "mm-hmm" curto
 * enquanto o Jean ainda fala uma frase longa.
 *
 * As frases vêm de uma seção NOVA da persona, "## Backchannel" — mesmo
 * formato de "## Reconhecimento imediato" (uma por linha de lista `- `,
 * sorteada por `sortearFrase`, nunca repetida duas vezes seguidas) e mesmo
 * parser (`secaoDaPersona`, já exportada de `persona.ts` — reusada aqui, não
 * duplicada). `frasesDeReconhecimento` (persona.ts) não foi generalizada
 * para aceitar o título da seção porque `persona.ts` não está entre os
 * arquivos desta entrega (outro agente pode estar nele); importar as duas
 * funções que já são exportadas e genéricas o bastante (`secaoDaPersona`,
 * `sortearFrase`) é leitura, não edição — não pisa em nada.
 *
 * A seção "## Backchannel" só existe, por ora, na SEMENTE (`ponte/persona.md`)
 * — o arquivo VIVO do Jean (`~/Mikoshi/persona.md`) já existe, e
 * `carregarPersona` nunca sobrescreve um vivo existente (só semeia na
 * primeira vez, ou quando ele está vazio — ver persona.ts). Até o Jean
 * colar a seção nova no arquivo dele, `frasesDeBackchannel` devolve `[]`,
 * `sortearFrase` devolve `''`, e `decidirBackchannel` sai muda — sem quebrar
 * nada.
 */
export function frasesDeBackchannel(persona: string): string[] {
  return secaoDaPersona(persona, 'Backchannel')
    .split('\n')
    .map((linha) => linha.trim())
    .filter((linha) => linha.startsWith('-'))
    .map((linha) =>
      linha
        .replace(/^-\s*/, '')
        .replace(/^["“]|["”]$/g, '')
        .trim()
    )
    .filter(Boolean)
}

export type DecisaoBackchannel = { falar: false } | { falar: true; frase: string }

/**
 * A decisão PURA (sem falar de verdade): dado o estado no momento do
 * pedido, decide se e o que falar. `index.ts` (`falarBackchannel`) só chama
 * `voz.falar()` com o resultado — extraída para cá para ser testável sem
 * subir o Electron, mesmo motivo de `falaOuvida.ts`/`escuta.ts`/
 * `especulacao.ts`.
 *
 * Mudo e discreto CALAM aqui — nunca no gatilho (gravador.ts, que não sabe
 * nada disso) nem no renderer (useMikoshiRuntime.ts só sabe se ela JÁ está
 * falando, o único estado que só ele tem — ver o comentário de lá). É a
 * mesma separação que `falar()` já usa em index.ts para toda fala normal:
 * uma verdade só sobre "pode falar agora", checada no MESMO lugar.
 */
export function decidirBackchannel(opts: {
  ligado: boolean
  mudo: boolean
  vozPronta: boolean
  discreto: boolean
  persona: string
  ultimaFrase: string | null
}): DecisaoBackchannel {
  if (!opts.ligado || opts.mudo || !opts.vozPronta || opts.discreto) return { falar: false }
  const frase = sortearFrase(frasesDeBackchannel(opts.persona), opts.ultimaFrase)
  if (!frase) return { falar: false }
  return { falar: true, frase }
}
