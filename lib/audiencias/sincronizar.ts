import type { SupabaseClient } from '@supabase/supabase-js'
import { getTenantConfig } from '@/lib/config'
import { configGoogleAds, politicaConsentimiento } from '@/lib/conversiones/config'
import { audienciasActivas, destinosAudiencias } from './config'
import { agregarAMeta, filaMeta, quitarDeMeta, type ResultadoAudiencia as ResMeta } from './meta'
import { sincronizarListaGoogle } from './google-ads'
import { leerSegmentos, SEGMENTOS_LISTA, type LecturaSegmentos, type SegmentoId } from './segmentos'

// SINCRONIZACIÓN DE AUDIENCIAS (altas Y bajas). Compara quién debería estar en cada lista (segmento) con quién consta
// que ya está (audiencia_miembros) y envía solo la diferencia. Reglas:
//  - Apagada por defecto y solo escribe en las audiencias puestas EXPLÍCITAMENTE en AUDIENCIAS_DESTINOS.
//  - Un segmento mal leído NO es una lista vacía: se salta (si no, se daría de baja a todo el mundo).
//  - Las ALTAS siguen la política de consentimiento de las conversiones (por defecto `exigir`, y como la web no
//    registra consentimiento no sube a nadie hasta que se decida). Las BAJAS nunca la exigen.
//  - Una baja masiva (más de la mitad de una lista de ≥20) se bloquea: casi seguro es una anomalía de datos.
//  - El estado solo se actualiza tras confirmar el envío.

export type Plat = 'meta' | 'google_ads'
export const MAX_POR_LISTA = 10_000
export const UMBRAL_BAJA_MASIVA = 0.5
export const MIN_LISTA_PARA_UMBRAL = 20

export function diferencias(actual: ReadonlySet<string>, estado: ReadonlySet<string>) {
  return {
    altas: [...actual].filter((id) => !estado.has(id)),
    bajas: [...estado].filter((id) => !actual.has(id)),
  }
}

export function bajaMasiva(bajas: number, enLista: number): boolean {
  return enLista >= MIN_LISTA_PARA_UMBRAL && bajas / enLista > UMBRAL_BAJA_MASIVA
}

export type Contacto = { id: string; email: string | null; phone: string | null }

export type ResumenLista = {
  segmento: SegmentoId
  plataforma: Plat
  altas: number
  bajas: number
  subidas: number
  retiradas: number
  omitidos: Record<string, number>
  errores: string[]
}
export type ResumenAudiencias = { activo: boolean; listas: ResumenLista[]; avisos: string[] }

export type Deps = {
  sb: SupabaseClient
  tenantId: string
  leerCfg?: (tenantId: string) => Promise<Record<string, string | undefined>>
  leerSegmentos?: (sb: SupabaseClient, tenantId: string, ahora: Date) => Promise<LecturaSegmentos>
  leerMiembros?: (
    sb: SupabaseClient,
    tenantId: string,
    seg: SegmentoId,
    plat: Plat,
    aud: string
  ) => Promise<Set<string> | null>
  leerContactos?: (sb: SupabaseClient, tenantId: string, ids: string[]) => Promise<Contacto[] | null>
  guardarMiembros?: (
    sb: SupabaseClient,
    tenantId: string,
    seg: SegmentoId,
    plat: Plat,
    aud: string,
    ids: string[]
  ) => Promise<string | null>
  borrarMiembros?: (
    sb: SupabaseClient,
    tenantId: string,
    seg: SegmentoId,
    plat: Plat,
    aud: string,
    ids: string[]
  ) => Promise<string | null>
  enviarMeta?: (token: string, aud: string, filas: [string, string][], borrar: boolean) => Promise<ResMeta>
  enviarGoogle?: typeof sincronizarListaGoogle
  ahora?: Date
}

const trozos = <T>(a: T[], n: number): T[][] => {
  const r: T[][] = []
  for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n))
  return r
}

async function leerMiembrosDb(sb: SupabaseClient, tenantId: string, seg: SegmentoId, plat: Plat, aud: string) {
  const { data, error } = await sb
    .from('audiencia_miembros')
    .select('contact_id')
    .eq('tenant_id', tenantId)
    .eq('segmento', seg)
    .eq('plataforma', plat)
    .eq('audiencia_id', aud)
    .limit(MAX_POR_LISTA + 1)
  if (error || !data || data.length > MAX_POR_LISTA) return null
  return new Set(data.map((r) => String(r.contact_id)))
}

async function leerContactosDb(sb: SupabaseClient, tenantId: string, ids: string[]) {
  const out: Contacto[] = []
  for (const parte of trozos(ids, 200)) {
    const { data, error } = await sb
      .from('contacts')
      .select('id, email, phone')
      .eq('tenant_id', tenantId)
      .in('id', parte)
    if (error) return null
    for (const c of data ?? []) {
      out.push({ id: String(c.id), email: (c.email as string) ?? null, phone: (c.phone as string) ?? null })
    }
  }
  return out
}

async function guardarDb(
  sb: SupabaseClient,
  tenantId: string,
  seg: SegmentoId,
  plat: Plat,
  aud: string,
  ids: string[]
) {
  for (const parte of trozos(ids, 500)) {
    const { error } = await sb.from('audiencia_miembros').upsert(
      parte.map((contact_id) => ({
        tenant_id: tenantId,
        segmento: seg,
        plataforma: plat,
        audiencia_id: aud,
        contact_id,
      })),
      { onConflict: 'tenant_id,segmento,plataforma,audiencia_id,contact_id' }
    )
    if (error) return error.message
  }
  return null
}

async function borrarDb(sb: SupabaseClient, tenantId: string, seg: SegmentoId, plat: Plat, aud: string, ids: string[]) {
  for (const parte of trozos(ids, 200)) {
    const { error } = await sb
      .from('audiencia_miembros')
      .delete()
      .eq('tenant_id', tenantId)
      .eq('segmento', seg)
      .eq('plataforma', plat)
      .eq('audiencia_id', aud)
      .in('contact_id', parte)
    if (error) return error.message
  }
  return null
}

export async function ejecutarSincronizacionAudiencias(d: Deps): Promise<ResumenAudiencias> {
  const res: ResumenAudiencias = { activo: false, listas: [], avisos: [] }
  const cfg = await (d.leerCfg ?? getTenantConfig)(d.tenantId)
  if (!audienciasActivas(cfg)) return res
  res.activo = true
  const { destinos, errores } = destinosAudiencias(cfg)
  res.avisos.push(...errores)
  if (!Object.keys(destinos).length) {
    res.avisos.push('Sin audiencias de destino: define AUDIENCIAS_DESTINOS.')
    return res
  }
  const ahora = d.ahora ?? new Date()
  const segmentos = await (d.leerSegmentos ?? leerSegmentos)(d.sb, d.tenantId, ahora)
  const politica = politicaConsentimiento(cfg)
  const tokenMeta = (cfg.META_ACCESS_TOKEN ?? '').trim()
  const google = configGoogleAds(cfg, { paraPrueba: true })

  const enviarMeta =
    d.enviarMeta ??
    (async (token: string, aud: string, filas: [string, string][], borrar: boolean) =>
      borrar ? quitarDeMeta({ accessToken: token }, aud, filas) : agregarAMeta({ accessToken: token }, aud, filas))
  const enviarGoogle = d.enviarGoogle ?? sincronizarListaGoogle

  for (const seg of SEGMENTOS_LISTA) {
    const destino = destinos[seg]
    if (!destino) continue
    const lectura = segmentos[seg]
    for (const plat of ['meta', 'google_ads'] as const) {
      const aud = destino[plat]
      if (!aud) continue
      const r: ResumenLista = {
        segmento: seg,
        plataforma: plat,
        altas: 0,
        bajas: 0,
        subidas: 0,
        retiradas: 0,
        omitidos: {},
        errores: [],
      }
      res.listas.push(r)
      const omite = (m: string, n = 1) => (r.omitidos[m] = (r.omitidos[m] ?? 0) + n)

      if (!lectura.ok) {
        r.errores.push(`Segmento no fiable, no se toca la lista: ${lectura.error}`)
        continue
      }
      if (plat === 'meta' && !tokenMeta) {
        r.errores.push('Falta META_ACCESS_TOKEN')
        continue
      }
      if (plat === 'google_ads' && !google) {
        r.errores.push('Faltan las credenciales de Google Ads')
        continue
      }
      const estado = await (d.leerMiembros ?? leerMiembrosDb)(d.sb, d.tenantId, seg, plat, aud)
      if (!estado) {
        r.errores.push('No se pudo leer el estado de la lista (o supera el máximo): no se toca')
        continue
      }
      let { altas, bajas } = diferencias(lectura.contactos, estado)
      if (altas.length > MAX_POR_LISTA) {
        omite('altas_sobre_el_maximo_por_pasada', altas.length - MAX_POR_LISTA)
        altas = altas.slice(0, MAX_POR_LISTA)
      }
      if (bajaMasiva(bajas.length, estado.size)) {
        omite('baja_masiva_bloqueada', bajas.length)
        r.errores.push(`Se pedían ${bajas.length} bajas de ${estado.size}: bloqueado por seguridad, revisa los datos.`)
        bajas = []
      }
      // Sin consentimiento registrado en la web, `exigir` no sube a nadie.
      if (politica === 'exigir' && altas.length) {
        omite('sin_consentimiento', altas.length)
        altas = []
      }
      r.altas = altas.length
      r.bajas = bajas.length
      if (!altas.length && !bajas.length) continue

      const contactos = await (d.leerContactos ?? leerContactosDb)(d.sb, d.tenantId, [...altas, ...bajas])
      if (!contactos) {
        r.errores.push('No se pudieron leer los contactos')
        continue
      }
      const porId = new Map(contactos.map((c) => [c.id, c]))

      for (const sentido of ['alta', 'baja'] as const) {
        const ids = sentido === 'alta' ? altas : bajas
        const conIdentidad: string[] = []
        const filasMeta: [string, string][] = []
        const filasGoogle: { email: string | null; phone: string | null }[] = []
        for (const id of ids) {
          const c = porId.get(id)
          const fm = c ? filaMeta(c.email, c.phone) : null
          if (!c || !fm) {
            omite('sin_datos_de_contacto')
            continue
          }
          conIdentidad.push(id)
          filasMeta.push(fm)
          filasGoogle.push({ email: c.email, phone: c.phone })
        }
        if (!conIdentidad.length) continue
        const borrar = sentido === 'baja'
        const resp =
          plat === 'meta'
            ? await enviarMeta(tokenMeta, aud, filasMeta, borrar)
            : await enviarGoogle(google!, aud, filasGoogle, borrar)
        if (!resp.ok) {
          r.errores.push(`${borrar ? 'Bajas' : 'Altas'}: ${resp.error}`)
          continue
        }
        const fallo = borrar
          ? await (d.borrarMiembros ?? borrarDb)(d.sb, d.tenantId, seg, plat, aud, conIdentidad)
          : await (d.guardarMiembros ?? guardarDb)(d.sb, d.tenantId, seg, plat, aud, conIdentidad)
        if (fallo) r.errores.push(`Enviado pero no se pudo anotar el estado (${fallo}); se reintentará.`)
        else if (borrar) r.retiradas += conIdentidad.length
        else r.subidas += conIdentidad.length
      }
    }
  }
  return res
}
