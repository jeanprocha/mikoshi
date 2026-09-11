import { classeDaEtapa, rotuloEtapa } from './etapas'
import { useEffect } from 'react'
import ToolCard from '../components/ToolCard'
import MiniaturaCabine from '../components/MiniaturaCabine'
import { useCabineMiniatura } from '../components/useCabineMiniatura'
import { useTransporte } from '../transporte/useTransporte'
import type { CorLinha } from './useStatusLinha'
import type { EstadoVitrine } from './useVitrine'

type Props = {
  vitrine: EstadoVitrine
  /** O rótulo do useStatusLinha — a mesma frase que o title do fio mostra. */
  rotuloStatus: string
  corStatus: CorLinha
  onAbrir: () => void
}

/** 'mcp__mikoshi__ver_a_tela' → 'ver_a_tela' — o prefixo é encanamento. */
function nomeCurto(ferramenta: string): string {
  return ferramenta.replace(/^mcp__.*?__/, '')
}

/** `CorLinha` → o modificador `.mk-led-*`. 'cinza' fica sem modificador (apagado). */
function ledDoStatus(cor: CorLinha): string {
  return cor === 'cinza' ? 'mk-led' : `mk-led mk-led-${cor}`
}

/**
 * A vitrine (docs/G11-LINHA-DE-PASSOS.md §3): o hover no fio responde "o que
 * está acontecendo e o que você precisa decidir" — leitura e decisão, zero
 * configuração. Ordem fixa, urgência primeiro: pendências → o agora →
 * cabine → atividade. Matéria de painel de máquina, não mais o vidro/pílula
 * do G7.8 — mesmo conteúdo, mesma ordem, outra pele. O ToolCard é o MESMO
 * componente do chat: aprovar aqui e aprovar lá são o mesmo gesto pela
 * mesma via (respondTool).
 */
function Vitrine({ vitrine, rotuloStatus, corStatus, onAbrir }: Props): React.JSX.Element {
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
    <div className={`mikoshi-materializar mk-painel ilha-vitrine ${temPendencia ? 'ilha-vitrine-larga' : ''}`}>
      {temPendencia && (
        <section className="ilha-vitrine-zona ilha-vitrine-zona-pendencias">
          <h2 className="mk-serigrafia ilha-vitrine-titulo-laranja">PENDÊNCIAS</h2>
          {vitrine.pendencias.map((p) => (
            <ToolCard
              key={p.request.id}
              request={p.request}
              state={p.estado}
              onRespond={(id, approved) => transporte.respondTool(id, approved)}
            />
          ))}
          {vitrine.lembrete && <p className="ilha-vitrine-lembrete">{vitrine.lembrete}</p>}
        </section>
      )}

      <section className="ilha-vitrine-zona">
        <div className="ilha-vitrine-cabecalho">
          <h2 className="mk-serigrafia">O AGORA</h2>
          <span className={ledDoStatus(corStatus)} />
        </div>
        <p className="ilha-vitrine-agora">
          {rotuloStatus}
          {vitrine.ferramenta && (
            <span className="mikoshi-mono ilha-vitrine-ferramenta">{nomeCurto(vitrine.ferramenta)}</span>
          )}
        </p>
        {(vitrine.modelo || vitrine.discreto) && (
          <p
            className="mk-pin"
            title={vitrine.motivoModelo ? `escolhido porque: ${vitrine.motivoModelo}` : undefined}
          >
            {vitrine.modelo?.replace(/^claude-/, '')}
            {vitrine.esforco && ` · ${vitrine.esforco}`}
            {vitrine.discreto && ' · discreto'}
          </p>
        )}
      </section>

      {cabine && (
        <section className="ilha-vitrine-zona">
          <h2 className="mk-serigrafia">A CABINE</h2>
          <MiniaturaCabine quadro={cabine} aoAssumir={() => transporte.assumirCabine()} />
        </section>
      )}

      {vitrine.atividade && (
        <section className="ilha-vitrine-zona">
          <h2 className="mk-serigrafia">ATIVIDADE</h2>
          <p className="mk-pin">
            [{vitrine.atividade.projeto}] {vitrine.atividade.titulo} · {rotuloEtapa(vitrine.atividade)}
          </p>
          <div className="ilha-vitrine-fases">
            {(['spec', 'plano'] as const).map((etapa) => (
              <span
                key={etapa}
                title={etapa === 'spec' ? 'SPEC' : 'plano'}
                className={`mk-tecla ilha-vitrine-fase ${classeDaEtapa(vitrine.atividade?.estado ?? '', etapa)}`}
              >
                {etapa === 'spec' ? 'S' : 'P'}
              </span>
            ))}
            {vitrine.atividade.fases.map((f) => (
              <span
                key={f.numero}
                title={`${f.numero}. ${f.nome}${f.tentativa > 1 ? ` (tentativa ${f.tentativa})` : ''}`}
                className={`mk-tecla ilha-vitrine-fase ${
                  f.estado === 'ok'
                    ? 'mk-tecla-ok'
                    : f.estado === 'em-curso'
                      ? 'mk-tecla-curso ilha-passo-pulsar'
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

      {/* G.13 §1 achado #1 / §2 item 5: `onPointerDown`, não `onClick` — o
          clique exige pressionar E soltar no MESMO elemento enquanto a
          janela troca de `focusable`/clique-através (a causa provável, do
          lado do main, é do Agente A); migalha no log para separar "o
          clique não chegou" de "o mouse saiu da zona" (achado de
          2026-09-10, entre 23:39 e 23:41: seis aberturas sem chegar ao
          palco). */}
      <button
        className="mk-chave ilha-vitrine-abrir"
        onPointerDown={() => {
          console.info('[obs] vitrine:abrir-pressionado')
          onAbrir()
        }}
      >
        abrir a Mikoshi
      </button>
    </div>
  )
}

export default Vitrine
