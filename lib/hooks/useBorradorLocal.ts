'use client'

import { useCallback, useEffect, useState } from 'react'

/** Texto a medio escribir que sigue ahí al volver, en este navegador. Sin almacenamiento, funciona sin recordar. */
export function useBorradorLocal(clave: string): [string, (v: string) => void] {
  const [valor, setValor] = useState('')
  useEffect(() => {
    try {
      setValor(localStorage.getItem(clave) ?? '')
    } catch {
      /* sin almacenamiento */
    }
  }, [clave])
  const cambiar = useCallback(
    (v: string) => {
      setValor(v)
      try {
        if (v) localStorage.setItem(clave, v)
        else localStorage.removeItem(clave)
      } catch {
        /* sin almacenamiento */
      }
    },
    [clave]
  )
  return [valor, cambiar]
}
