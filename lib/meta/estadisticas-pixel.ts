import { capiConfig } from './capi'
import { graphUrl } from './api-version'

// Qué eventos ha recibido un píxel de Meta por el navegador en 7 días. Sirve para detectar que otra herramienta avisa a
// la vez que la app. Documentación: Marketing API › Ads Pixel › Stats (`aggregation=event`, `event_source=WEB_ONLY`).

export type RecuentoPixel = { evento: string; n: number }

/** La respuesta viene por horas: `data[].data[] = { value, count }`. */
export function sumarEventos(cuerpo: unknown): RecuentoPixel[] | null {
  const horas = (cuerpo as { data?: unknown } | null)?.data
  if (!Array.isArray(horas)) return null
  const n = new Map<string, number>()
  for (const h of horas)
    for (const e of ((h as { data?: unknown }).data as { value?: unknown; count?: unknown }[] | undefined) ?? [])
      if (typeof e?.value === 'string') n.set(e.value, (n.get(e.value) ?? 0) + (Number(e.count) || 0))
  return [...n].map(([evento, total]) => ({ evento, n: total })).sort((a, b) => b.n - a.n)
}

/** null = sin píxel, sin permiso o sin respuesta: quien llama lo dice, no lo da por bueno. */
export async function eventosDelNavegador(
  cfg: Record<string, string>,
  ahora = new Date()
): Promise<RecuentoPixel[] | null> {
  const c = capiConfig({ ...cfg, META_CAPI_ENABLED: '1' })
  if (!c) return null
  const q = new URLSearchParams({
    aggregation: 'event',
    event_source: 'WEB_ONLY',
    start_time: String(Math.floor(ahora.getTime() / 1000) - 7 * 86_400),
  })
  try {
    const r = await fetch(graphUrl(c.apiVersion, `${c.pixelId}/stats?${q}`), {
      headers: { Authorization: `Bearer ${c.accessToken}` },
      signal: AbortSignal.timeout(5_000),
      cache: 'no-store',
    })
    return r.ok ? sumarEventos(await r.json()) : null
  } catch {
    return null
  }
}
