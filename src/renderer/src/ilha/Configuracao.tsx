import { useEffect, useState } from 'react'
import SeletorMicrofone from '../components/SeletorMicrofone'
import { IconeEscuta, IconeMudo, IconeSom } from '../components/Icones'
import { useTransporte } from '../transporte/useTransporte'
import type { MikoshiRuntime } from './useMikoshiRuntime'
import type { ModeloPreferido, Preferencias } from '../../../shared/types'

type Props = {
  runtime: MikoshiRuntime
}

const MODELOS: Array<{ valor: ModeloPreferido; rotulo: string }> = [
  { valor: 'auto', rotulo: 'automático' },
  { valor: 'haiku', rotulo: 'haiku' },
  { valor: 'sonnet', rotulo: 'sonnet' },
  { valor: 'opus', rotulo: 'opus' }
]

const TRAVADOS_PADRAO = { modelo: false, especulacao: false, backchannel: false }

/**
 * G.19 (docs/G19-ASSUNTOS.md §3.3) — os três campos numéricos gravam por
 * `definirPreferencias` a cada tecla; o main clampa de novo do lado dele
 * (§2.7), mas sem clamp AQUI um valor fora da faixa ficaria pisando na tela
 * até o evento `preferencias` voltar corrigido — feio e, num campo vazio
 * (`Number('')` é `0`), grava o mínimo em vez de nada.
 */
function clampInteiro(valor: number, min: number, max: number): number {
  if (Number.isNaN(valor)) return min
  return Math.min(max, Math.max(min, Math.round(valor)))
}

/**
 * O corpo da aba CONFIGURAÇÃO da dock lateral do chat (G.14 onda 3,
 * docs/G14-REVISAO-DO-FRONTEND.md §2 item 7; docs/G14-AUDITORIA.md §11): a
 * fusão do que morava em `PainelAgora.tsx` (ouvindo/voz — o que era
 * ESTADO+ação saiu para o cabeçalho, ver `App.tsx`/`faixaAoVivo.ts`) com o
 * que morava no painel lateral `Ajustes.tsx` (microfone, sistema), mais a
 * seção nova CONVERSA (§11c): as três chaves que só existiam como env var
 * (`MIKOSHI_MODEL`/`MIKOSHI_ESPECULACAO`/`MIKOSHI_BACKCHANNEL`) ganham
 * controle aqui.
 *
 * Só a Ilha monta esta aba (`runtime` obrigatório) — a mesa não tem
 * microfone (docs/G9-CABINE.md §4 9.5) e hoje não recebe `dock` nenhum do
 * `App.tsx` (só a faixa "ao vivo" do cabeçalho, que É comum às duas — ver
 * `Mesa.tsx`).
 */
function Configuracao({ runtime }: Props): React.JSX.Element {
  const transporte = useTransporte()
  const [autostart, setAutostart] = useState(false)
  const [percebendoContexto, setPercebendoContexto] = useState(true)
  const [preferencias, setPreferencias] = useState<Preferencias | null>(null)
  const [travados, setTravados] = useState(TRAVADOS_PADRAO)

  useEffect(() => {
    void runtime.prepararSeletor()
  }, [runtime])

  useEffect(() => {
    const unsubscribe = transporte.onEvent((evt) => {
      if (evt.kind === 'autostart') setAutostart(evt.ligado)
      else if (evt.kind === 'contexto-percebendo') setPercebendoContexto(evt.ligado)
      else if (evt.kind === 'preferencias') {
        setPreferencias(evt.preferencias)
        setTravados(evt.travados)
      }
    })
    transporte.pedirAutostart()
    transporte.pedirContexto()
    transporte.pedirPreferencias()
    return unsubscribe
  }, [transporte])

  return (
    <div className="mikoshi-materializar">
      <section className="ilha-config-secao">
        <h3 className="mk-serigrafia">ESCUTA</h3>
        <div className="ilha-config-chaves">
          <button
            onClick={() => void runtime.alternarEscuta()}
            // G.14 §7 — escuta depois do reload: marcada só quando a
            // PREFERÊNCIA e o `Gravador` de verdade batem — antes bastava a
            // preferência (`localStorage`), e um reload que deixasse a
            // escuta contínua desligada de verdade (regressão de hoje) ainda
            // mostrava a chave ligada.
            className={`mk-chave flex items-center gap-1.5 ${runtime.escuta && runtime.escutaAtiva ? '' : 'mk-chave-fantasma'}`}
            title={
              runtime.escuta && runtime.escutaAtiva
                ? 'Escuta contínua ligada: ela acorda ao ouvir "Mikoshi". Clique para desligar.'
                : runtime.escuta
                  ? 'Escuta contínua pedida, mas a voz ainda não respondeu — liga sozinha assim que ela ficar pronta.'
                  : 'Ligar a escuta contínua: ela acorda ao ouvir "Mikoshi".'
            }
          >
            <span
              className={runtime.escuta && runtime.escutaAtiva ? 'mk-led mk-led-verde' : 'mk-led'}
            />
            <IconeEscuta />
            <span>ouvindo (escuta contínua)</span>
          </button>
          {/* G.14 §7: fora do botão (não dentro) — `.ilha-config-chaves` já
              tem `flex-wrap: wrap`, então este pin cai para a linha de baixo
              sozinho em vez de alargar a chave e arriscar rolagem horizontal
              no painel (G.11 §DESIGN). */}
          {runtime.escuta && !runtime.escutaAtiva && (
            <span className="mk-pin">esperando a voz…</span>
          )}

          <button
            onClick={runtime.alternarMudo}
            className={`mk-chave flex items-center gap-1.5 ${runtime.mudo ? 'mk-chave-fantasma' : ''}`}
            title={
              runtime.mudo
                ? 'Voz silenciada. Clique para ativar.'
                : 'Voz ativa. Clique para silenciar.'
            }
          >
            <span className={runtime.mudo ? 'mk-led' : 'mk-led mk-led-verde'} />
            {runtime.mudo ? <IconeMudo /> : <IconeSom />}
            <span>voz{runtime.mudo ? ' (muda)' : ''}</span>
          </button>
        </div>
        {/* G.20 §4, decisão do Jean (docs/G20-AJUSTES-DE-INTERFACE.md §4):
            "tire o push-to-talk do Ctrl+Espaço de vez, eu não uso essa
            função, mas ela pode ser algo na aba de configuração" — o atalho
            global (globalShortcut, `src/main/index.ts`,
            `CommandOrControl+Space`) continua existindo, mas agora manda
            `atalho-ctrl-espaco` e é a PREFERÊNCIA abaixo que decide o que
            ele faz: abrir o menu de comandos do `/` (padrão) ou o
            push-to-talk de antes. Push-to-talk em si continua sem ser uma
            chave — é um gesto de teclado — mas deixou de ter um atalho fixo
            único: a chave "falar" do rodapé do chat sempre funciona, com ou
            sem o atalho. */}
        <p className="ilha-config-texto">
          Ctrl+Espaço faz o que você escolher abaixo, em qualquer lugar do Windows; a chave
          &quot;falar&quot; no rodapé do chat sempre funciona como push-to-talk, com ou sem o
          atalho.
        </p>
        <div className="ilha-config-campo">
          <span className="mk-pin">Ctrl+Espaço</span>
          <select
            className="ilha-config-select"
            value={preferencias?.atalhoCtrlEspaco ?? 'comandos'}
            title="O que o atalho global Ctrl+Espaço faz, em qualquer lugar do Windows."
            onChange={(e) =>
              transporte.definirPreferencias({
                atalhoCtrlEspaco: e.target.value as 'comandos' | 'falar'
              })
            }
          >
            <option value="comandos">abre o menu de comandos</option>
            <option value="falar">falar (push-to-talk)</option>
          </select>
        </div>
      </section>

      <section className="ilha-config-secao">
        <h3 className="mk-serigrafia">MICROFONE</h3>
        <SeletorMicrofone
          atual={runtime.micAtivo}
          nivel={runtime.nivel}
          processamento={runtime.processamento}
          onEscolher={(id) => void runtime.escolherMicrofone(id)}
          onAlternarProcessamento={(v) => void runtime.alternarProcessamento(v)}
        />
      </section>

      <section className="ilha-config-secao">
        <h3 className="mk-serigrafia">SISTEMA</h3>
        <label
          title="Abrir a Mikoshi sozinha quando o Windows ligar. Desligado por padrão — só muda se você marcar."
          className="ilha-config-opcao"
        >
          <input
            type="checkbox"
            checked={autostart}
            onChange={(e) => transporte.definirAutostart(e.target.checked)}
          />
          iniciar com o Windows
        </label>
        <label
          title="Ela percebe janela em foco, o que está tocando e se você está em reunião — entra no turno sem virar ferramenta. Desligar não apaga nada, só congela o que ela já sabia."
          className="ilha-config-opcao"
        >
          <input
            type="checkbox"
            checked={percebendoContexto}
            onChange={(e) => transporte.definirContexto(e.target.checked)}
          />
          ela percebe o PC
        </label>
      </section>

      {/* CONVERSA (G.14 onda 3, docs/G14-AUDITORIA.md §11c): só desenha
          depois que a resposta a `pedirPreferencias` chega — sem isto o
          `<select>` nasceria mostrando 'auto' por um instante mesmo quando o
          arquivo grava outro modelo (pisca errado antes de corrigir). */}
      {preferencias && (
        <>
          <section className="ilha-config-secao">
            <h3 className="mk-serigrafia">CONVERSA</h3>
            <div className="ilha-config-campo">
              <span className="mk-pin">modelo</span>
              <select
                className="ilha-config-select"
                value={preferencias.modelo}
                disabled={travados.modelo}
                title={
                  travados.modelo
                    ? 'Travado pela variável de ambiente MIKOSHI_MODEL — mude-a (ou remova) para liberar este controle.'
                    : 'automático: o roteador escolhe por turno, pela complexidade do pedido. Um modelo fixo vale a partir da PRÓXIMA mensagem.'
                }
                onChange={(e) =>
                  transporte.definirPreferencias({ modelo: e.target.value as ModeloPreferido })
                }
              >
                {MODELOS.map((m) => (
                  <option key={m.valor} value={m.valor}>
                    {m.rotulo}
                  </option>
                ))}
              </select>
            </div>
            {/* G.24 §3.E (docs/G24-ANALISE-DE-USO-E-UX.md §3.E, "o filtro de
                fala da Arquiteta"): mesmo molde do seletor de Ctrl+Espaço,
                acima — a preferência decide o que `FluxoBruto.tsx` mostra
                como chat dela (`linhaDoTempo/*`); o espelho (aba "ver
                tudo") continua recebendo os quatro tipos sempre, ela só
                escolhe o que fica em vista sem clicar. */}
            <div className="ilha-config-campo">
              <span className="mk-pin">Arquiteta no chat</span>
              <select
                className="ilha-config-select"
                value={preferencias.arquitetaNoChat}
                title="O que dela aparece no chat da atividade — narração ('vou olhar X', 'agora insiro Y') é a maioria e some por padrão; a linha do tempo continua com tudo."
                onChange={(e) =>
                  transporte.definirPreferencias({
                    arquitetaNoChat: e.target.value as 'marcos' | 'tudo'
                  })
                }
              >
                <option value="marcos">só marcos</option>
                <option value="tudo">tudo</option>
              </select>
            </div>
            <label
              className="ilha-config-opcao"
              title={
                travados.especulacao
                  ? 'Travado pela variável de ambiente MIKOSHI_ESPECULACAO.'
                  : 'Ela começa a pensar assim que a sua frase falada já parece completa, em vez de esperar a confirmação de silêncio — resposta mais rápida, às vezes descartada se você continuar falando.'
              }
            >
              <input
                type="checkbox"
                checked={preferencias.especulacao}
                disabled={travados.especulacao}
                onChange={(e) => transporte.definirPreferencias({ especulacao: e.target.checked })}
              />
              responder antes de eu terminar de falar
            </label>
            <label
              className="ilha-config-opcao"
              title={
                travados.backchannel
                  ? 'Travado pela variável de ambiente MIKOSHI_BACKCHANNEL.'
                  : 'Um "hum"/"sei" curto enquanto você ainda fala uma frase longa — só um sinal de que ela está ouvindo, nunca uma resposta de verdade.'
              }
            >
              <input
                type="checkbox"
                checked={preferencias.backchannel}
                disabled={travados.backchannel}
                onChange={(e) => transporte.definirPreferencias({ backchannel: e.target.checked })}
              />
              confirmações curtas enquanto eu falo
            </label>
          </section>

          {/* ASSUNTOS (G.19, docs/G19-ASSUNTOS.md §3.3): os três números que
            regem a barra ASSUNTOS à esquerda do chat (§2.7 — mesmo objeto
            `Preferencias`, por isso mora no mesmo bloco `preferencias &&`
            de CONVERSA, sem pedir nada novo ao transporte). Nenhum é
            travado por env — não existe variável de ambiente para eles. */}
          <section className="ilha-config-secao">
            <h3 className="mk-serigrafia">ASSUNTOS</h3>
            <div className="ilha-config-campo">
              <span className="mk-pin">assuntos abertos ao mesmo tempo</span>
              <input
                type="number"
                className="ilha-config-select"
                style={{ width: '52px' }}
                min={1}
                max={5}
                step={1}
                value={preferencias.assuntosAbertosMax}
                title="Quantos assuntos ela mantém carregados no contexto da conversa ao mesmo tempo (1–5; padrão 3). Passou desse teto, o mais parado é fechado para abrir espaço."
                onChange={(e) =>
                  transporte.definirPreferencias({
                    assuntosAbertosMax: clampInteiro(e.target.valueAsNumber, 1, 5)
                  })
                }
              />
            </div>
            <div className="ilha-config-campo">
              <span className="mk-pin">fecha um assunto depois de (min) sem fala</span>
              <input
                type="number"
                className="ilha-config-select"
                style={{ width: '52px' }}
                min={2}
                max={120}
                step={1}
                value={preferencias.assuntoOciosoMin}
                title="Minutos sem nenhuma fala sobre um assunto até ela fechá-lo sozinha, escrevendo o resumo (2–120; padrão 10)."
                onChange={(e) =>
                  transporte.definirPreferencias({
                    assuntoOciosoMin: clampInteiro(e.target.valueAsNumber, 2, 120)
                  })
                }
              />
            </div>
            <div className="ilha-config-campo">
              <span className="mk-pin">mostra na lista os assuntos dos últimos (dias)</span>
              <input
                type="number"
                className="ilha-config-select"
                style={{ width: '52px' }}
                min={1}
                max={60}
                step={1}
                value={preferencias.assuntosRecentesDias}
                title="Quantos dias um assunto tocado continua aparecendo na barra à esquerda do chat (1–60; padrão 7). Passado esse prazo ele só some da lista — continua existindo na categoria."
                onChange={(e) =>
                  transporte.definirPreferencias({
                    assuntosRecentesDias: clampInteiro(e.target.valueAsNumber, 1, 60)
                  })
                }
              />
            </div>
          </section>
        </>
      )}
    </div>
  )
}

export default Configuracao
