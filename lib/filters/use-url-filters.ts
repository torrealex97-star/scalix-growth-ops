'use client'

// El hook que conecta los filtros de la pantalla con la URL. La lógica está en `url-state.ts`, que
// es puro y por eso se puede probar; aquí solo queda el cableado con el router.
//
// Se escribe con `history.replaceState`, que Next refleja en `useSearchParams` sin pasar por el servidor. Con
// `router.replace` la URL tardaba en cambiar: quien recargaba justo tras «Campaña creada» volvía a la
// pestaña inicial (ficha C-20), y dos cambios seguidos se pisaban.
//
// Se reemplaza y no se apila: cambiar un filtro no es navegar. Si se apilara, el botón Atrás tendría
// que deshacer un clic de filtro cada vez en lugar de volver a la pantalla anterior.

import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { nextSearchParams } from '@/lib/filters/url-state'

/** Lee y escribe los filtros de la pantalla en la URL. */
export function useUrlFilters(porDefecto: Record<string, string> = {}) {
  const searchParams = useSearchParams()
  const qs = searchParams.toString()
  // Se compara por contenido, no por identidad: quien llama pasa un objeto literal, que es nuevo en
  // cada render y invalidaría el callback en cada pasada (y con él cualquier memo que dependa de él).
  const porDefectoKey = JSON.stringify(porDefecto)

  const get = useCallback((clave: string) => searchParams.get(clave), [searchParams])

  const set = useCallback(
    (cambios: Record<string, string | null | undefined>) => {
      // La URL viva, no la del último render: así dos cambios en el mismo clic se suman.
      const { pathname, search } = window.location
      const siguiente = nextSearchParams(
        search.replace(/^\?/, ''),
        cambios,
        JSON.parse(porDefectoKey) as Record<string, string>
      )
      window.history.replaceState(null, '', siguiente ? `${pathname}?${siguiente}` : pathname)
    },
    [porDefectoKey]
  )

  return useMemo(() => ({ get, set, qs }), [get, set, qs])
}
