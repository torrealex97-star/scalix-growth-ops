import type { SupabaseClient } from '@supabase/supabase-js'
import { eventosDelNavegador } from '@/lib/meta/estadisticas-pixel'
import { leerTodas } from '@/lib/supabase/paginate'
import { VENTANA_DIAS, claveRegistro, contactosDePrueba, leerCandidatos, leerRegistros } from './barrido'
import type { EventoInterno, Plataforma } from './catalogo'
import { configDestinos, emisorActivo, pasosApagados, soloCualificados } from './config'
import { leerLeads } from './leads'
import { decidirAviso, leerVeredictos } from './perfil'
import {
  contarDuenos,
  decidirPropietario,
  leerCatalogoAnuncios,
  leerHistoriales,
  type Propietario,
  type RepartoDuenos,
} from './propietario'
import { leerReglas } from './reglas'
import { saludMedicion, type Revision } from './salud'

// PANEL DE CONTROL DE LOS AVISOS: qué ha salido, qué no y por qué, de quién es cada persona y qué hay que arreglar.
// Decide con las MISMAS funciones que el envío (`leerCandidatos`, `decidirAviso`, `decidirPropietario`), también con el
// envío apagado: así se ve lo que pasaría antes de encenderlo. Solo lee.

export type FilaRegistro = {
  contactId: string
  nombre: string
  evento: EventoInterno
  en: string
  /** Plataforma del anuncio que la trajo; null si no es de ninguno. */
  dueno: Plataforma | null
  campana: string | null
  estado: 'enviado' | 'fallido' | 'pendiente' | 'saldria' | 'no'
  motivo: string | null
}
export type Control = {
  personas30d: number
  reparto: RepartoDuenos
  salud: Revision[]
  registro: FilaRegistro[]
}

const DIA_MS = 86_400_000
const MAX_FILAS = 200

export async function leerControl(
  sb: SupabaseClient,
  tenantId: string,
  cfg: Record<string, string>,
  ahora = new Date()
): Promise<Control | null> {
  const reglas = leerReglas(cfg.CONVERSIONES_REGLAS)
  const ajustes = { soloCualificados: soloCualificados(cfg), apagados: new Set(pasosApagados(cfg)) }
  const desde7 = new Date(ahora.getTime() - VENTANA_DIAS * DIA_MS)
  const [leads, hechos, cat, anuncios, ultimo, pixelMeta] = await Promise.all([
    leerLeads(sb, tenantId, new Date(ahora.getTime() - 30 * DIA_MS)),
    leerCandidatos(sb, tenantId, desde7, reglas),
    leerCatalogoAnuncios(sb, tenantId),
    leerTodas(() =>
      sb
        .from('meta_entidades')
        .select('id, tracking_ok')
        .eq('tenant_id', tenantId)
        .eq('nivel', 'anuncio')
        .eq('estado_efectivo', 'ACTIVE')
        .order('id')
    ),
    sb
      .from('conversion_envios')
      .select('enviado_en')
      .eq('tenant_id', tenantId)
      .eq('estado', 'enviado')
      .order('enviado_en', { ascending: false })
      .limit(1),
    eventosDelNavegador(cfg, ahora),
  ])
  if (leads.error || !cat || hechos.huecos.length) return null

  const captados = leads.leads.filter((l) => !reglas.fuera.includes(l.form))
  const personas30 = [...new Set(captados.map((l) => l.contactId))]
  const deHechos = [...new Set(hechos.candidatos.map((c) => c.contactId))]
  const ids = [...new Set([...personas30, ...deHechos])]
  const [historiales, veredictos, pruebas, registros, nombres] = await Promise.all([
    leerHistoriales(sb, tenantId, ids),
    leerVeredictos(sb, tenantId, deHechos, reglas),
    contactosDePrueba(sb, tenantId, ids),
    leerRegistros(
      sb,
      tenantId,
      hechos.candidatos.map((c) => c.clave)
    ),
    leerNombres(sb, tenantId, deHechos),
  ])
  if (!historiales || !veredictos || typeof registros === 'string' || !nombres) return null

  const duenoDe = (id: string, hasta?: number): Propietario | undefined => {
    const h = historiales.get(id)
    return h && decidirPropietario(h.toques, cat, { dejoDatosEn: h.dejoDatosEn, hasta })
  }
  const reales = personas30.filter((id) => !pruebas.has(id))
  const reparto = contarDuenos(reales.flatMap((id) => duenoDe(id) ?? []))

  const destinos = configDestinos(cfg)
  const activo = emisorActivo(cfg)
  const enviados = new Map<string, (typeof registros)[number]>()
  // Con varios píxeles, un fallo se ve aunque otro lo haya aceptado.
  for (const r of registros) {
    const k = claveRegistro(r.evento, r.clave)
    if (enviados.get(k)?.estado !== 'fallido') enviados.set(k, r)
  }
  const registro = hechos.candidatos
    .filter((c) => c.evento !== (ajustes.soloCualificados ? 'lead' : 'lead_cualificado'))
    .map((c): FilaRegistro => {
      const dueno = duenoDe(c.contactId, c.ocurrioEn.getTime())
      const base = {
        contactId: c.contactId,
        nombre: nombres.get(c.contactId) || 'Sin nombre',
        evento: c.evento,
        en: c.ocurrioEn.toISOString(),
        dueno: dueno?.plataforma ?? null,
        campana: dueno?.plataforma ? dueno.campana : null,
      }
      const r = enviados.get(claveRegistro(c.evento, c.clave))
      if (r) return { ...base, dueno: r.plataforma, estado: r.estado === 'omitido' ? 'no' : r.estado, motivo: r.motivo }
      const x = { veredicto: veredictos.get(c.contactId) ?? null, dueno, prueba: pruebas.has(c.contactId) }
      const aviso = decidirAviso(c.evento, x, ajustes)
      if ('no' in aviso) return { ...base, estado: 'no', motivo: aviso.no }
      if (c.reservaAbierta) return { ...base, estado: 'no', motivo: 'reserva_abierta' }
      if (activo && !destinos[aviso.a]) return { ...base, estado: 'no', motivo: 'plataforma_sin_conectar' }
      return { ...base, estado: activo ? 'pendiente' : 'saldria', motivo: null }
    })
    .sort((a, b) => b.en.localeCompare(a.en))
    .slice(0, MAX_FILAS)

  const fallos = new Map<Plataforma, { plataforma: Plataforma; n: number; motivo: string }>()
  for (const r of registros)
    if (r.estado === 'fallido')
      fallos.set(r.plataforma, {
        plataforma: r.plataforma,
        n: (fallos.get(r.plataforma)?.n ?? 0) + 1,
        motivo: r.motivo ?? 'Sin motivo',
      })
  const recientes = [...new Set(captados.filter((l) => l.en >= desde7).map((l) => l.contactId))]
  return {
    personas30d: reales.length,
    reparto,
    registro,
    salud: saludMedicion({
      total: reales.length,
      reparto,
      repetidos: hechos.repetidos ?? 0,
      conVisita: { total: recientes.length, unidas: recientes.filter((id) => historiales.get(id)?.conVisita).length },
      anunciosActivos: anuncios.error
        ? null
        : { total: anuncios.data?.length ?? 0, sinUtm: (anuncios.data ?? []).filter((a) => !a.tracking_ok).length },
      rechazos: [...fallos.values()],
      pixelMeta,
      metaConectado: !!cfg.META_PIXEL_ID && !!cfg.META_ACCESS_TOKEN,
      ultimoEnviado: (ultimo.data?.[0]?.enviado_en as string | undefined) ?? null,
    }),
  }
}

async function leerNombres(sb: SupabaseClient, tenantId: string, ids: readonly string[]) {
  const salida = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await sb
      .from('contacts')
      .select('id, full_name, email')
      .eq('tenant_id', tenantId)
      .in('id', ids.slice(i, i + 150))
    if (error) return null
    for (const c of data ?? []) salida.set(String(c.id), String(c.full_name || c.email || ''))
  }
  return salida
}
