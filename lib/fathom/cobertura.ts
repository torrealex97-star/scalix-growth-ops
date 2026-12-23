// Cobertura mensual de Fathom: cuántas citas pasadas tienen reunión emparejada (y grabación /
// transcripción) antes de confiar en Fathom para marcar asistencia.
//
// La regla de asistencia NO cambia: Fathom solo marca `show` cuando una reunión empareja con la
// cita; la ausencia de reunión nunca crea `no_show`. Este informe sirve para ver los huecos por mes
// (por ejemplo, meses con pocas conexiones personales o citas sin closer asignado).

import type { SupabaseClient } from '@supabase/supabase-js'

export const MESES_COBERTURA = 12
export const UMBRAL_COBERTURA_BAJA = 50

export type CitaCobertura = {
  appointment_datetime: string | null
  fathom_meeting_id: string | null
  recording_url?: string | null
  transcript?: string | null
  status?: string | null
}

export type CoberturaMes = {
  mes: string
  total: number
  pasadas: number
  conFathom: number
  conGrabacion: number
  conTranscripcion: number
  asistieron: number
  noAsistieron: number
  canceladas: number
  sinResolver: number
  coberturaPct: number
  coberturaBaja: boolean
}

export type CoberturaFathom = {
  meses: CoberturaMes[]
  total: Omit<CoberturaMes, 'mes'>
  umbral: number
}

function claveMes(fecha: Date): string {
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, '0')}`
}

function vacio(mes: string): CoberturaMes {
  return {
    mes,
    total: 0,
    pasadas: 0,
    conFathom: 0,
    conGrabacion: 0,
    conTranscripcion: 0,
    asistieron: 0,
    noAsistieron: 0,
    canceladas: 0,
    sinResolver: 0,
    coberturaPct: 0,
    coberturaBaja: false,
  }
}

function cerrar(m: CoberturaMes): CoberturaMes {
  m.coberturaPct = m.pasadas > 0 ? Math.round((m.conFathom / m.pasadas) * 100) : 0
  m.coberturaBaja = m.pasadas > 0 && m.coberturaPct < UMBRAL_COBERTURA_BAJA
  return m
}

/** Agrega las citas por mes (últimos `meses` meses, incluido el actual) sin tocar la base. */
export function resumirCoberturaMensual(
  citas: CitaCobertura[],
  opts: { ahora?: Date; meses?: number } = {}
): CoberturaFathom {
  const ahora = opts.ahora ?? new Date()
  const meses = Math.max(1, opts.meses ?? MESES_COBERTURA)
  const porMes = new Map<string, CoberturaMes>()
  for (let i = 0; i < meses; i++) {
    const d = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() - i, 1))
    const m = vacio(claveMes(d))
    porMes.set(m.mes, m)
  }

  for (const c of citas) {
    if (!c.appointment_datetime) continue
    const fecha = new Date(c.appointment_datetime)
    if (Number.isNaN(fecha.getTime())) continue
    const m = porMes.get(claveMes(fecha))
    if (!m) continue
    m.total++
    if (fecha >= ahora) continue
    m.pasadas++
    const status = (c.status ?? '').trim().toLowerCase()
    if (c.fathom_meeting_id) m.conFathom++
    if (c.recording_url) m.conGrabacion++
    if (c.transcript) m.conTranscripcion++
    if (status === 'show' || status === 'completed') m.asistieron++
    else if (status === 'no_show') m.noAsistieron++
    else if (status.startsWith('cancelled')) m.canceladas++
    else m.sinResolver++
  }

  const lista = [...porMes.values()].map(cerrar).sort((a, b) => b.mes.localeCompare(a.mes))
  const total = vacio('total')
  for (const m of lista) {
    total.total += m.total
    total.pasadas += m.pasadas
    total.conFathom += m.conFathom
    total.conGrabacion += m.conGrabacion
    total.conTranscripcion += m.conTranscripcion
    total.asistieron += m.asistieron
    total.noAsistieron += m.noAsistieron
    total.canceladas += m.canceladas
    total.sinResolver += m.sinResolver
  }
  cerrar(total)
  const totalSinMes: Omit<CoberturaMes, 'mes'> = total
  return { meses: lista, total: totalSinMes, umbral: UMBRAL_COBERTURA_BAJA }
}

/** Lee las citas de los últimos meses (paginadas) y devuelve el informe de cobertura. */
export async function leerCoberturaFathom(
  sb: SupabaseClient,
  tenantId: string,
  opts: { ahora?: Date; meses?: number } = {}
): Promise<CoberturaFathom> {
  const ahora = opts.ahora ?? new Date()
  const meses = Math.max(1, opts.meses ?? MESES_COBERTURA)
  const desde = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() - (meses - 1), 1))
  const citas: CitaCobertura[] = []
  const paso = 1000
  for (let from = 0; from < 50_000; from += paso) {
    const { data, error } = await sb
      .from('appointments')
      .select('appointment_datetime,fathom_meeting_id,recording_url,transcript,status')
      .eq('tenant_id', tenantId)
      .gte('appointment_datetime', desde.toISOString())
      .order('appointment_datetime', { ascending: true })
      .range(from, from + paso - 1)
    if (error) throw new Error(`No se pudo leer la cobertura de Fathom: ${error.message}`)
    const filas = (data ?? []) as unknown as CitaCobertura[]
    citas.push(...filas)
    if (filas.length < paso) break
  }
  return resumirCoberturaMensual(citas, { ahora, meses })
}
