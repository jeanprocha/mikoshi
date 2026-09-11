import { useEffect } from 'react'
import type { SVGProps } from 'react'
import type { EntradaVps } from '../../../../shared/types'
import { RAIZ_VPS, useVps } from './useVps'
import { dataCurta, tamanhoLegivel } from './formato'
import { useAbrirDocumento } from '../documentos/useAbrirDocumento'

/** Mesmo molde de `components/Icones.tsx` (16×16, traço 1.5, `currentColor`, sem preenchimento) — local porque este arquivo é do Agente D e `Icones.tsx` não é (G.13, ver o combinado do trabalho). */
function Svg({
  children,
  ...props
}: SVGProps<SVGSVGElement> & { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  )
}

function IconePasta(props: SVGProps<SVGSVGElement>): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M1.8 4.2c0-.7.6-1.3 1.3-1.3h2.6l1.2 1.4h5.2c.7 0 1.3.6 1.3 1.3v6.1c0 .7-.6 1.3-1.3 1.3H3.1c-.7 0-1.3-.6-1.3-1.3z" />
    </Svg>
  )
}

function IconeArquivo(props: SVGProps<SVGSVGElement>): React.JSX.Element {
  return (
    <Svg {...props}>
      <path d="M4 1.8h5.2L12.2 5v8.5a.7.7 0 0 1-.7.7H4a.7.7 0 0 1-.7-.7V2.5c0-.4.3-.7.7-.7Z" />
      <path d="M9.2 1.8V5h3" />
    </Svg>
  )
}

type ItemLista = { entrada: EntradaVps; caminho: string }

function segmentosBreadcrumb(caminho: string): Array<{ rotulo: string; caminho: string }> {
  const relativo = caminho.slice(RAIZ_VPS.length).split('/').filter(Boolean)
  const partes = [{ rotulo: '~', caminho: RAIZ_VPS }]
  let acumulado = RAIZ_VPS
  for (const seg of relativo) {
    acumulado = `${acumulado}/${seg}`
    partes.push({ rotulo: seg, caminho: acumulado })
  }
  return partes
}

const ATALHOS = ['projetos', 'atividades', 'backlog'] as const

/**
 * A aba VPS (G.13, docs/G13-PALCO-NO-USO-REAL.md item 9) — navegar
 * `/home/jean` na VPS. Só existe no app do PC: `listarVps` é canal só-local
 * (`transporte/tipo.ts`), e a mesa nunca monta este componente (`Espelho`
 * recebe `mostrarVps={false}` da mesa).
 *
 * G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8): clicar num arquivo abre uma
 * aba de documento do card MIKOSHI (`useAbrirDocumento`), não mais o
 * visualizador estreito que morava aqui dentro (`VisualizadorArquivo.tsx`,
 * removido — "existir um visualizador só", decisão tomada sem o Jean no
 * plano, item 8).
 *
 * A primeira listagem só é pedida quando este componente MONTA — a aba VPS
 * do Jean começa em EXECUÇÃO, e listar a VPS sem ele ter clicado em nada
 * seria uma ida SSH que ele nunca pediu (mesmo princípio de `pedirOverview`
 * em DISCOVERY).
 */
function ExploradorVps(): React.JSX.Element {
  const vps = useVps()
  const abrirDocumento = useAbrirDocumento()

  useEffect(() => {
    vps.irPara(vps.caminho)
    // Só na primeira montagem — `irPara` já atualiza `vps.caminho` sozinho depois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const itens: ItemLista[] = (vps.entradas ?? []).map((entrada) => ({
    entrada,
    caminho: `${vps.caminho}/${entrada.nome}`
  }))

  return (
    <div className="mk-espelho-vps">
      <div className="mk-espelho-vps-atalhos">
        {ATALHOS.map((nome) => (
          <button key={nome} className="mk-chave" onClick={() => vps.irPara(`${RAIZ_VPS}/${nome}`)}>
            {nome}
          </button>
        ))}
      </div>

      <div className="mk-espelho-vps-trilha">
        {segmentosBreadcrumb(vps.caminho).map((seg, i, arr) => (
          <span key={seg.caminho} className="mk-espelho-vps-trilha-item">
            <button
              className="mk-espelho-vps-trilha-segmento"
              onClick={() => vps.irPara(seg.caminho)}
              disabled={seg.caminho === vps.caminho}
            >
              {seg.rotulo}
            </button>
            {i < arr.length - 1 && <span className="mk-espelho-vps-trilha-sep">/</span>}
          </span>
        ))}
      </div>

      <div className="mk-espelho-vps-lista">
        {vps.carregandoListagem && <p className="mk-espelho-vazio">carregando…</p>}
        {!vps.carregandoListagem && vps.erroListagem && (
          <p className="mk-espelho-erro">{vps.erroListagem}</p>
        )}
        {!vps.carregandoListagem && !vps.erroListagem && itens.length === 0 && (
          <p className="mk-espelho-vazio">pasta vazia</p>
        )}
        {!vps.carregandoListagem &&
          !vps.erroListagem &&
          itens.map(({ entrada, caminho }) => (
            <button
              key={entrada.nome}
              className="mk-espelho-vps-item"
              onClick={() =>
                entrada.tipo === 'pasta' ? vps.irPara(caminho) : abrirDocumento(caminho, entrada.nome)
              }
              title={caminho}
            >
              {entrada.tipo === 'pasta' ? (
                <IconePasta className="mk-espelho-vps-item-icone" />
              ) : (
                <IconeArquivo className="mk-espelho-vps-item-icone" />
              )}
              <span className="mk-espelho-vps-item-nome">{entrada.nome}</span>
              {entrada.tipo !== 'pasta' && (
                <span className="mk-pin mk-espelho-vps-item-tamanho">
                  {tamanhoLegivel(entrada.tamanho)}
                </span>
              )}
              <span className="mk-pin mk-espelho-vps-item-data">
                {dataCurta(entrada.modificadoEm)}
              </span>
            </button>
          ))}
      </div>
    </div>
  )
}

export default ExploradorVps
