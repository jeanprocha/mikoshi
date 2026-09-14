import { useContext } from 'react'
import type { Aviso } from './useVitrine'
import { ContextoFocoChat } from './perguntas/contextoFocoChat'

type Props = {
  avisos: Aviso[]
}

function hora(em: number): string {
  const d = new Date(em)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** `em` recente (< 60s) mostra "agora" — a hora exata só importa depois disso. */
function horaAviso(em: number): string {
  return Date.now() - em < 60_000 ? 'agora' : hora(em)
}

/**
 * Erro pede vermelho (é o único dono da cor); lembrete pede laranja — é a
 * categoria que quer a atenção do Jean, a mesma cor de PENDÊNCIAS; arquiteta
 * e vigia (ela contando o que está fazendo, não pedindo nada) ficam em
 * dourado, o tom de "trabalho acontecendo". `volta` (G.24 §2.5/A2 — o relato
 * do que aconteceu enquanto o Jean estava ausente) é de propósito a única
 * SEM cor: `.mk-led` sozinho já é o cinza-discreto apagado (o estado "off"
 * do LED, ver main.css) — nenhuma novidade dela pede o brilho que os outros
 * quatro pedem.
 */
const LED_AVISO: Record<'lembrete' | 'arquiteta' | 'vigia' | 'erro' | 'volta', string> = {
  lembrete: 'mk-led mk-led-laranja',
  arquiteta: 'mk-led mk-led-dourado',
  vigia: 'mk-led mk-led-dourado',
  erro: 'mk-led mk-led-vermelho',
  volta: 'mk-led'
}

/**
 * O conteúdo da aba AVISOS da dock lateral do chat — extraído do antigo
 * card AVISOS do Trilho. Sem cabeçalho próprio: a dock (App.tsx) já desenha
 * a serigrafia "AVISOS" por cima de qualquer aba selecionada; aqui só o
 * corpo. A contagem de não lidos mora no App (compara `em` com `vistoAte`),
 * não aqui — este componente só lista o que a vitrine acumulou.
 *
 * G.17 §A (docs/G17-DECISOES-NA-CONVERSA.md §A): a chave antiga "ver o
 * plano" virou `abrir`, genérica — em vez de abrir o `PLAN.md` direto
 * daqui, ela pede para `App.tsx` (via `ContextoFocoChat`) rolar até o
 * cartão de decisão correspondente no chat e destacá-lo por 1s (o "ver o
 * plano" de verdade mora DENTRO do cartão do gate agora, `CartaoDecisao.tsx`).
 * Este painel não precisa mais saber nada de gates/perguntas para isso — só
 * do `tipo`/`apelido` que o próprio aviso já carrega.
 */
function PainelAvisos({ avisos }: Props): React.JSX.Element {
  const focarNoChat = useContext(ContextoFocoChat)

  return (
    <div className="flex flex-col">
      <p className="mk-pin" style={{ marginBottom: '8px' }}>
        {avisos.length > 0 ? `${avisos.length} nesta sessão` : 'nada ainda'}
      </p>
      {avisos.length === 0 && <p className="ilha-trilho-avisos-vazio">nada por enquanto</p>}
      {avisos.map((a, i) => (
        <div key={i} className="ilha-trilho-aviso">
          <span className={`${LED_AVISO[a.tipo]} ilha-trilho-aviso-led`} />
          <div className="ilha-trilho-aviso-corpo">
            {/* Nada de texto longo (G.17 §A) — se ainda vier de um evento
                antigo, trunca a 2 linhas em vez de esticar a dock. */}
            <span className="ilha-trilho-aviso-texto mk-clamp-2">{a.texto}</span>
            <span className="mk-pin">
              {a.apelido ? `${a.apelido} · ${horaAviso(a.em)}` : horaAviso(a.em)}
            </span>
            {a.acao && focarNoChat && (
              <button
                className="mk-chave mk-chave-fantasma ilha-trilho-aviso-acao"
                onClick={() => {
                  const acao = a.acao
                  if (!acao) return
                  focarNoChat(
                    acao === 'concluida' ? { tipo: 'concluida' } : { tipo: acao, apelido: a.apelido ?? '' }
                  )
                }}
                title={
                  a.acao === 'concluida'
                    // G.24 §3.C (docs/G24-ANALISE-DE-USO-E-UX.md §3.C): o
                    // boletim de quatro linhas mora no nó `concluida` da
                    // LINHA DO TEMPO da atividade (linhaDoTempo/LinhaDoTempo.tsx)
                    // — rolar até lá é território combinado de Ilha.tsx/
                    // Mesa.tsx (fora do alcance deste painel), então por
                    // enquanto a chave só fecha a dock, como já fazia.
                    ? 'fecha esta dock — o boletim está na Linha do Tempo desta atividade'
                    : 'rola até o cartão de decisão, no chat'
                }
              >
                abrir
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

export default PainelAvisos
