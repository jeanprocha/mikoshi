/**
 * `svg`: SEMPRE como `<img src="data:image/svg+xml;base64,...">`, nunca
 * inline no DOM (item 6 do plano, §8) — um `<svg>` inline aceita `<script>`
 * e handlers `on*` dentro de si mesmo; como `<img>`, o navegador rasteriza o
 * SVG num contexto sandboxed que nunca executa script nenhum, qualquer que
 * seja o conteúdo do arquivo. Mesmo fundo xadrez de `DocImagem.tsx` (SVG
 * também costuma ter transparência).
 */
function DocSvg({ base64 }: { base64: string }): React.JSX.Element {
  return (
    <div className="mk-documento-imagem-fundo">
      <img className="mk-documento-imagem" src={`data:image/svg+xml;base64,${base64}`} alt="" />
    </div>
  )
}

export default DocSvg
