import type { EstadoConversiones } from '@/lib/conversiones/config'
import type { Plataforma } from '@/lib/conversiones/catalogo'
import type { Barrido, WebMedida } from '@/lib/tracking/sitios'

export type Clave = { source: 'db' | 'env' | 'none'; secret?: boolean; value?: string }
export type EventoCatalogo = {
  id: string
  etiqueta: string
  nombres: Record<Plataforma, { nombre: string; estandar: boolean }>
}
export type Conversiones = {
  estado: EstadoConversiones
  eventos: EventoCatalogo[]
  barrido7d: Barrido
  erroresDestinosExtra: string[]
}
export type Webs = { sites: WebMedida[]; porTipo: { id: string; total: number | null }[] }

/** Petición con el motivo del servidor si falla: nunca un «algo ha ido mal» a secas. */
export async function pedir<T>(url: string, metodo = 'GET', cuerpo?: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, {
    method: metodo,
    signal,
    ...(cuerpo ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {}),
  })
  const j = (await r.json().catch(() => ({}))) as T & { error?: string }
  if (!r.ok) throw new Error(j.error ?? 'No se ha podido completar. Vuelve a intentarlo.')
  return j
}

export const guardarAjustes = (tenant: string, updates: Record<string, string>) =>
  pedir(`/api/${tenant}/evergreen/settings/integraciones`, 'POST', { updates })
