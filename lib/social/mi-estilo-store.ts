'use client'

// «Mi estilo»: una pieza por clave (hook, montaje, color…) elegida de reels distintos. Vive en el
// navegador (localStorage por subcuenta), como la librería de Visual Style Builder: es una mesa de
// trabajo personal; lo que debe durar se exporta (Markdown/JSON) o se envía al estilo de guiones,
// que sí se guarda en servidor.

import { useEffect, useState } from 'react'
import type { ClavePieza, MiEstilo, PiezaEstilo } from '@/lib/social/reel-style'

const EVENTO = 'growthops-mi-estilo'
const clave = (tenant: string) => `growthops.mi-estilo.v1:${tenant}`

export function leerMiEstilo(tenant: string): MiEstilo {
  try {
    const raw = window.localStorage.getItem(clave(tenant))
    const v = raw ? (JSON.parse(raw) as MiEstilo) : {}
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function escribir(tenant: string, v: MiEstilo) {
  try {
    window.localStorage.setItem(clave(tenant), JSON.stringify(v))
  } catch {
    // Modo privado / cuota llena: la sesión sigue funcionando, solo no persiste.
  }
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: tenant }))
}

export function guardarPieza(tenant: string, pieza: PiezaEstilo, fuente: string) {
  escribir(tenant, { ...leerMiEstilo(tenant), [pieza.clave]: { pieza, fuente, guardadaEn: new Date().toISOString() } })
}

export function quitarPieza(tenant: string, k: ClavePieza) {
  const v = { ...leerMiEstilo(tenant) }
  delete v[k]
  escribir(tenant, v)
}

export function vaciarMiEstilo(tenant: string) {
  escribir(tenant, {})
}

export function restaurarMiEstilo(tenant: string, v: MiEstilo) {
  escribir(tenant, v)
}

export function useMiEstilo(tenant: string): MiEstilo {
  const [v, setV] = useState<MiEstilo>({})
  useEffect(() => {
    const sync = () => setV(leerMiEstilo(tenant))
    sync()
    window.addEventListener(EVENTO, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENTO, sync)
      window.removeEventListener('storage', sync)
    }
  }, [tenant])
  return v
}
