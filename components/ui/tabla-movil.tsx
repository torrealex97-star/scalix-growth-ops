'use client'

import { useEffect, useRef, type RefObject, type TableHTMLAttributes } from 'react'

const VACIO = /^[\s—–-]*$/

/**
 * TABLA COMO LISTA EN EL MÓVIL. Anota cada celda con el nombre de su columna para que el CSS (globals.css,
 * `[data-movil]`) pinte cada fila como una ficha. Son atributos que React no gestiona, así que no chocan con él.
 */
export function anotarTabla(tabla: HTMLTableElement) {
  const cabeceras = [...tabla.querySelectorAll('thead tr:last-child > *')].map((c) => c.textContent?.trim() ?? '')
  for (const fila of tabla.querySelectorAll('tbody > tr')) {
    const celdas = [...fila.children] as HTMLTableCellElement[]
    // Con una columna «#» delante, quien da nombre a la ficha es la segunda.
    const titulo = cabeceras[0] === '#' && celdas.length > 1 ? 1 : 0
    let columna = 0
    for (const [i, celda] of celdas.entries()) {
      const nombre = cabeceras[columna] ?? ''
      columna += celda.colSpan || 1
      const control = celda.querySelector('button, a, input, select, textarea, img, svg, [role="img"]')
      const texto = celda.textContent ?? ''
      const accion = i > titulo && i === celdas.length - 1 && !nombre && !!control
      celda.toggleAttribute('data-accion', accion)
      celda.toggleAttribute('data-titulo', i === titulo)
      celda.toggleAttribute('data-vacio', i < titulo || (i > titulo && !control && VACIO.test(texto)))
      if (nombre && celda.dataset.label !== nombre) celda.dataset.label = nombre
      else if (!nombre && celda.dataset.label) delete celda.dataset.label
    }
  }
}

export function useTablaMovil(ref: RefObject<HTMLTableElement | null>) {
  useEffect(() => {
    const tabla = ref.current
    if (!tabla) return
    anotarTabla(tabla)
    // Solo hijos y texto: los atributos que escribe `anotarTabla` no lo vuelven a disparar.
    const ojo = new MutationObserver(() => anotarTabla(tabla))
    ojo.observe(tabla, { childList: true, subtree: true, characterData: true })
    return () => ojo.disconnect()
  }, [ref])
}

/** `<table>` de una lista (personas, casos, piezas): tabla en ordenador, fichas en el móvil. */
export function TablaLista(props: TableHTMLAttributes<HTMLTableElement>) {
  const ref = useRef<HTMLTableElement>(null)
  useTablaMovil(ref)
  return <table ref={ref} data-movil {...props} />
}
