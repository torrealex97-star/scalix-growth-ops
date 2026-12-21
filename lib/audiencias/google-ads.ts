import { hashEmailGoogle, hashTelefonoE164 } from '@/lib/conversiones/identidad'
import { accessToken, type ConfigGoogleAds } from '@/lib/conversiones/google-ads'

// GOOGLE ADS · CUSTOMER MATCH (listas de clientes). Una subida es un OfflineUserDataJob: se crea el trabajo, se añaden
// operaciones y se ejecuta. Las BAJAS no pueden mezclarse con las altas en el mismo trabajo, así que cada sentido
// va en su propio trabajo. El consentimiento (adUserData/adPersonalization) se declara en el trabajo de altas.
// Los identificadores van en SHA-256 con la normalización de Google (correo sin puntos en gmail; teléfono E.164).

export type FilaGoogle = { email: string | null; phone: string | null }
export const MAX_OPERACIONES_GOOGLE = 100_000

export function identificadoresGoogle(f: FilaGoogle): Record<string, string>[] {
  const ids: Record<string, string>[] = []
  const e = hashEmailGoogle(f.email)
  const p = hashTelefonoE164(f.phone)
  if (e) ids.push({ hashedEmail: e })
  if (p) ids.push({ hashedPhoneNumber: p })
  return ids
}

export function construirOperaciones(filas: FilaGoogle[], borrar: boolean): Record<string, unknown>[] {
  const ops: Record<string, unknown>[] = []
  for (const f of filas) {
    const userIdentifiers = identificadoresGoogle(f)
    if (userIdentifiers.length) ops.push(borrar ? { remove: { userIdentifiers } } : { create: { userIdentifiers } })
  }
  return ops
}

export function cuerpoCrearTrabajo(customerId: string, listaId: string, conConsentimiento: boolean) {
  return {
    job: {
      type: 'CUSTOMER_MATCH_USER_LIST',
      customerMatchUserListMetadata: {
        userList: `customers/${customerId}/userLists/${listaId}`,
        ...(conConsentimiento ? { consent: { adUserData: 'GRANTED', adPersonalization: 'GRANTED' } } : {}),
      },
    },
  }
}

export type ResultadoAudiencia = { ok: true; recibidos: number } | { ok: false; error: string }

export async function sincronizarListaGoogle(
  cfg: ConfigGoogleAds,
  listaId: string,
  filas: FilaGoogle[],
  borrar: boolean,
  timeoutMs = 20_000
): Promise<ResultadoAudiencia> {
  const ops = construirOperaciones(filas, borrar)
  if (!ops.length) return { ok: true, recibidos: 0 }
  if (ops.length > MAX_OPERACIONES_GOOGLE) return { ok: false, error: 'Demasiadas operaciones para un solo trabajo' }
  try {
    const t = await accessToken(cfg, timeoutMs)
    if ('error' in t) return { ok: false, error: t.error }
    const cabeceras = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${t.token}`,
      'developer-token': cfg.developerToken,
      ...(cfg.loginCustomerId ? { 'login-customer-id': cfg.loginCustomerId } : {}),
    }
    const base = `https://googleads.googleapis.com/${cfg.apiVersion}`
    const llamar = async (url: string, cuerpo: unknown) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: cabeceras,
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const json = (await res.json().catch(() => ({}))) as {
        error?: { message?: string }
        resourceName?: string
        partialFailureError?: { message?: string }
      }
      if (!res.ok) throw new Error(json.error?.message ?? `Google Ads respondió ${res.status}`)
      return json
    }
    const creado = await llamar(
      `${base}/customers/${cfg.customerId}/offlineUserDataJobs:create`,
      cuerpoCrearTrabajo(cfg.customerId, listaId, !borrar)
    )
    if (!creado.resourceName) return { ok: false, error: 'Google Ads no devolvió el trabajo de la lista' }
    const anadido = await llamar(`${base}/${creado.resourceName}:addOperations`, {
      operations: ops,
      enablePartialFailure: true,
    })
    if (anadido.partialFailureError) {
      return { ok: false, error: anadido.partialFailureError.message ?? 'Fallo parcial al añadir operaciones' }
    }
    await llamar(`${base}/${creado.resourceName}:run`, {})
    return { ok: true, recibidos: ops.length }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo contactar con Google Ads' }
  }
}
