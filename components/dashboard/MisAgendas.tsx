'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { Chips, Estado, FilaFicha, FilaVacia, Persona, Tabla, useFicha, type Tono } from '@/components/cobros/tabla'
import { Skeleton } from '@/components/ui/skeleton'
import { cuentaComoVenta } from '@/lib/analytics'
import {
  categoriaDeCita,
  filtrarMisAgendas,
  resumenMisAgendas,
  type CategoriaCita,
  type CitaMia,
  type FiltroMisAgendas,
} from '@/lib/dashboard/mis-agendas'
import { toDateInputValue } from '@/lib/filters/period'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { createClient } from '@/lib/supabase/client'
import { formatNumber, formatPercent } from '@/lib/utils'

type FilaCita = {
  id: string
  appointment_datetime: string | null
  status: string | null
  contact_id: string | null
  notes: string | null
  needs_followup: boolean | null
  contacts: { full_name: string | null } | { full_name: string | null }[] | null
}

const ESTADO: Record<CategoriaCita, { texto: string; tono: Tono }> = {
  asistio: { texto: 'Asistió', tono: 'verde' },
  no_asistio: { texto: 'No asistió', tono: 'rojo' },
  por_marcar: { texto: 'Por marcar', tono: 'ambar' },
  proxima: { texto: 'Próxima', tono: 'marca' },
  cancelada: { texto: 'Cancelada', tono: 'gris' },
  reagendada: { texto: 'Reagendada', tono: 'gris' },
}

const fechaHora = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('es-ES', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Madrid',
      }).format(new Date(iso))
    : '—'

/**
 * «Mis agendas» del setter: qué citas tiene a su nombre en el periodo elegido, cuántas asistieron, cuántas
 * ventas salieron y el listado con el nombre de cada persona. Responde a «¿qué he conseguido?» sin tener que
 * adivinarlo en «Agendas por persona». Solo lee SUS filas (filtra por su id; la RLS lo respalda).
 */
export default function MisAgendas({
  tenant,
  tenantId,
  userId,
  desde,
  hasta,
}: {
  tenant: string
  tenantId: string
  userId: string
  desde: Date | null
  hasta: Date | null
}) {
  const [citas, setCitas] = useState<CitaMia[] | null>(null)
  const [ventas, setVentas] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [intento, setIntento] = useState(0)
  const [filtro, setFiltro] = useState<FiltroMisAgendas>('todas')
  const fichaDe = useFicha()

  const desdeMs = desde?.getTime() ?? null
  const hastaMs = hasta?.getTime() ?? null

  useEffect(() => {
    const cancelar = new AbortController()
    const sb = createClient()
    setError(false)
    setCitas(null)
    setVentas(null)
    ;(async () => {
      let q = sb
        .from('appointments')
        .select('id, appointment_datetime, status, contact_id, notes, needs_followup, contacts(full_name)')
        .eq('tenant_id', tenantId)
        .eq('setter_id', userId)
        .order('appointment_datetime', { ascending: false })
        .limit(500)
        .abortSignal(cancelar.signal)
      if (desdeMs !== null) q = q.gte('appointment_datetime', new Date(desdeMs).toISOString())
      if (hastaMs !== null) q = q.lte('appointment_datetime', new Date(hastaMs).toISOString())
      let v = sb
        .from('sales')
        .select('id, gross_amount, status, sale_date, reservation_completed_at, payment_plans(method)')
        .eq('tenant_id', tenantId)
        .eq('setter_id', userId)
        .limit(500)
        .abortSignal(cancelar.signal)
      if (desdeMs !== null) v = v.gte('sale_date', toDateInputValue(new Date(desdeMs)))
      if (hastaMs !== null) v = v.lte('sale_date', toDateInputValue(new Date(hastaMs)))
      const [c, s] = await Promise.all([q, v])
      if (cancelar.signal.aborted) return
      if (c.error || s.error) {
        setError(true)
        return
      }
      setCitas(
        ((c.data ?? []) as unknown as FilaCita[]).map((x) => {
          const ct = Array.isArray(x.contacts) ? x.contacts[0] : x.contacts
          return {
            id: x.id,
            appointment_datetime: x.appointment_datetime,
            status: x.status,
            contact_id: x.contact_id,
            contacto: ct?.full_name ?? null,
            nota: x.notes?.trim() || null,
            enSeguimiento: !!x.needs_followup,
          }
        })
      )
      setVentas(
        (s.data ?? []).filter((r) =>
          cuentaComoVenta({ ...r, payment_plan_method: metodoDePlan(r as { payment_plans?: unknown }) } as never)
        ).length
      )
    })().catch(() => {
      if (!cancelar.signal.aborted) setError(true)
    })
    return () => cancelar.abort()
  }, [tenantId, userId, desdeMs, hastaMs, intento])

  // eslint-disable-next-line react-hooks/exhaustive-deps -- «ahora» se fija cuando llegan datos nuevos
  const ahora = useMemo(() => new Date(), [citas])
  const resumen = useMemo(() => (citas ? resumenMisAgendas(citas, ventas ?? 0, ahora) : null), [citas, ventas, ahora])
  const visibles = useMemo(() => (citas ? filtrarMisAgendas(citas, filtro, ahora) : []), [citas, filtro, ahora])

  const cifras: { clave: string; etiqueta: string; valor: string; aparte?: string }[] = resumen
    ? [
        { clave: 'asignadas', etiqueta: 'Asignadas a mí', valor: formatNumber(resumen.asignadas) },
        { clave: 'asistieron', etiqueta: 'Asistieron', valor: formatNumber(resumen.asistieron) },
        { clave: 'no', etiqueta: 'No asistieron', valor: formatNumber(resumen.noAsistieron) },
        { clave: 'marcar', etiqueta: 'Por marcar', valor: formatNumber(resumen.porMarcar) },
        {
          clave: 'asistencia',
          etiqueta: 'Asistencia',
          valor: formatPercent(resumen.asistencia, 0),
          aparte: 'sobre las ya marcadas',
        },
        { clave: 'ventas', etiqueta: 'Ventas', valor: formatNumber(resumen.ventas) },
      ]
    : []

  const opciones: { key: FiltroMisAgendas; label: string; n: number }[] = resumen
    ? [
        { key: 'todas', label: 'Todas', n: resumen.asignadas },
        { key: 'asistieron', label: 'Asistieron', n: resumen.asistieron },
        { key: 'no_asistieron', label: 'No asistieron', n: resumen.noAsistieron },
        { key: 'por_marcar', label: 'Por marcar', n: resumen.porMarcar },
        { key: 'proximas', label: 'Próximas', n: resumen.proximas },
        { key: 'canceladas', label: 'Canceladas', n: resumen.canceladas },
        { key: 'en_seguimiento', label: 'En seguimiento', n: resumen.enSeguimiento },
      ]
    : []

  return (
    <section aria-labelledby="mis-agendas" className="dashboard-card space-y-4 p-4 sm:p-5">
      <div>
        <h2 id="mis-agendas" className="text-base font-semibold text-foreground">
          Mis agendas
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Las citas que se agendaron a tu nombre en el periodo elegido, y qué pasó con cada una.
        </p>
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-border p-4 text-sm">
          <p className="text-foreground">No se pudieron cargar tus agendas.</p>
          <button
            type="button"
            onClick={() => setIntento((n) => n + 1)}
            className="mt-2 min-h-10 text-brand-400 underline-offset-2 hover:underline"
          >
            Reintentar
          </button>
        </div>
      ) : !resumen ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
            {cifras.map((c) => (
              <div key={c.clave} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{c.etiqueta}</dt>
                <dd className="mt-0.5 text-2xl font-semibold tabular-nums text-foreground">{c.valor}</dd>
                {c.aparte && <p className="text-2xs text-muted-foreground">{c.aparte}</p>}
              </div>
            ))}
          </dl>

          <Chips etiqueta="Filtrar mis agendas por estado" opciones={opciones} valor={filtro} onCambio={setFiltro} />

          <Tabla columnas={['Contacto', 'Fecha y hora', 'Estado', 'Nota']} minimo="min-w-0">
            {visibles.length === 0 ? (
              <FilaVacia columnas={4}>
                {resumen.asignadas === 0 ? (
                  <>
                    Aún no tienes agendas a tu nombre en este periodo. Para que una cita quede a tu nombre, la persona
                    tiene que reservar con tu enlace personal.{' '}
                    <Link href={`/${tenant}/recursos/enlaces`} className="text-brand-400 hover:underline">
                      Ver mi enlace
                    </Link>
                  </>
                ) : (
                  'Ninguna agenda con este estado.'
                )}
              </FilaVacia>
            ) : (
              visibles.map((c) => {
                const e = ESTADO[categoriaDeCita(c, ahora)]
                const href = fichaDe(c.contact_id, 'appointments')
                return (
                  <FilaFicha key={c.id} href={href}>
                    <td className="p-3">
                      <Persona href={href} nombre={c.contacto ?? 'Sin nombre'} />
                    </td>
                    <td className="p-3 capitalize text-muted-foreground">{fechaHora(c.appointment_datetime)}</td>
                    <td className="p-3">
                      <Estado tono={e.tono}>{e.texto}</Estado>
                    </td>
                    <td className="max-w-64 p-3 text-muted-foreground">
                      <span className="line-clamp-2">{c.nota ?? '—'}</span>
                    </td>
                  </FilaFicha>
                )
              })
            )}
          </Tabla>
        </>
      )}
    </section>
  )
}
