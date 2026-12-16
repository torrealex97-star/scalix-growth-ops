import type { SupabaseClient } from '@supabase/supabase-js'
import { MAX_VERSIONES_GUION } from './guion'

// Acceso a las versiones del guion del agente (tabla `conversaciones_guion_versiones`). Siempre con proyección
// explícita, filtro por `tenant_id`, límite y el error COMPROBADO: un fallo nunca se confunde con «no hay guion»
// (si se confundiera, el agente respondería sin el guion del tenant). Pensado para service-role en rutas de servidor.

const TABLA = 'conversaciones_guion_versiones'

// Migración aún sin aplicar: la tabla no existe (Postgres 42P01 / PostgREST PGRST205). Es «sin guion propio», no un
// fallo: así desplegar el código antes que el SQL no deja al agente sin responder.
const tablaAusente = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205'

export type VersionGuion = { version: number; creadoEn: string; autorId: string | null; activa: boolean }

type FilaActiva = { version: number; texto: string }
type FilaVersion = { version: number; created_at: string; autor_user_id: string | null; activa: boolean }

export type ResultadoGuionActivo = { ok: true; texto: string | null } | { ok: false; error: string }

/** Texto del guion activo del tenant (`texto: null` si aún no tiene ninguno). */
export async function leerGuionActivo(sb: SupabaseClient, tenantId: string): Promise<ResultadoGuionActivo> {
  const { data, error } = await sb
    .from(TABLA)
    .select('texto')
    .eq('tenant_id', tenantId)
    .eq('activa', true)
    .limit(1)
    .maybeSingle()
  if (tablaAusente(error)) return { ok: true, texto: null }
  if (error) return { ok: false, error: 'no se pudo leer el guion del agente' }
  return { ok: true, texto: (data as { texto: string } | null)?.texto ?? null }
}

export type ResultadoListado =
  | { ok: true; activa: { version: number; texto: string } | null; versiones: VersionGuion[] }
  | { ok: false; error: string }

/** Guion activo (con texto) y listado de versiones SIN texto, de la más nueva a la más vieja. */
export async function listarVersionesGuion(sb: SupabaseClient, tenantId: string): Promise<ResultadoListado> {
  const { data: act, error: errActiva } = await sb
    .from(TABLA)
    .select('version,texto')
    .eq('tenant_id', tenantId)
    .eq('activa', true)
    .limit(1)
    .maybeSingle()
  if (tablaAusente(errActiva)) return { ok: true, activa: null, versiones: [] }
  if (errActiva) return { ok: false, error: 'no se pudo leer el guion del agente' }
  const { data, error } = await sb
    .from(TABLA)
    .select('version,created_at,autor_user_id,activa')
    .eq('tenant_id', tenantId)
    .order('version', { ascending: false })
    .limit(MAX_VERSIONES_GUION)
  if (error) return { ok: false, error: 'no se pudieron leer las versiones del guion' }
  const a = act as FilaActiva | null
  return {
    ok: true,
    activa: a ? { version: a.version, texto: a.texto } : null,
    versiones: ((data ?? []) as FilaVersion[]).map((f) => ({
      version: f.version,
      creadoEn: f.created_at,
      autorId: f.autor_user_id ?? null,
      activa: f.activa === true,
    })),
  }
}

/** Texto de una versión concreta del tenant, o `null` si no existe (o no se pudo leer). */
export async function textoDeVersion(sb: SupabaseClient, tenantId: string, version: number): Promise<string | null> {
  const { data, error } = await sb
    .from(TABLA)
    .select('texto')
    .eq('tenant_id', tenantId)
    .eq('version', version)
    .limit(1)
    .maybeSingle()
  if (error) return null
  return (data as { texto: string } | null)?.texto ?? null
}

export type ResultadoGuardado = { ok: true; version: number } | { ok: false; error: string }

/** Guarda una versión nueva como activa (atómico en BD: numera, desactiva la anterior y poda a 10). */
export async function guardarGuion(
  sb: SupabaseClient,
  tenantId: string,
  autorId: string | null,
  texto: string
): Promise<ResultadoGuardado> {
  const { data, error } = await sb.rpc('conversaciones_guardar_guion', {
    p_tenant_id: tenantId,
    p_texto: texto,
    p_autor: autorId,
  })
  if (error || typeof data !== 'number' || !Number.isInteger(data) || data < 1)
    return { ok: false, error: 'no se pudo guardar el guion del agente' }
  return { ok: true, version: data }
}
