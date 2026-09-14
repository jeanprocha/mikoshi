import { useEffect, useState } from 'react'
import { useTransporte } from '../transporte/useTransporte'
import type { MikoshiRuntime } from './useMikoshiRuntime'

export type CorLinha = 'ciano' | 'cinza' | 'verde' | 'laranja' | 'vermelho' | 'dourado'

export type StatusLinha = {
  cor: CorLinha
  /** Pisca — reservado para o que precisa de atenção ou acabou de acontecer. */
  pulsante: boolean
  /** Mais grossa/brilhante, sem piscar — algo em andamento agora mesmo. */
  intenso: boolean
  rotulo: string
}

const DURACAO_FINALIZOU_MS = 2500
const DURACAO_ERRO_MS = 1800

/**
 * Esquema de cor da linha de pendência (docs/G7.7-OVERLAY.md §3, decidido
 * com o Jean em 2026-08-25): matiz = TIPO de situação, pulsar = urgência,
 * intensidade = discrição. Prioridade de empilhamento (só existe uma linha):
 * vermelho > laranja > verde-finalizou > falando > ouvindo-você > fazendo
 * algo > trabalhando > ociosa.
 *
 * G.17 §E (docs/G17-DECISOES-NA-CONVERSA.md §E, 2026-09-11): "modo trabalho"
 * DEIXOU de ser um TEMA que re-tingia de dourado os estados de baixo
 * (ociosa/fazendo algo/falando) — o teste do laboratório mostrou o Jean
 * vendo a linha amarela achando que ela pedia sua mão, quando na verdade era
 * só a arquiteta trabalhando normalmente (DESIGN.md, "A Regra do Alerta
 * Intocável"). Trabalhando agora é ciano fixo, a mesma cor de "ela está
 * viva e disponível" de sempre — dourado sobra só para o ponto da fase EM
 * CURSO na trilha (`TrilhaDeFases.tsx`/`etapas.ts`) e o LED de lembrete
 * (`PainelAvisos.tsx`), nunca mais para esta linha. Vermelho e laranja
 * continuam intocáveis, como sempre.
 *
 * Deliberadamente independente do `MaquinaDeEstados` do HUD (hud/estados.ts):
 * mesmo vocabulário de eventos, mas um consumidor diferente com prioridades
 * e durações próprias — a ilha e o orb podem evoluir sem se atropelar, e o
 * hibernar do orb (7.7.5) não leva isto junto.
 *
 * G.14 onda 3 (docs/G14-AUDITORIA.md §11): `runtime` agora é um `Pick` (e
 * opcional) — a mesa (`Mesa.tsx`) monta a MESMA faixa "ao vivo" do cabeçalho
 * do chat (App.tsx) que a Ilha monta, mas não tem microfone
 * (`useMikoshiRuntime` é exclusivo do Electron, docs/G9-CABINE.md §4 9.5).
 * Sem `runtime`, `falando`/`gravando`/`escuta` contam como `false` — a mesa
 * nunca lê "falando"/"ouvindo você" na própria linha de status, só o que os
 * outros estados (pendência, erro, trabalho) já cobrem.
 */
export function useStatusLinha(
  runtime?: Pick<MikoshiRuntime, 'falando' | 'gravando' | 'escuta'>
): StatusLinha {
  const transporte = useTransporte()
  const [pendentes, setPendentes] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const [trabalhando, setTrabalhando] = useState(false)
  const [ateErro, setAteErro] = useState(0)
  const [ateFinalizou, setAteFinalizou] = useState(0)
  const [agora, setAgora] = useState(() => Date.now())

  // Só existe um ticker enquanto uma janela de pulso passageiro (erro/
  // finalizou) está correndo — o resto dos estados não precisa de relógio.
  useEffect(() => {
    if (agora >= ateErro && agora >= ateFinalizou) return
    const id = setInterval(() => setAgora(Date.now()), 200)
    return () => clearInterval(id)
  }, [ateErro, ateFinalizou, agora])

  useEffect(() => {
    return transporte.onEvent((evt) => {
      switch (evt.kind) {
        case 'turno-iniciado':
          setOcupado(true)
          break
        case 'tool-start':
          if (evt.toolName === 'mcp__mikoshi__trabalhar_no_projeto') setTrabalhando(true)
          break
        case 'tool-request':
          setPendentes((n) => n + 1)
          break
        case 'tool-resolved':
          setPendentes((n) => Math.max(0, n - 1))
          break
        case 'turn-done':
          setOcupado(false)
          setTrabalhando(false)
          if (evt.isError) setAteErro(Date.now() + DURACAO_ERRO_MS)
          else setAteFinalizou(Date.now() + DURACAO_FINALIZOU_MS)
          break
        case 'error':
          setOcupado(false)
          setTrabalhando(false)
          setAteErro(Date.now() + DURACAO_ERRO_MS)
          break
        case 'panico':
          setOcupado(false)
          setTrabalhando(false)
          setPendentes(0)
          setAteErro(Date.now() + DURACAO_ERRO_MS)
          break
        case 'atividade':
          setTrabalhando(evt.resumo != null)
          break
      }
    })
  }, [transporte])

  const emErro = agora < ateErro
  const emFinalizou = agora < ateFinalizou

  // G.24 §3.H.2 (docs/G24-ANALISE-DE-USO-E-UX.md §3.H): a pulsação passa a
  // significar SÓ "há uma decisão sua pendente" (pergunta ou gate aberto —
  // `pendentes > 0`, abaixo). Erro e "acabou de acontecer" contavam como
  // pulsante até aqui — mas nenhum dos dois é uma decisão esperando: erro é
  // "algo deu errado" (ela já parou, não está esperando um clique seu para
  // isso) e finalizou é notícia que já passou. DESIGN.md, "uma cor = um
  // significado": antes disto a mesma pulsação servia para três coisas
  // diferentes (urgência de decisão, erro, notícia recente) — restrito para
  // não gastar a única categoria "isto interrompe o olhar" em coisa que não
  // pede o Jean.
  if (emErro) return { cor: 'vermelho', pulsante: false, intenso: true, rotulo: 'algo deu errado' }
  if (pendentes > 0)
    return { cor: 'laranja', pulsante: true, intenso: true, rotulo: 'esperando você' }
  if (emFinalizou) return { cor: 'verde', pulsante: false, intenso: false, rotulo: 'finalizou' }
  if (runtime?.falando) return { cor: 'ciano', pulsante: true, intenso: false, rotulo: 'falando' }
  if (runtime?.gravando)
    return { cor: 'ciano', pulsante: false, intenso: true, rotulo: 'ouvindo você' }
  // "fazendo algo" continua verde sempre — trabalhando ou não, não é mais
  // re-tingido (G.17 §E).
  if (ocupado) return { cor: 'verde', pulsante: false, intenso: false, rotulo: 'fazendo algo' }
  // G.17 §E: trabalhando normalmente = ciano fixo, sem pulso e sem
  // intensidade — o mesmo "ela está viva" de sempre, não um alerta.
  if (trabalhando)
    return { cor: 'ciano', pulsante: false, intenso: false, rotulo: 'trabalhando' }
  if (runtime?.escuta) return { cor: 'ciano', pulsante: false, intenso: false, rotulo: 'ouvindo' }
  return { cor: 'cinza', pulsante: false, intenso: false, rotulo: 'ociosa' }
}
