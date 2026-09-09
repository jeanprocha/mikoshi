import { createContext } from 'react'
import type { Transporte } from './tipo'

/**
 * Separado de `TransporteProvider.tsx` só por causa do react-refresh
 * (`react-refresh/only-export-components`): um arquivo que exporta um
 * componente E um valor comum (o Context) perde o fast-refresh. O contrato
 * em si — "existe UM Context de transporte" — é o mesmo de qualquer forma.
 */
export const TransporteContext = createContext<Transporte | null>(null)
