import { useEffect } from 'react'
import ToolCard from '../components/ToolCard'
import MiniaturaCabine from '../components/MiniaturaCabine'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import { useTransporte } from '../transporte/useTransporte'
import type { EstadoVitrine } from './useVitrine'

type Props = {
  vitrine: EstadoVitrine
  /** O rótulo do useStatusLinha — a mesma frase que o title do fio mostra. */
  rotuloStatus: string
  onAbrir: () => void
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — o prefixo é encanamento. */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

/**
 * A vitrine (docs/G7.8-PALCO.md §6): o hover no fio responde "o que está
 * acontecendo e o que você precisa decidir" — leitura e decisão, zero
 * configuração. Ordem fixa, urgência primeiro: pendências → o agora →
 * atividade. O ToolCard é o MESMO componente do chat: aprovar aqui e
 * aprovar lá são o mesmo gesto pela mesma via (respondTool).
 */
function Vitrine({ vitrine, rotuloStatus, onAbrir }: Props): React.JSX.Element {
  const transporte = useTransporte()
  const cabine = useCabineMiniatura()
  const temPendencia = vitrine.pendencias.length > 0 || vitrine.lembrete != null

  // A vitrine só existe montada enquanto o Jean está com o mouse em cima
  // (`Ilha.tsx` desmonta ao sair do hover) — então mount/unmount JÁ É o par
  // certo de "abriu"/"fechou" que docs/G9-CABINE.md §4 9.3 pede para o canal
  // `cabine:observar`. Sem consumidor, `MiniaturaCabineService` não gasta
  // um SSH sequer.
  useEffect(() => {
    transporte.observarCabine(true)
    return () => transporte.observarCabine(false)
  }, [transporte])

  return (
    <div
      className={`mikoshi-materializar ilha-vitrine ${
        vitrine.pendencias.length > 0 ? 'ilha-vitrine-larga' : ''
      }`}
    >
      {temPendencia && (
        <section className="ilha-vitrine-zona">
          <h2 className="ilha-vitrine-titulo">PENDÊNCIAS</h2>
          {vitrine.pendencias.map((p) => (
            <ToolCard
              key={p.request.id}
              request={p.request}
              state={p.estado}
              onRespond={(id, approved) => transporte.respondTool(id, approved)}
            />
          ))}
          {vitrine.lembrete && <p className="ilha-vitrine-lembrete">⏰ {vitrine.lembrete}</p>}
        </section>
      )}

      <section className="ilha-vitrine-zona">
        <h2 className="ilha-vitrine-titulo">O AGORA</h2>
        <p className="ilha-vitrine-agora">
          {rotuloStatus}
          {vitrine.ferramenta && (
            <span className="mikoshi-mono ilha-vitrine-ferramenta">
              ⚙ {nomeCurto(vitrine.ferramenta)}
            </span>
          )}
        </p>
        {(vitrine.modelo || vitrine.discreto) && (
          <p
            className="mikoshi-mono ilha-vitrine-dado"
            title={vitrine.motivoModelo ? `escolhido porque: ${vitrine.motivoModelo}` : undefined}
          >
            {vitrine.modelo?.replace(/^claude-/, '')}
            {vitrine.discreto && ' · discreto'}
          </p>
        )}
      </section>

      {cabine && (
        <section className="ilha-vitrine-zona">
          <h2 className="ilha-vitrine-titulo">A CABINE</h2>
          <MiniaturaCabine quadro={cabine} aoAssumir={() => transporte.assumirCabine()} />
        </section>
      )}

      {vitrine.atividade && (
        <section className="ilha-vitrine-zona">
          <h2 className="ilha-vitrine-titulo">ATIVIDADE</h2>
          <p className="mikoshi-mono ilha-vitrine-dado">
            [{vitrine.atividade.projeto}] {vitrine.atividade.titulo} · {vitrine.atividade.estado}
          </p>
          <div className="ilha-vitrine-fases">
            {vitrine.atividade.fases.map((f) => (
              <span
                key={f.numero}
                title={`${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`}
                className={`mikoshi-mono ilha-fase ${
                  f.estado === 'ok'
                    ? 'ilha-fase-ok'
                    : f.estado === 'em-curso'
                      ? 'ilha-fase-curso'
                      : ''
                }`}
              >
                {f.numero}
                {f.tentativa > 1 ? `·v${f.tentativa}` : ''}
              </span>
            ))}
          </div>
        </section>
      )}

      <button className="ilha-vitrine-abrir" onClick={onAbrir}>
        abrir a Mikoshi
      </button>
    </div>
  )
}

export default Vitrine
