import type { Aviso } from './useVitrine'
import { usePlano } from './plano/usePlano'
import { useAbrirDocumento } from './documentos/useAbrirDocumento'
import { caminhoDoPlano } from './plano/gatePorCaminho'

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
 * dourado, o tom de "trabalho acontecendo".
 */
const LED_AVISO: Record<'lembrete' | 'arquiteta' | 'vigia' | 'erro', string> = {
  lembrete: 'mk-led mk-led-laranja',
  arquiteta: 'mk-led mk-led-dourado',
  vigia: 'mk-led mk-led-dourado',
  erro: 'mk-led mk-led-vermelho'
}

/**
 * O conteúdo da aba AVISOS da dock lateral do chat — extraído do antigo
 * card AVISOS do Trilho. Sem cabeçalho próprio: a dock (App.tsx) já desenha
 * a serigrafia "AVISOS" por cima de qualquer aba selecionada; aqui só o
 * corpo. A contagem de não lidos mora no App (compara `em` com `vistoAte`),
 * não aqui — este componente só lista o que a vitrine acumulou.
 */
function PainelAvisos({ avisos }: Props): React.JSX.Element {
  const plano = usePlano()
  const abrirDocumento = useAbrirDocumento()

  return (
    <div className="flex flex-col">
      <p className="mk-pin" style={{ marginBottom: '8px' }}>
        {avisos.length > 0 ? `${avisos.length} nesta sessão` : 'nada ainda'}
      </p>
      {avisos.length === 0 && <p className="ilha-trilho-avisos-vazio">nada por enquanto</p>}
      {avisos.map((a, i) => {
        // G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9): o aviso do gate do
        // plano ganha a chave "ver o plano" — só quando o gate ainda está
        // aberto (pode já ter sido decidido por outro caminho) E tem `slug`
        // (sem ele não dá para achar a pasta do `PLAN.md`, mesma regra da
        // tecla PLANO em `LinhaDePassos.tsx`).
        const gate = a.acao === 'gate-plano' && a.apelido ? plano.gateDe(a.apelido) : undefined
        const slug = gate?.slug
        return (
          <div key={i} className="ilha-trilho-aviso">
            <span className={`${LED_AVISO[a.tipo]} ilha-trilho-aviso-led`} />
            <div className="ilha-trilho-aviso-corpo">
              <span className="ilha-trilho-aviso-texto">{a.texto}</span>
              <span className="mk-pin">
                {a.apelido ? `${a.apelido} · ${horaAviso(a.em)}` : horaAviso(a.em)}
              </span>
              {slug && (
                <button
                  className="mk-chave mk-chave-fantasma ilha-trilho-aviso-acao"
                  onClick={() => abrirDocumento(caminhoDoPlano(slug), 'PLAN.md')}
                  title="abre o PLAN.md desta atividade"
                >
                  ver o plano
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default PainelAvisos
