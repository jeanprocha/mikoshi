/** A extensão vira o `type` do data URL — o navegador decide sozinho a partir do cabeçalho real do arquivo, o `type` é só uma dica; qualquer erro aqui não impede a imagem de abrir. */
function mimeDaImagem(nome: string): string {
  const ext = (nome.split('.').pop() ?? '').toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'bmp':
      return 'image/bmp'
    case 'ico':
      return 'image/x-icon'
    default:
      return 'application/octet-stream'
  }
}

/**
 * `imagem`: `<img>` com data URL, ajustada à largura, fundo xadrez discreto
 * para transparência (item 6 do plano, §8) — o CSP permite `img-src 'self'
 * data:`, então um data URL do próprio conteúdo lido pela VPS é o único
 * jeito de mostrar a imagem sem criar um segundo canal de rede.
 */
function DocImagem({ base64, nome }: { base64: string; nome: string }): React.JSX.Element {
  return (
    <div className="mk-documento-imagem-fundo">
      <img
        className="mk-documento-imagem"
        src={`data:${mimeDaImagem(nome)};base64,${base64}`}
        alt={nome}
      />
    </div>
  )
}

export default DocImagem
