import { createContext } from 'react'

/**
 * G.13 §8 (docs/G13-PALCO-NO-USO-REAL.md §8) — "abrir um documento" precisa
 * alcançar dois lugares que não são pai/filho um do outro: a lista da aba
 * DOCUMENTO (`Espelho.tsx`, na coluna esquerda) e o explorador da aba VPS da
 * dock (`vps/ExploradorVps.tsx`, dentro do card MIKOSHI) — os dois são
 * IRMÃOS de `App.tsx` na árvore de `Ilha.tsx`, não descendentes dele. Um
 * Context é o jeito de descer só a FUNÇÃO de abrir sem empurrar toda a
 * fileira de abas por prop através de componentes que não têm nada a ver com
 * ela (mesmo raciocínio de `transporte/contexto.ts`).
 *
 * O ESTADO (quais abas estão abertas, qual está ativa) mora em `Ilha.tsx` e
 * desce para `App.tsx` como prop (`documentos`, no molde de `dock`) — só a
 * função de abrir precisa deste Context, porque só ela precisa alcançar os
 * dois irmãos de fora.
 *
 * Separado de `useAbrirDocumento.ts` só por causa do react-refresh
 * (`react-refresh/only-export-components`, mesmo motivo do comentário em
 * `transporte/contexto.ts`).
 */
export type AbrirDocumento = (caminho: string, nome: string) => void

export const ContextoAbrirDocumento = createContext<AbrirDocumento | null>(null)
