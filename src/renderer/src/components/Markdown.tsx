import ReactMarkdown from 'react-markdown'

/** Renderiza a resposta da Mikoshi com formatação, no visual do chat. */
function Markdown({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="text-sm leading-relaxed text-zinc-200">
      <ReactMarkdown
        components={{
          p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
          strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          ul: ({ children }) => <ul className="mb-2 ml-5 list-disc space-y-1 last:mb-0">{children}</ul>,
          ol: ({ children }) => (
            <ol className="mb-2 ml-5 list-decimal space-y-1 last:mb-0">{children}</ol>
          ),
          h1: ({ children }) => <h1 className="mb-2 text-base font-semibold text-white">{children}</h1>,
          h2: ({ children }) => <h2 className="mb-2 text-base font-semibold text-white">{children}</h2>,
          h3: ({ children }) => <h3 className="mb-1.5 font-semibold text-white">{children}</h3>,
          a: ({ children, href }) => (
            <a href={href} className="text-cyan-400 underline underline-offset-2">
              {children}
            </a>
          ),
          code: ({ className, children }) => {
            const isBlock = (className ?? '').startsWith('language-')
            if (isBlock) {
              return (
                <code className="block overflow-x-auto rounded-lg bg-zinc-950 p-2.5 font-mono text-xs text-zinc-300">
                  {children}
                </code>
              )
            }
            return (
              <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[0.85em] text-cyan-300">
                {children}
              </code>
            )
          },
          pre: ({ children }) => <pre className="mb-2 last:mb-0">{children}</pre>,
          blockquote: ({ children }) => (
            <blockquote className="mb-2 border-l-2 border-zinc-700 pl-3 text-zinc-400 last:mb-0">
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
