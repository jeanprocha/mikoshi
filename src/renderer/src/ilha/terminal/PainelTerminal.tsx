import { useEffect, useRef, useState } from 'react'
import type { ITheme } from '@xterm/xterm'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { TipoTerminal } from '../../../../shared/types'
import type { Transporte } from '../../transporte/tipo'
import { useTransporte } from '../../transporte/useTransporte'
import { useTerminais, type InfoSessaoTerminal } from './useTerminais'
import type { PedidoAssumir } from './useAssumirPedido'
import './terminal.css'

/**
 * A aba TERMINAL da dock do chat (G.13 §7, docs/G13-PALCO-NO-USO-REAL.md,
 * corrigido pelo Jean em 2026-09-11: "terminal dentro da DOCK, igual a
 * opção AVISOS — ao abrir a dock tem duas opções internas, terminal local e
 * terminal VPS"). Sem cabeçalho próprio, como `PainelAvisos.tsx`/
 * `PainelAgora.tsx` — a dock (App.tsx, fase B) já desenha a serigrafia
 * "TERMINAL" por cima; aqui só o corpo, pronto para ser plugado com uma
 * linha (`<PainelTerminal />`, sem props).
 *
 * Cada pseudo-terminal é de verdade: `@lydell/node-pty` no processo
 * principal (`src/main/terminais.ts`) + `xterm.js` aqui. As duas sessões
 * (local/vps) nascem cada uma na PRIMEIRA vez que a opção é escolhida e
 * ficam montadas para sempre depois disso — trocar de aba só troca o
 * atributo `hidden`, nunca desmonta o xterm (perder a rolagem ao alternar
 * Local↔VPS seria pior que o custo de manter os dois vivos).
 */

const OPCOES: Array<{ tipo: TipoTerminal; rotulo: string }> = [
  { tipo: 'local', rotulo: 'local' },
  { tipo: 'vps', rotulo: 'vps' }
]

/** Troca de tamanho custa uma ida de IPC (`redimensionarTerminal`) — debounce
 * curto para a transição de abrir/redimensionar a dock não virar uma rajada. */
const DEBOUNCE_REDIMENSIONAR_MS = 150

function lerVarCss(nome: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(nome).trim()
}

/** O tema do xterm nasce dos MESMOS tokens `--mk-*` do resto da ilha — nunca
 * uma paleta própria (DESIGN.md, "Uma Cor, Um Significado"). As cores ANSI
 * sem token direto (magenta) ficam num neutro discreto, de propósito: nada
 * que um `ls --color` ou um prompt colorido escrevam deveria competir com o
 * vocabulário de estado do resto do produto. */
function temaDoXterm(): ITheme {
  const cor = (nome: string, fallback: string): string => lerVarCss(nome) || fallback
  const ciano = cor('--mk-ciano', '#38c3f5')
  const cianoClaro = cor('--mk-ciano-claro', '#7df0ff')
  const fundo = cor('--mk-mostrador', '#0a0a0b')
  return {
    background: fundo,
    foreground: cor('--mk-texto', '#f4f4f5'),
    cursor: ciano,
    cursorAccent: fundo,
    selectionBackground: `${ciano}40`,
    black: cor('--mk-vazio', '#0c0c0e'),
    red: cor('--mk-vermelho', '#ff3b3b'),
    green: cor('--mk-verde', '#34d17b'),
    yellow: cor('--mk-dourado', '#f2c94c'),
    blue: cor('--mk-ciano-solido', '#0e7490'),
    magenta: '#8a7ca8',
    cyan: ciano,
    white: cor('--mk-prata', '#d4d4d8'),
    brightBlack: cor('--mk-ocioso', '#52525b'),
    brightRed: cor('--mk-vermelho', '#ff3b3b'),
    brightGreen: cor('--mk-verde', '#34d17b'),
    brightYellow: cor('--mk-dourado', '#f2c94c'),
    brightBlue: cianoClaro,
    brightMagenta: '#a996c9',
    brightCyan: cianoClaro,
    brightWhite: cor('--mk-texto', '#f4f4f5')
  }
}

/** `mk-led` sozinho ("apagado") cobre DOIS dos três estados de propósito
 * (nunca aberto e encerrado sem erro) — é a mesma leitura de "nada aqui
 * ainda"/"nada rodando" que o resto do sistema já usa para LED apagado
 * (DESIGN.md, Cinza Ocioso). O `title` do botão carrega a distinção por
 * extenso; erro é a única situação nova que ganha cor (vermelho, igual ao
 * LED de aviso tipo "erro" em PainelAvisos.tsx). */
function ledSessao(info: InfoSessaoTerminal): string {
  if (info.erro) return 'mk-led mk-led-vermelho'
  if (info.estado === 'vivo') return 'mk-led mk-led-verde'
  return 'mk-led'
}

function tituloSessao(info: InfoSessaoTerminal): string {
  if (info.erro) return `não deu para abrir: ${info.erro}`
  if (info.estado === 'vivo') return 'sessão viva'
  if (info.estado === 'encerrado') {
    return info.codigoSaida != null
      ? `sessão encerrada (código ${info.codigoSaida})`
      : 'sessão encerrada'
  }
  return 'nunca aberta'
}

/**
 * Copiar/colar (G.13 §7 fase B): `navigator.clipboard` primeiro; o fallback
 * do Electron (`transporte.lerAreaDeTransferencia`/`escreverAreaDeTransferencia`,
 * preload) só entra se ele falhar (permissão negada, contexto sem gesto do
 * usuário reconhecido — pode acontecer dentro de um `BrowserWindow`
 * `transparent`/`alwaysOnTop` como este).
 *
 * Ctrl+V, Ctrl+Shift+V e o clique direito colam por aqui, com o paste
 * nativo da textarea do xterm cancelado (ver o handler de teclas abaixo) —
 * um caminho só, para nunca colar duas vezes.
 */
async function lerAreaDeTransferencia(transporte: Transporte): Promise<string> {
  try {
    const texto = await navigator.clipboard.readText()
    if (texto) return texto
  } catch {
    // navigator.clipboard falhou — cai no fallback do Electron abaixo.
  }
  return transporte.lerAreaDeTransferencia?.() ?? ''
}

async function escreverAreaDeTransferencia(transporte: Transporte, texto: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(texto)
    return
  } catch {
    // idem — fallback do Electron.
  }
  transporte.escreverAreaDeTransferencia?.(texto)
}

type PropsSessao = {
  tipo: TipoTerminal
  ativo: boolean
  info: InfoSessaoTerminal
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — só para `tipo: 'vps'`:
   * o apelido do "assumir" que esta MONTAGEM está abrindo, se houver. Lido
   * só no mount (mesmo efeito `[]`-dep de sempre) — é a `key` de
   * `PainelTerminal` (`chaveVps`) que garante que uma montagem NOVA nasce
   * a cada "assumir" novo, mesmo com a sessão `vps` já viva/já criada.
   */
  apelidoAssumir?: string | null
}

/**
 * Uma sessão — cria o `Terminal` do xterm.js no mount (que só acontece na
 * primeira vez que `PainelTerminal` escolhe esta aba, ver `criadas` abaixo,
 * OU quando o §12 força uma montagem nova por "assumir" — ver a `key` da
 * sessão `vps` em `PainelTerminal`) e nunca desmonta enquanto o painel
 * inteiro existir; `ativo` só alterna `hidden`.
 */
function SessaoTerminalView({ tipo, ativo, info, apelidoAssumir }: PropsSessao): React.JSX.Element {
  const transporte = useTransporte()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)

  // Nasce o xterm e pede a sessão ao processo principal — uma vez só, no
  // mount deste componente.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const term = new Terminal({
      fontFamily: lerVarCss('--mk-dado') || "'Share Tech Mono', ui-monospace, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      theme: temaDoXterm()
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    // Nunca o addon de links web (docs/G13-PALCO-NO-USO-REAL.md §7): um
    // link clicado dentro do terminal não deveria navegar nada — mesmo
    // achado de segurança do visualizador da VPS, aplicado aqui de saída.
    term.open(container)
    termRef.current = term
    fitRef.current = fit

    term.onData((dados) => transporte.escreverTerminal(tipo, dados))

    // Copiar/colar (item 3c, G.13 §7 fase B) — ver o comentário grande de
    // `lerAreaDeTransferencia`/`escreverAreaDeTransferencia` acima.
    term.attachCustomKeyEventHandler((e) => {
      // xterm chama este handler no keydown E no keyup — sem o filtro, cada
      // combinação (e cada cópia) dispararia duas vezes.
      if (e.type !== 'keydown') return true
      if (!e.ctrlKey || e.altKey || e.metaKey) return true
      const tecla = e.key.toLowerCase()

      // Ctrl+Shift+C: copia sempre — a convenção de todo terminal, porque
      // Ctrl+C sozinho já é SIGINT (abaixo).
      if (e.shiftKey && tecla === 'c') {
        const selecao = term.getSelection()
        if (selecao) void escreverAreaDeTransferencia(transporte, selecao)
        return false
      }

      // Ctrl+C: com seleção, copia e LIMPA a seleção — não interrompe nada,
      // igual ao Windows Terminal. Sem seleção, segue pro shell como o
      // Ctrl+C de sempre (SIGINT).
      if (!e.shiftKey && tecla === 'c') {
        const selecao = term.getSelection()
        if (!selecao) return true
        void escreverAreaDeTransferencia(transporte, selecao)
        term.clearSelection()
        return false
      }

      // Ctrl+V e Ctrl+Shift+V: colam sempre, por aqui e só por aqui. Deixado
      // ao xterm, Ctrl+V vira o caractere ^V para o shell: o PowerShell local
      // cola mesmo assim (o PSReadLine trata ^V como colar), mas o bash da VPS
      // entende "inserir literal" e não cola nada. O `preventDefault` cancela
      // o paste nativo da textarea do xterm, senão colaria duas vezes.
      if (tecla === 'v') {
        e.preventDefault()
        void lerAreaDeTransferencia(transporte).then((texto) => {
          if (texto) term.paste(texto)
        })
        return false
      }

      return true
    })

    // Clique direito cola — convenção de terminal no Windows; este
    // componente não tem menu de contexto próprio para atrapalhar.
    function aoContextMenu(e: MouseEvent): void {
      e.preventDefault()
      void lerAreaDeTransferencia(transporte).then((texto) => {
        if (texto) term.paste(texto)
      })
    }
    container.addEventListener('contextmenu', aoContextMenu)

    // O container pode nascer com largura 0 (a dock ainda terminando a
    // transição de abrir) — mede só depois do próximo frame.
    let vivo = true
    requestAnimationFrame(() => {
      if (!vivo) return
      fit.fit()
      // G.13 §12: `apelidoAssumir` só vem preenchido quando ESTA montagem
      // nasceu de um "assumir" (a `key` do pai garante isso) — o main
      // resolve o comando de verdade a partir do registro, este componente
      // só carrega o apelido adiante.
      transporte.abrirTerminal(
        tipo,
        term.cols,
        term.rows,
        apelidoAssumir ? { assumir: apelidoAssumir } : undefined
      )
    })

    return () => {
      vivo = false
      container.removeEventListener('contextmenu', aoContextMenu)
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
    // Só no mount — `tipo`/`apelidoAssumir` são fixos pela vida deste
    // componente (a key do pai garante isso; ver o comentário de
    // `PainelTerminal` sobre `chaveVps`), e `transporte` não muda depois do
    // primeiro render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Saída e estado desta sessão — assinatura PRÓPRIA, separada da de
  // `useTerminais` (que só atualiza o LED/faixa): escreve direto no xterm
  // via ref, sem passar pelo ciclo de re-render do React a cada byte.
  useEffect(() => {
    return transporte.onEvent((evt) => {
      const term = termRef.current
      if (!term) return
      if (evt.kind === 'terminal-saida' && evt.tipo === tipo) {
        term.write(evt.dados)
      } else if (evt.kind === 'terminal-estado' && evt.tipo === tipo && evt.buffer) {
        // Rehidratação: a aba foi reaberta, ou o renderer inteiro recarregou,
        // e a sessão continuava viva no processo principal.
        term.write(evt.buffer)
      }
    })
  }, [transporte, tipo])

  // ResizeObserver + fit, com debounce curto.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const term = termRef.current
        const fit = fitRef.current
        if (!term || !fit) return
        fit.fit()
        transporte.redimensionarTerminal(tipo, term.cols, term.rows)
      }, DEBOUNCE_REDIMENSIONAR_MS)
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [transporte, tipo])

  function abrirDeNovo(): void {
    const term = termRef.current
    const fit = fitRef.current
    if (!term || !fit) return
    fit.fit()
    transporte.abrirTerminal(tipo, term.cols, term.rows)
  }

  function encerrar(): void {
    transporte.fecharTerminal(tipo)
  }

  const semErro = !info.erro

  return (
    <div className="ilha-terminal-sessao" hidden={!ativo}>
      <div
        ref={containerRef}
        className="ilha-terminal-xterm"
        style={info.erro ? { display: 'none' } : undefined}
      />
      {info.erro && (
        <div className="ilha-terminal-erro">
          <span>não deu para abrir o terminal: {info.erro}</span>
          <button className="mk-chave" onClick={abrirDeNovo}>
            tentar de novo
          </button>
        </div>
      )}
      {semErro && info.estado === 'encerrado' && (
        <div className="ilha-terminal-faixa">
          <span className="ilha-terminal-faixa-texto">
            sessão encerrada{info.codigoSaida != null ? ` (código ${info.codigoSaida})` : ''}
          </span>
          <button className="mk-chave" onClick={abrirDeNovo}>
            abrir de novo
          </button>
        </div>
      )}
      {semErro && info.estado === 'vivo' && (
        <div className="ilha-terminal-faixa">
          <span className="ilha-terminal-faixa-texto">
            {tipo === 'local' ? 'shell local' : `ssh · vps`}
          </span>
          {/* G.14 onda 1, achado #49: sem title — "encerrar" mata a sessão de
              verdade (DESIGN.md: "fechar a aba não mata a sessão; fechar a
              sessão ou o app, sim"), diferente de só fechar a aba. */}
          <button
            className="mk-chave mk-chave-perigo"
            onClick={encerrar}
            title={
              tipo === 'local'
                ? 'Encerrar o terminal local — fecha o shell de verdade, não só esta aba'
                : 'Encerrar a sessão SSH com a VPS — fecha a conexão de verdade, não só esta aba'
            }
          >
            encerrar
          </button>
        </div>
      )}
    </div>
  )
}

type PropsPainelTerminal = {
  /**
   * G.13 §12 (docs/G13-PALCO-NO-USO-REAL.md §12) — "assumir": quando vem
   * preenchido, a aba `vps` nasce (ou remonta) já retomando a sessão da
   * arquiteta. `Ilha.tsx` monta com `useAssumirPedido()`; a mesa (`Mesa.tsx`)
   * nem monta `PainelTerminal` — o terminal é só-local.
   */
  assumirPedido?: PedidoAssumir | null
}

function PainelTerminal({ assumirPedido }: PropsPainelTerminal): React.JSX.Element {
  const terminais = useTerminais()
  // G.13 §12: com um "assumir" já em mãos no PRIMEIRO render (a dock acabou
  // de abrir por causa dele — ver `App.tsx`, case 'assumir-pronto'), a aba
  // já nasce em `vps`, criada. Sem ele, o padrão de sempre: 'local' criada,
  // 'vps' só na primeira vez que o Jean clica.
  const [abaAtiva, setAbaAtiva] = useState<TipoTerminal>(assumirPedido ? 'vps' : 'local')
  const [criadas, setCriadas] = useState<TipoTerminal[]>(assumirPedido ? ['local', 'vps'] : ['local'])

  /**
   * G.13 §12 — a `key` (e o apelido) da sessão `vps` ATUAL: estado que só
   * AVANÇA quando `assumirPedido.nonce` muda de verdade, ajustado AQUI, no
   * corpo do render (o padrão que os próprios docs do React descrevem para
   * "guardar informação de renders anteriores" — nunca um `useEffect`
   * comum para isto, que só rodaria DEPOIS de uma tela sem o comando).
   * Necessário porque `SessaoTerminalView` só chama `abrirTerminal` no
   * MOUNT — se o Jean já estava com a aba TERMINAL aberta (a sessão `vps`
   * já montada) e clica "assumir" de novo, ou num projeto diferente,
   * trocar a `key` é o que força o React a desmontar aquela instância e
   * montar uma nova, que então chama `abrirTerminal` com o apelido NOVO.
   * Por que estado, e não um ref: refs não podem ser lidos/escritos
   * durante o render (regra do próprio React) — e é durante o render que
   * a `key` de `criadas.map`, abaixo, precisa do valor.
   * "Só avança": depois que `Ilha.tsx` limpa `assumirPedido` de volta para
   * `null` (pouco depois, de propósito), a condição abaixo não bate mais
   * (`assumirPedido` vira falso) e o estado fica como estava — nunca volta
   * a um valor de repouso que remontaria a sessão à toa, pelo PRÓPRIO
   * assumir que acabou de tratar.
   */
  const [chaveInfo, setChaveInfo] = useState<{ nonce: number; apelido: string | null }>(() => ({
    nonce: assumirPedido?.nonce ?? 0,
    apelido: assumirPedido?.apelido ?? null
  }))
  if (assumirPedido && assumirPedido.nonce !== chaveInfo.nonce) {
    setChaveInfo({ nonce: assumirPedido.nonce, apelido: assumirPedido.apelido })
    setAbaAtiva('vps')
    setCriadas((atual) => (atual.includes('vps') ? atual : [...atual, 'vps']))
  }
  const chaveVps = `vps-${chaveInfo.nonce}`

  function selecionar(tipo: TipoTerminal): void {
    setAbaAtiva(tipo)
    setCriadas((atual) => (atual.includes(tipo) ? atual : [...atual, tipo]))
  }

  return (
    <div className="ilha-terminal">
      <div className="ilha-terminal-opcoes">
        {OPCOES.map(({ tipo, rotulo }) => (
          <button
            key={tipo}
            className={`mk-chave ilha-terminal-opcao ${abaAtiva === tipo ? '' : 'mk-chave-fantasma'}`}
            onClick={() => selecionar(tipo)}
            title={tituloSessao(terminais[tipo])}
          >
            <span className={ledSessao(terminais[tipo])} />
            <span>{rotulo}</span>
          </button>
        ))}
      </div>

      <div className="ilha-terminal-corpo">
        {criadas.map((tipo) => (
          <SessaoTerminalView
            key={tipo === 'vps' ? chaveVps : tipo}
            tipo={tipo}
            ativo={tipo === abaAtiva}
            info={terminais[tipo]}
            apelidoAssumir={tipo === 'vps' ? chaveInfo.apelido : null}
          />
        ))}
      </div>
    </div>
  )
}

export default PainelTerminal
