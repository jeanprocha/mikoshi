import Markdown from '../../../components/Markdown'

/**
 * `markdown`: o mesmo desenho das respostas dela (item 6 do plano, §8) —
 * `Markdown.tsx` reaproveitado tal e qual, numa coluna legível (`max-w-3xl`,
 * a mesma régua do resto do chat, DESIGN.md "Layout"). "Sem carregar imagens
 * remotas" já é garantido pelo CSP do app inteiro (`img-src 'self' data:`,
 * `src/renderer/index.html`) — um `![](https://...)` no markdown baixado da
 * VPS simplesmente não carrega, sem precisar de tratamento extra aqui.
 */
function DocMarkdown({ texto }: { texto: string }): React.JSX.Element {
  return (
    <div className="mk-documento-prosa">
      <Markdown text={texto} />
    </div>
  )
}

export default DocMarkdown
