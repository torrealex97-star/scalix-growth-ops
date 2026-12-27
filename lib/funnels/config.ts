// Configuración de funnels por subcuenta (26-dic-2026).
//
// La base de lo que hay que medir sale de los SOPs: las familias por defecto de
// `definitions.ts` siguen siendo el punto de partida (VSL: anuncio → vídeo → formulario →
// calendario; Webinar: registro → asistencia → llamada; Perfil: alcance → perfil → DM;
// Web/SEO: sesiones → leads). Aquí solo se permite AJUSTAR cada familia: quitar o añadir pasos
// de un catálogo cerrado, elegir el vídeo VSL de la propia app y acotar a campañas concretas.
// No se puede inventar una métrica: cada paso del catálogo tiene una fuente y un cálculo reales.
import type { FunnelFamily, StageDef } from '@/lib/funnels/definitions'
import { FUNNEL_DEFS } from '@/lib/funnels/definitions'

/** Clave en `integration_settings` (no es secreta: es configuración). */
export const FUNNELS_CONFIG_KEY = 'FUNNELS_CONFIG'

export type CatalogStage = StageDef & {
  /** Clave estable que se guarda en la configuración. */
  key: string
  /** De qué SOP viene el paso, para explicarlo en la pantalla. */
  sop: string
}

// Catálogo cerrado de pasos. `id` es el que entienden `queries.ts` y `compute.ts`.
export const STAGE_CATALOG: readonly CatalogStage[] = [
  {
    key: 'meta:impresiones',
    id: 'impresiones',
    label: 'Impresiones',
    source: 'meta',
    counts: 'eventos',
    sop: 'SOP Evergreen: anuncio',
  },
  {
    key: 'meta:clics',
    id: 'clics',
    label: 'Clics en el enlace',
    source: 'meta',
    counts: 'eventos',
    sop: 'SOP Evergreen: anuncio',
  },
  {
    key: 'meta:alcance',
    id: 'alcance',
    label: 'Alcance',
    source: 'meta',
    counts: 'eventos',
    sop: 'SOP Perfil: alcance del contenido',
  },
  {
    key: 'meta:visitas_perfil',
    id: 'visitas_perfil',
    label: 'Visitas al perfil',
    source: 'meta',
    counts: 'eventos',
    sop: 'SOP Perfil: contenido → perfil',
  },
  {
    key: 'vsl:visitas',
    id: 'visitas',
    label: 'Visitas a la landing',
    source: 'vsl',
    counts: 'eventos',
    sop: 'SOP Evergreen: página con vídeo',
  },
  {
    key: 'vsl:registros',
    id: 'registros',
    label: 'Registros (píxel)',
    source: 'vsl',
    counts: 'eventos',
    sop: 'SOP Lanzamientos: registro al webinar',
  },
  {
    key: 'vsl_app:vsl_plays',
    id: 'vsl_plays',
    label: 'Reproducciones del VSL de la app',
    source: 'vsl_app',
    counts: 'eventos',
    sop: 'SOP Evergreen: vídeo de venta',
  },
  {
    key: 'vsl_app:vsl_registros',
    id: 'vsl_registros',
    label: 'Sesiones VSL con email',
    source: 'vsl_app',
    counts: 'eventos',
    sop: 'SOP Evergreen: formulario del vídeo',
  },
  {
    key: 'crm:leads',
    id: 'leads',
    label: 'Opt-ins / Leads',
    source: 'crm',
    counts: 'personas',
    drilldown: 'contacts',
    sop: 'SOP Evergreen: formulario → calendario',
  },
  {
    key: 'crm:agendas',
    id: 'agendas',
    label: 'Agendadas',
    source: 'crm',
    counts: 'personas',
    drilldown: 'appointments',
    sop: 'SOP Evergreen: calendario',
  },
  {
    key: 'crm:registros',
    id: 'registros',
    label: 'Registros',
    source: 'crm',
    counts: 'personas',
    drilldown: 'contacts',
    sop: 'SOP Lanzamientos: registro al webinar',
  },
  {
    key: 'crm:asistentes',
    id: 'asistentes',
    label: 'Asistentes al webinar',
    source: 'crm',
    counts: 'personas',
    drilldown: 'contacts',
    sop: 'SOP Lanzamientos: asistencia al webinar',
  },
  {
    key: 'crm:conversaciones',
    id: 'conversaciones',
    label: 'Conversaciones por DM',
    source: 'crm',
    counts: 'personas',
    drilldown: 'contacts',
    sop: 'SOP Perfil: conversación por DM',
  },
  {
    key: 'crm:llamadas',
    id: 'llamadas',
    label: 'Asistencias a la llamada',
    source: 'crm',
    counts: 'personas',
    drilldown: 'appointments',
    sop: 'SOP Evergreen: llamada de ventas',
  },
  {
    key: 'crm:cierres',
    id: 'cierres',
    label: 'Cierres',
    source: 'crm',
    counts: 'personas',
    drilldown: 'sales',
    sop: 'SOP Evergreen: venta',
  },
  {
    key: 'ga4:sesiones',
    id: 'sesiones',
    label: 'Sesiones (GA4)',
    source: 'ga4',
    counts: 'eventos',
    sop: 'SOP Web/SEO: tráfico orgánico y directo',
  },
]

export const CATALOG_BY_KEY: ReadonlyMap<string, CatalogStage> = new Map(STAGE_CATALOG.map((s) => [s.key, s]))

export type FamilyConfig = {
  /** Claves del catálogo, en el orden en que se ven. Si falta, se usan los pasos por defecto. */
  stages?: string[]
  /** Campañas concretas (id interno de `campaigns`). Vacío o ausente = todas. */
  campaigns?: string[]
  /** Vídeo de `vsl_videos` usado por los pasos `vsl_app`. Null o ausente = todos. */
  vslVideoId?: string | null
}

export type FunnelsConfig = Partial<Record<FunnelFamily, FamilyConfig>>

/** Pasos por defecto de una familia (los de los SOPs), como claves del catálogo. */
export function defaultStageKeys(family: FunnelFamily): string[] {
  const keys: string[] = []
  for (const st of FUNNEL_DEFS[family].stages) {
    const key = `${st.source}:${st.id}`
    if (CATALOG_BY_KEY.has(key) && !keys.includes(key)) keys.push(key)
  }
  return keys
}

export function stagesDeClaves(keys: readonly string[] | undefined, family: FunnelFamily): StageDef[] {
  const base = FUNNEL_DEFS[family].stages
  if (!keys || keys.length === 0) return base
  const out: StageDef[] = []
  for (const k of keys) {
    const c = CATALOG_BY_KEY.get(k)
    if (c && !out.some((s) => s.id === c.id)) {
      out.push({
        id: c.id,
        label: c.label,
        source: c.source,
        counts: c.counts,
        ...(c.drilldown ? { drilldown: c.drilldown } : {}),
      })
    }
  }
  return out.length > 0 ? out : base
}

export function resolveFunnelDef(
  family: FunnelFamily,
  cfg?: FamilyConfig
): { description: string; stages: StageDef[]; pasosPersonalizados: boolean } {
  const base = FUNNEL_DEFS[family]
  const keys = cfg?.stages ?? []
  const porDefecto =
    keys.length === 0 ||
    (keys.length === defaultStageKeys(family).length && keys.every((k, i) => k === defaultStageKeys(family)[i]))
  const stages = porDefecto ? base.stages : stagesDeClaves(keys, family)
  const personalizado = !porDefecto || (cfg?.campaigns?.length ?? 0) > 0 || !!cfg?.vslVideoId
  return {
    description: personalizado ? `${base.description} (configurado para esta subcuenta)` : base.description,
    stages,
    pasosPersonalizados: !porDefecto,
  }
}

function esIdCampaña(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v)
}

// Validación estricta de lo que llega del cliente. Cualquier cosa rara se rechaza entera en vez
// de guardarse a medias: una configuración corrupta cambiaría el funnel sin que nadie lo note.
export function parseFunnelsConfig(raw: unknown): { config: FunnelsConfig } | { error: string } {
  if (raw === null || raw === undefined || raw === '') return { config: {} }
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      return { error: 'La configuración de funnels no es JSON válido' }
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'La configuración de funnels debe ser un objeto' }
  const obj = raw as Record<string, unknown>
  const out: FunnelsConfig = {}
  for (const family of Object.keys(FUNNEL_DEFS) as FunnelFamily[]) {
    const value = obj[family]
    if (value === undefined || value === null) continue
    if (typeof value !== 'object' || Array.isArray(value)) return { error: `Configuración inválida para ${family}` }
    const v = value as Record<string, unknown>
    const fc: FamilyConfig = {}
    if (v.stages !== undefined) {
      if (
        !Array.isArray(v.stages) ||
        v.stages.length === 0 ||
        v.stages.length > STAGE_CATALOG.length ||
        v.stages.some((s) => typeof s !== 'string')
      )
        return { error: `Pasos inválidos para ${family}` }
      const keys: string[] = []
      const ids = new Set<string>()
      for (const k of v.stages as string[]) {
        const stage = CATALOG_BY_KEY.get(k)
        if (!stage) return { error: `Paso desconocido en ${family}: ${k}` }
        if (ids.has(stage.id)) return { error: `Paso duplicado en ${family}: ${stage.label}` }
        ids.add(stage.id)
        if (!keys.includes(k)) keys.push(k)
      }
      fc.stages = keys
    }
    if (v.campaigns !== undefined && v.campaigns !== null) {
      if (!Array.isArray(v.campaigns) || v.campaigns.length > 200 || v.campaigns.some((c) => !esIdCampaña(c)))
        return { error: `Campañas inválidas para ${family}` }
      fc.campaigns = [...new Set(v.campaigns as string[])]
    }
    if (v.vslVideoId !== undefined && v.vslVideoId !== null && v.vslVideoId !== '') {
      if (
        typeof v.vslVideoId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.vslVideoId)
      )
        return { error: `Vídeo VSL inválido para ${family}` }
      fc.vslVideoId = v.vslVideoId
    }
    out[family] = fc
  }
  return { config: out }
}
