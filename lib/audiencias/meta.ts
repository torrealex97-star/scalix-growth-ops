import { hashEmailEstandar, normalizarTelefonoE164, sha256 } from '@/lib/conversiones/identidad'
import { graphUrl, META_API_VERSION } from '@/lib/meta/api-version'

// META · AUDIENCIAS PERSONALIZADAS DE CLIENTES: altas con POST /{audience}/users y bajas con el mismo endpoint y
// `method=DELETE`. Cada petición admite hasta 10.000 usuarios. Los datos van en SHA-256 y en dos columnas por fila
// (correo, teléfono); una columna vacía se manda como cadena vacía. El teléfono lleva prefijo de país, sin «+».

export type FilaAudiencia = { email: string | null; phone: string | null }
export const MAX_POR_PETICION = 10_000

export const hashTelefonoMeta = (v: string | null | undefined): string | null => {
  const t = normalizarTelefonoE164(v)
  return t ? sha256(t.replace(/^\+/, '')) : null
}

export function filaMeta(email: string | null | undefined, phone: string | null | undefined): [string, string] | null {
  const e = hashEmailEstandar(email)
  const p = hashTelefonoMeta(phone)
  return e || p ? [e ?? '', p ?? ''] : null
}

export function construirPayloadMeta(filas: [string, string][]) {
  return { schema: ['EMAIL_SHA256', 'PHONE_SHA256'], data: filas }
}

export type ResultadoAudiencia = { ok: true; recibidos: number } | { ok: false; error: string }

async function enviar(
  cfg: { accessToken: string; apiVersion?: string },
  audienciaId: string,
  filas: [string, string][],
  borrar: boolean,
  timeoutMs: number
): Promise<ResultadoAudiencia> {
  if (!filas.length) return { ok: true, recibidos: 0 }
  const version = cfg.apiVersion || META_API_VERSION
  let recibidos = 0
  const sesion = Math.floor(Math.random() * 1e12)
  const bloques = Math.ceil(filas.length / MAX_POR_PETICION)
  for (let i = 0; i < bloques; i++) {
    const trozo = filas.slice(i * MAX_POR_PETICION, (i + 1) * MAX_POR_PETICION)
    try {
      const res = await fetch(graphUrl(version, `${audienciaId}/users`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // El token va en el cuerpo, no en la URL, para que no acabe en logs de acceso.
        body: JSON.stringify({
          access_token: cfg.accessToken,
          ...(borrar ? { method: 'DELETE' } : {}),
          payload: construirPayloadMeta(trozo),
          session: {
            session_id: sesion,
            batch_seq: i + 1,
            last_batch_flag: i === bloques - 1,
            estimated_num_total: filas.length,
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const json = (await res.json().catch(() => ({}))) as { num_received?: number; error?: { message?: string } }
      if (!res.ok) return { ok: false, error: json.error?.message ?? `Meta respondió ${res.status}` }
      recibidos += json.num_received ?? trozo.length
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'No se pudo contactar con Meta' }
    }
  }
  return { ok: true, recibidos }
}

export const agregarAMeta = (
  cfg: { accessToken: string; apiVersion?: string },
  id: string,
  filas: [string, string][],
  timeoutMs = 20_000
) => enviar(cfg, id, filas, false, timeoutMs)
export const quitarDeMeta = (
  cfg: { accessToken: string; apiVersion?: string },
  id: string,
  filas: [string, string][],
  timeoutMs = 20_000
) => enviar(cfg, id, filas, true, timeoutMs)
