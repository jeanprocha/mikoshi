import { createContext } from 'react'
import type { EstadoGatesDoPlano } from './useGatesDoPlano'

/**
 * G.13 §9 (docs/G13-PALCO-NO-USO-REAL.md §9) — "aprovar o plano pela tela"
 * tem TRÊS portas que não são pai/filho uma da outra: a tecla PLANO
 * piscando no card FASES (`LinhaDePassos.tsx`), a chave "ver o plano" da
 * aba AVISOS (`PainelAvisos.tsx`) e a barra de decisão do visualizador de
 * documento (`documentos/VisualizadorDocumento.tsx`/`plano/BarraDecisaoPlano.tsx`).
 * As três precisam da MESMA lista de gates abertos — por isso ela mora num
 * hook único (`useGatesDoPlano`), chamado UMA vez em `Ilha.tsx` e descido
 * por Context, exatamente como `documentos/contextoDocumentos.ts` desce
 * `abrirDocumento` para os dois irmãos que precisam dela.
 *
 * Ao contrário de `contextoDocumentos` (só a FUNÇÃO desce, o estado mora em
 * `Ilha.tsx` e vira prop `documentos` de `App.tsx`), aqui o ESTADO inteiro
 * (`gates`/`gateDe`) desce pelo Context — os três consumidores são folhas
 * espalhadas pela árvore (uma dentro do card de atividades, duas dentro do
 * card MIKOSHI via props de `App.tsx`) e nenhuma delas é dona natural da
 * lista, então não há "prop `documentos`" equivalente para empilhar mais um
 * campo.
 *
 * Tipo e Context separados do hook por causa do react-refresh
 * (`react-refresh/only-export-components`, mesmo motivo do comentário em
 * `documentos/contextoDocumentos.ts`/`transporte/contexto.ts`).
 */
export const ContextoPlano = createContext<EstadoGatesDoPlano | null>(null)
