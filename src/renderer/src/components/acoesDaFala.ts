/**
 * G.20 §3 (docs/G20-AJUSTES-DE-INTERFACE.md §3) — a chave "responder" da
 * fala dela guarda um TRECHO do texto, não o markdown inteiro: o que a
 * ficha `↩ respondendo: «trecho»` mostra acima do campo, o que a bolha do
 * Jean cita depois de enviado, e o que viaja como `respostaA.trecho` no
 * pedido (o main monta o marcador que o modelo lê a partir dele). Função
 * pura — sem DOM, sem React — para poder rodar tanto no clique quanto, um
 * dia, num teste de renderer puro (molde: `scripts/testar-vitrine.mjs`; não
 * criado agora porque registrar o script em `package.json` é território de
 * outro agente nesta rodada — ver o relatório do G.20 §3).
 */
export function trechoParaResposta(markdown: string): string {
  let texto = markdown

  // Cercas de código (```…```) — vira só o texto de dentro, sem as crases.
  texto = texto.replace(/```[^\n`]*\n?([\s\S]*?)```/g, '$1')

  // Código inline (`código`) — PROTEGIDO antes do resto: o conteúdo de um
  // identificador (`pedidos.cliente_id`) não é ênfase, e a etapa de baixo
  // (`*`/`_`) não pode confundir um `_` de nome de coluna com itálico e
  // comer ele (achado da própria captura deste item, `capturar-g20c.cjs`:
  // sem isto, "cliente_id" virava "clienteid" no trecho). O marcador
  // (`@@CODE0@@`) é só ASCII de propósito — nada de caractere de controle
  // dentro da regex (eslint `no-control-regex`).
  const codigos: string[] = []
  texto = texto.replace(/`([^`]+)`/g, (_m, cod: string) => {
    codigos.push(cod)
    return `@@CODE${codigos.length - 1}@@`
  })

  // Links (e imagens) markdown: `[texto](url)`/`![alt](url)` → só o
  // texto/alt — a URL não ajuda a Mikoshi a lembrar QUAL fala é essa.
  texto = texto.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')

  // Títulos (`#`…`######` no início da linha).
  texto = texto.replace(/^#{1,6}\s+/gm, '')

  // Ênfase/negrito (`*`, `**`, `_`, `__`) — só fora do código protegido acima.
  texto = texto.replace(/[*_]{1,3}/g, '')

  // Marcador de lista no início da linha (`- `/`* `/`1. `) — sobra só o item.
  texto = texto.replace(/^\s*(?:[-*]|\d+\.)\s+/gm, '')

  // Devolve o código protegido, sem crase e sem ter passado pela ênfase acima.
  texto = texto.replace(/@@CODE(\d+)@@/g, (_m, i: string) => codigos[Number(i)] ?? '')

  // Quebras de linha e espaços repetidos → um espaço só: o trecho é UMA
  // linha, nunca reproduz a formatação original.
  texto = texto.replace(/\s+/g, ' ').trim()

  if (texto.length <= 200) return texto
  return `${texto.slice(0, 200).trimEnd()}…`
}
