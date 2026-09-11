/**
 * `json`: indentado quando parseia; senão texto (item 6 do plano, §8) — um
 * `.json` de verdade quase sempre chega minificado ou com indentação
 * inconsistente; reformatar com dois espaços é o que faz a estrutura dar
 * para ler de relance. Se não parsear (arquivo truncado pelo teto, JSON com
 * comentário/trailing comma), mostra exatamente como veio — nunca esconde o
 * conteúdo por causa de um erro de sintaxe.
 */
function DocJson({ texto }: { texto: string }): React.JSX.Element {
  let formatado = texto
  try {
    formatado = JSON.stringify(JSON.parse(texto), null, 2)
  } catch {
    // Não parseia — mostra cru, como texto comum.
  }
  return <pre className="mk-documento-pre">{formatado}</pre>
}

export default DocJson
