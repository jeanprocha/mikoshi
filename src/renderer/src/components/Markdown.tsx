import ReactMarkdown from 'react-markdown'

/**
 * Renderiza a resposta da Mikoshi — a prosa do painel de máquina (G.11 §2):
 * Rajdhani 15px/1.55 (`.mk-fala`, aplicada por quem chama este componente,
 * ver App.tsx), código em mono sobre o fundo mais escuro do sistema
 * (`--mk-mostrador`), link em ciano. Nunca mono fora de código — "Mono é
 * Dado" (DESIGN.md).
 */
function Markdown({ text }: { text: string }): React.JSX.Element {
  return (
    // Sem `font-size`/`line-height` próprios: quem envolve `<Markdown>`
    // decide o tamanho (o `.mk-fala` de 15px/1.55 da resposta no chat,
    // App.tsx; o corpo do espelho, `.ilha-espelho-corpo`, Agente A) — só a
    // cor-padrão mora aqui, para nenhum chamador esquecer de defini-la.
    <div style={{ color: 'var(--mk-texto)' }}>
      <ReactMarkdown
        components={{
          p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
          strong: ({ children }) => (
            <strong className="font-semibold" style={{ color: 'var(--mk-texto)' }}>
              {children}
            </strong>
          ),
          em: ({ children }) => <em className="italic">{children}</em>,
          ul: ({ children }) => (
            <ul className="mb-2 ml-5 list-disc space-y-1 last:mb-0">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-2 ml-5 list-decimal space-y-1 last:mb-0">{children}</ol>
          ),
          h1: ({ children }) => (
            <h1 className="mb-2 text-base font-semibold" style={{ color: 'var(--mk-texto)' }}>
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mb-2 text-base font-semibold" style={{ color: 'var(--mk-texto)' }}>
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mb-1.5 font-semibold" style={{ color: 'var(--mk-texto)' }}>
              {children}
            </h3>
          ),
          a: ({ children, href }) => (
            <a
              href={href}
              style={{ color: 'var(--mk-ciano)' }}
              className="underline underline-offset-2"
            >
              {children}
            </a>
          ),
          code: ({ className, children }) => {
            const isBlock = (className ?? '').startsWith('language-')
            const estilo = {
              fontFamily: 'var(--mk-dado)',
              background: 'var(--mk-mostrador)',
              color: 'var(--mk-prata)'
            }
            if (isBlock) {
              return (
                <code
                  className="block overflow-x-auto p-2.5 text-xs"
                  style={{ ...estilo, borderRadius: 'var(--mk-raio-mostrador)' }}
                >
                  {children}
                </code>
              )
            }
            return (
              <code
                className="px-1 py-0.5 text-[0.85em]"
                style={{
                  ...estilo,
                  borderRadius: 'var(--mk-raio-tecla)',
                  color: 'var(--mk-ciano-claro)'
                }}
              >
                {children}
              </code>
            )
          },
          pre: ({ children }) => <pre className="mb-2 last:mb-0">{children}</pre>,
          blockquote: ({ children }) => (
            <blockquote
              className="mb-2 pl-3 last:mb-0"
              style={{ borderLeft: '2px solid var(--mk-tecla-borda)', color: 'var(--mk-discreto)' }}
            >
              {children}
            </blockquote>
          )
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}

export default Markdown
