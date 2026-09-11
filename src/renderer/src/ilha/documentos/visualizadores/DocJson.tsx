/**
 * `json`: indentado quando parseia; senão texto (item 6 do plano, §8) — um
 * `.json` de verdade quase sempre chega minificado ou com indentação
 * inconsistente; reformatar com dois espaços é o que faz a estrutura dar
 * para ler de relance. Se não parsear (arquivo truncado pelo teto, JSON com
 * comentário/trailing comma), mostra exatamente como veio — nunca esconde o
 * conteúdo por causa de um erro de sintaxe.
 *
 * Quebra de linha SEMPRE ligada, sem opção de desligar (pedido do Jean,
 * G.13 §8 fase 2): um `.json` indentado ainda pode ter uma linha enorme —
 * uma string de 400 caracteres sem espaço (base64, URL, hash) ou um valor
 * bem aninhado — e sem quebra ela virava rolagem lateral em vez de dar para
 * ler de relance. `mk-documento-pre-quebrada` (mesma classe que
 * `DocTexto.tsx` liga por padrão agora) já é `overflow-wrap: anywhere`:
 * quebra até uma palavra sem espaço nenhum, nunca rolagem horizontal.
 */
function DocJson({ texto }: { texto: string }): React.JSX.Element {
  let formatado = texto
  try {
    formatado = JSON.stringify(JSON.parse(texto), null, 2)
  } catch {
    // Não parseia — mostra cru, como texto comum.
  }
  return <pre className="mk-documento-pre mk-documento-pre-quebrada">{formatado}</pre>
}

export default DocJson
