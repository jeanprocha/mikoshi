#!/usr/bin/env node
/**
 * Vigia do WhatsApp (docs/G9-CABINE.md §4 9.4) — pela cabine, como aparelho
 * vinculado, lendo só a LISTA de conversas (nunca abre uma, para não marcar
 * como lida). Sem biblioteca não oficial: só `navegar`/`ler_pagina` na mesma
 * sessão que `ponte/cabine.mjs` já expõe.
 *
 * ## Seletores — LEIA ANTES DE MEXER
 *
 * O WhatsApp Web muda o DOM sem aviso. `PAPEL_ITEM_CONVERSA` e os dois regex
 * abaixo (`REGEX_NAO_VINCULADO`, `REGEX_CONTADOR_FINAL`) são o ÚNICO ponto
 * deste arquivo que deveria precisar de ajuste quando isso acontecer — se o
 * vigia parar de achar conversas ou de ver o QR, comece comparando a árvore
 * real (`ver_cabine`/noVNC, ou `ler_pagina_da_cabine` na mão) com o que está
 * codificado aqui, antes de mexer no resto da lógica.
 *
 * `extrairConversas` lê a árvore que `ponte/cabine.mjs` (`rotaLerPagina`)
 * já devolve: uma varredura de DOM genérica (não é API de acessibilidade do
 * Playwright — ela não existe mais nesta versão, ver o comentário lá) que
 * pega `[role]`, entre outros seletores. O item de lista do WhatsApp Web tem
 * `role="listitem"` e o `innerText` do nó inteiro concatena nome, prévia da
 * última mensagem, horário e o contador de não lidas em linhas separadas —
 * é esse texto bruto que os regex abaixo interpretam.
 */

const URL_WHATSAPP = 'https://web.whatsapp.com'
/** O papel (role) do nó de lista que representa UMA conversa na lista da esquerda. */
const PAPEL_ITEM_CONVERSA = 'listitem'
/** Textos que só aparecem quando o WhatsApp Web está pedindo para escanear o QR (aparelho não vinculado). */
const REGEX_NAO_VINCULADO =
  /escane(ar|ie)|qr\s*code|use o whatsapp no (seu )?celular|link with (your )?phone/i
/** O contador de não lidas é o último "número puro" no texto do item de lista. */
const REGEX_CONTADOR_FINAL = /(?:^|\D)(\d{1,3})\s*$/

/** A página parece pedir o QR (nunca vinculado, ou sessão expirada)? */
export function pareceNaoVinculado(pagina) {
  return REGEX_NAO_VINCULADO.test(pagina?.texto || '')
}

/**
 * Extrai `{ nome, naoLidas, previa }` de cada item de conversa na árvore.
 *
 * Exportada (e não interna) de propósito: é a função que muda primeiro
 * quando o WhatsApp mexe no DOM, e testá-la direto — sem passar pela cabine
 * de verdade — é o que permite ajustar sem depender da VPS.
 */
export function extrairConversas(pagina) {
  const arvore = Array.isArray(pagina?.arvore) ? pagina.arvore : []
  const conversas = []
  for (const no of arvore) {
    if (no?.papel !== PAPEL_ITEM_CONVERSA || !no?.nome) continue
    const partes = String(no.nome)
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    if (!partes.length) continue
    const m = String(no.nome).match(REGEX_CONTADOR_FINAL)
    const naoLidas = m ? Number(m[1]) : 0
    // A prévia é a penúltima linha quando há contador (a última é o próprio
    // número); sem contador, a segunda linha — a primeira é sempre o nome.
    const indicePrevia = partes.length > 1 ? partes.length - (m ? 2 : 1) : -1
    conversas.push({
      nome: partes[0],
      naoLidas,
      previa: indicePrevia >= 1 ? partes[indicePrevia].slice(0, 140) : ''
    })
  }
  return conversas
}

/**
 * Espera depois de navegar antes de ler a página — achado ao vivo na VPS
 * (2026-09-09, primeiro `--uma-vez` real): `cabine.mjs` navega esperando só
 * `domcontentloaded`, e o WhatsApp Web é uma SPA pesada — o HTML carrega
 * antes de o QR (ou a lista de conversas) renderizar. Sem esperar, a
 * primeira leitura depois de abrir a aba pega a página "carregando", que não
 * bate nem com `REGEX_NAO_VINCULADO` nem com nenhuma conversa — silenciosa,
 * sem novidade E sem erro, exatamente o tipo de falha que não aparece
 * sozinha num log. Só entra na espera quando ACABAMOS de navegar: com a aba
 * já aberta (o caso comum, tique após tique), a página já está estável.
 */
const ESPERA_APOS_NAVEGAR_MS = 4000

export async function observar({ estado = {}, cabine, log }) {
  const abas = await cabine.abas('listar')
  const jaAberto = (abas?.abas || []).some((a) => a?.url && a.url.includes('web.whatsapp.com'))
  if (!jaAberto) {
    await cabine.navegar(URL_WHATSAPP)
    await new Promise((resolve) => setTimeout(resolve, ESPERA_APOS_NAVEGAR_MS))
  }

  const pagina = await cabine.lerPagina()

  if (pareceNaoVinculado(pagina)) {
    const hoje = new Date().toISOString().slice(0, 10)
    // Uma novidade "não vinculado" por DIA, e para (§4 9.4) — repetir a cada
    // tique de 5 min viraria ruído puro enquanto ninguém abre o noVNC.
    if (estado.avisouNaoVinculadoEm === hoje) return { novidades: [], estado }
    log('whatsapp-nao-vinculado', {})
    return {
      novidades: [
        {
          canal: 'whatsapp',
          de: 'WhatsApp',
          titulo: 'WhatsApp não vinculado na cabine',
          resumo:
            'a cabine está pedindo o QR — vincule pelo noVNC (assumir → aba do WhatsApp Web) para o vigia funcionar',
          em: new Date().toISOString(),
          referencia: URL_WHATSAPP
        }
      ],
      estado: { ...estado, avisouNaoVinculadoEm: hoje }
    }
  }

  const conversas = extrairConversas(pagina)
  const anteriores = estado.naoLidasPorNome || {}
  const novoMapa = {}
  const novidades = []
  for (const c of conversas) {
    novoMapa[c.nome] = c.naoLidas
    const antes = anteriores[c.nome] ?? 0
    // Novidade = contador SUBIU desde o último tique — não "tem não lida",
    // que reavisaria a mesma mensagem a cada 5 minutos enquanto ninguém abre.
    if (c.naoLidas > antes) {
      novidades.push({
        canal: 'whatsapp',
        de: c.nome,
        titulo: `${c.naoLidas} não lida(s)`,
        resumo: c.previa ? `prévia: ${c.previa}` : '(sem prévia visível na lista)',
        em: new Date().toISOString(),
        referencia: c.nome
      })
    }
  }

  return {
    novidades,
    // `avisouNaoVinculadoEm` sai do estado quando volta a vincular — se
    // desvincular de novo no mesmo dia, o Jean já viu que caiu, então um novo
    // aviso no mesmo dia é informação, não ruído.
    estado: { ...estado, naoLidasPorNome: novoMapa, avisouNaoVinculadoEm: undefined }
  }
}
