// Volver de una ficha a la lista de contactos en el mismo punto. Vive en sessionStorage (esta pestaña y esta
// sesión), se guarda al abrir una ficha y se gasta al volver: entrar en la lista otro día empieza limpio.
import type { EstadoReal } from '@/lib/crm/estado-real'

export type VueltaALista = {
  q: string
  estado: EstadoReal | 'all'
  seguimiento: string
  canal: string
  calientes: boolean
  porVsl: boolean
  campo: string
  paginas: number
  scroll: number
}

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const clave = (tenant: string) => `tenant:${tenant}:contactos_vuelta`

export function recordarLista(tenant: string, v: VueltaALista, almacen?: Almacen) {
  try {
    ;(almacen ?? sessionStorage).setItem(clave(tenant), JSON.stringify(v))
  } catch {
    /* sin almacenamiento: se vuelve a la lista desde el principio */
  }
}

export function recogerVueltaALista(tenant: string, almacen?: Almacen): VueltaALista | null {
  try {
    const a = almacen ?? sessionStorage
    const v = JSON.parse(a.getItem(clave(tenant)) ?? 'null') as VueltaALista | null
    a.removeItem(clave(tenant))
    return v && typeof v.q === 'string' ? v : null
  } catch {
    return null
  }
}
