import type { QuadroCabine } from './useCabineMiniatura'

type Props = {
  quadro: QuadroCabine | null
  /**
   * Só a vitrine passa isto — "assumir a cabine" abre o noVNC por túnel SSH
   * do PC do Jean (docs/G9-CABINE.md §4 9.3). A mesa não: o túnel é sempre o
   * do PC dele, nunca o do navegador de onde a mesa é servida, então ali
   * este componente mostra um texto explicando onde assumir de verdade.
   */
  aoAssumir?: () => void
}

/** `https://mail.google.com/mail/u/0/#inbox` → `mail.google.com/mail/u/0/#inbox` — encurtado o bastante para caber em 320px. */
function urlEncurtada(url: string): string {
  try {
    const u = new URL(url)
    return u.hostname + (u.pathname !== '/' ? u.pathname : '')
  } catch {
    return url
  }
}

/**
 * A miniatura ao vivo da cabine (docs/G9-CABINE.md §4 9.3) — reaproveitada
 * pela vitrine (`Vitrine.tsx`) e pelo painel esquerdo da mesa (`Mesa.tsx`):
 * um componente só, um lugar só que sabe desenhar um quadro (§0.3.2). O
 * pulso na borda a cada quadro novo é a regra do DESIGN.md ("se algo se
 * move é porque está dizendo algo") — aqui o movimento diz "isto está ao
 * vivo agora", não decoração.
 *
 * Sem quadro (antes do primeiro, ou depois de `ausente: true`), não
 * desenha nada — é o próprio `useCabineMiniatura` que decide quando a seção
 * "A CABINE" existe.
 */
function MiniaturaCabine({ quadro, aoAssumir }: Props): React.JSX.Element | null {
  if (!quadro) return null

  const imagem = (
    <img
      className="cabine-miniatura-img"
      src={`data:image/jpeg;base64,${quadro.jpegBase64}`}
      width={quadro.largura}
      height={quadro.altura}
      alt={quadro.titulo || 'a cabine'}
    />
  )

  return (
    <div className="cabine-miniatura">
      {aoAssumir ? (
        <button
          type="button"
          className="cabine-miniatura-moldura cabine-miniatura-clicavel"
          onClick={aoAssumir}
          title="assumir a cabine"
        >
          {imagem}
          {/* `key` no quadro força o React a remontar este span a cada
              quadro novo — é o que reinicia a animação CSS do pulso
              (uma animação já concluída não reinicia sozinha ao receber
              a mesma classe de novo). */}
          <span key={quadro.em} className="cabine-miniatura-pulso" aria-hidden="true" />
        </button>
      ) : (
        <div className="cabine-miniatura-moldura">
          {imagem}
          <span key={quadro.em} className="cabine-miniatura-pulso" aria-hidden="true" />
        </div>
      )}
      <p className="mikoshi-mono cabine-miniatura-rotulo" title={quadro.url}>
        {quadro.titulo || '(sem título)'} · {urlEncurtada(quadro.url)}
      </p>
      {!aoAssumir && <p className="mikoshi-mono cabine-miniatura-assumir">assumir pelo PC</p>}
    </div>
  )
}

export default MiniaturaCabine
