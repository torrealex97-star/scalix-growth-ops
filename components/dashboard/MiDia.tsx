'use client'

import { KPICard } from '@/components/os/DashboardKPICard'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { columnaDeMisCitas, resumenMiDia, tasasMiDia, type CitaMiDia } from '@/lib/dashboard/mi-dia'
import { commissionSettlementSummary, type CommissionDashboardRow } from '@/lib/commissions/dashboard'
import { cuentaComoVenta } from '@/lib/analytics'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { businessToday } from '@/lib/dates/business'
import { cn, formatCurrency, formatPercent } from '@/lib/utils'
import { leerTodas } from '@/lib/supabase/paginate'

type FilaCita = {
  id: string
  appointment_datetime: string
  status: string | null
  contacts: { full_name: string | null } | { full_name: string | null }[] | null
}
type FilaVenta = {
  id: string
  gross_amount: number | string | null
  status: string
  sale_date: string | null
  reservation_completed_at?: string | null
  payment_plans?: unknown
}

const hora = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(
    new Date(iso)
  )
const fechaCorta = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', timeZone: 'Europe/Madrid' }).format(new Date(iso))

function nombre(c: FilaCita['contacts']): string | null {
  const x = Array.isArray(c) ? c[0] : c
  return x?.full_name ?? null
}

/**
 * Bloque «Mi día» para closers, setters y cold callers: lo que tengo hoy, lo que me falta por marcar y
 * mis ventas del mes. Solo lee SUS filas (filtra por su id y la RLS lo respalda).
 */
export default function MiDia({
  tenant,
  tenantId,
  userId,
  rol,
  soloAgenda = false,
  onMarcada,
}: {
  tenant: string
  tenantId: string
  userId: string
  rol: string
  /** Solo hoy y lo que falta por marcar: las cifras ya las enseña la pantalla. */
  soloAgenda?: boolean
  onMarcada?: () => void
}) {
  const columna = columnaDeMisCitas(rol)
  const [citas, setCitas] = useState<CitaMiDia[] | null>(null)
  const [ventas, setVentas] = useState<FilaVenta[] | null>(null)
  const [error, setError] = useState(false)
  // null = cargando o no disponible: se pinta «—», nunca 0 (un hueco no es un cero).
  const [comisiones, setComisiones] = useState<CommissionDashboardRow[] | null>(null)
  const [marcando, setMarcando] = useState<string | null>(null)
  const [errorMarca, setErrorMarca] = useState<string | null>(null)

  async function marcar(id: string, status: 'show' | 'no_show') {
    setMarcando(id)
    setErrorMarca(null)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/appointments/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: id, status }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'No se pudo marcar')
      setCitas((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, status } : c)) : prev))
      onMarcada?.()
    } catch (e) {
      setErrorMarca(e instanceof Error ? e.message : 'No se pudo marcar')
    } finally {
      setMarcando(null)
    }
  }

  useEffect(() => {
    if (!columna) return
    let vivo = true
    const sb = createClient()
    const desde = new Date(Date.now() - 45 * 86_400_000).toISOString()
    const hasta = new Date(Date.now() + 8 * 86_400_000).toISOString()
    // Primer día del mes EN LA ZONA DEL NEGOCIO: toISOString del día local cae en el mes anterior
    // entre las 00:00 y las 02:00 del día 1.
    const ymd = `${businessToday().slice(0, 7)}-01`
    ;(async () => {
      const [c, v] = await Promise.all([
        sb
          .from('appointments')
          .select('id, appointment_datetime, status, contacts(full_name)')
          .eq('tenant_id', tenantId)
          .eq(columna, userId)
          .gte('appointment_datetime', desde)
          .lte('appointment_datetime', hasta)
          .order('appointment_datetime', { ascending: true })
          .limit(500),
        soloAgenda
          ? { data: [], error: null }
          : sb
              .from('sales')
              .select('id, gross_amount, status, sale_date, reservation_completed_at, payment_plans(method)')
              .eq('tenant_id', tenantId)
              .eq(rol === 'closer' ? 'closer_id' : 'setter_id', userId)
              .gte('sale_date', ymd)
              .limit(500),
      ])
      if (!vivo) return
      if (c.error || v.error) {
        setError(true)
        return
      }
      setCitas(
        ((c.data ?? []) as unknown as FilaCita[]).map((x) => ({
          id: x.id,
          appointment_datetime: x.appointment_datetime,
          status: x.status,
          contacto: nombre(x.contacts),
        }))
      )
      setVentas((v.data ?? []) as unknown as FilaVenta[])
      if (soloAgenda) return
      // Mis comisiones: filas ya generadas por el motor (D8 reservas y D9 veto se aplican al generar);
      // aquí se repite el veto en lectura, igual que Comisiones. Un fallo deja «—», no rompe «Mi día».
      const { data: cm, error: ce } = await leerTodas(() =>
        sb
          .from('commissions')
          .select(
            'id, commission_amount, direction, status, liquidation_month, created_at, users!commissions_user_id_fkey(pays_commissions)'
          )
          .eq('tenant_id', tenantId)
          .eq('user_id', userId)
          .order('id')
      )
      if (!vivo || ce) return
      setComisiones(
        (
          (cm ?? []) as unknown as (CommissionDashboardRow & { users?: { pays_commissions?: boolean } | null })[]
        ).filter((r) => r.users?.pays_commissions !== false)
      )
    })()
    return () => {
      vivo = false
    }
  }, [columna, rol, tenantId, userId, soloAgenda])

  const resumen = useMemo(() => (citas ? resumenMiDia(citas) : null), [citas])
  const misVentas = useMemo(
    () =>
      (ventas ?? []).filter((s) =>
        cuentaComoVenta({ ...s, payment_plan_method: metodoDePlan(s as { payment_plans?: unknown }) } as never)
      ),
    [ventas]
  )

  const comision = useMemo(() => (comisiones ? commissionSettlementSummary(comisiones) : null), [comisiones])
  const tasas = useMemo(() => (citas ? tasasMiDia(citas, misVentas.length) : null), [citas, misVentas.length])

  if (!columna) return null
  if (error) {
    return (
      <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-400">
        No se pudo cargar «Mi día». Recarga la página; tus datos no se han perdido.
      </p>
    )
  }

  const agendas = `/${tenant}/crm/agendas`
  const total = misVentas.reduce((a, s) => a + Number(s.gross_amount ?? 0), 0)
  const cargando = resumen === null

  return (
    <section
      aria-label="Mi día"
      className={
        soloAgenda
          ? cn('grid items-start gap-4 lg:grid-cols-2', !!resumen?.porMarcar.length && 'xl:grid-cols-3')
          : 'space-y-4'
      }
    >
      {!soloAgenda && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <KPICard title="Hoy" value={cargando ? '—' : String(resumen.hoy.length)} description="llamadas agendadas" />
          <KPICard
            title="Por marcar"
            value={cargando ? '—' : String(resumen.porMarcar.length)}
            description="ya pasadas, sin asistencia"
            tone={!cargando && resumen.porMarcar.length > 0 ? 'aviso' : undefined}
          />
          <KPICard
            title="Próximos 7 días"
            value={cargando ? '—' : String(resumen.proximas7.length)}
            description="llamadas"
          />
          <KPICard
            title="Mis ventas del mes"
            value={ventas === null ? '—' : String(misVentas.length)}
            description={ventas === null ? '' : formatCurrency(total)}
          />
          <KPICard
            title="Mi comisión del mes"
            value={comision === null ? '—' : formatCurrency(comision.toApprove + comision.readyToPay + comision.paid)}
            description={
              comision === null
                ? ''
                : `pagada ${formatCurrency(comision.paid)} · por pagar ${formatCurrency(comision.readyToPay)} · por aprobar ${formatCurrency(comision.toApprove)}`
            }
          />
          <KPICard
            title="Show / cierre"
            value={
              tasas === null
                ? '—'
                : `${tasas.show === null ? '—' : formatPercent(tasas.show, 0)} / ${tasas.cierre === null ? '—' : formatPercent(tasas.cierre, 0)}`
            }
            description="show (45 d) · cierre sobre asistidas del mes"
          />
        </div>
      )}

      {resumen && resumen.porMarcar.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              {resumen.porMarcar.length === 1 ? 'Te falta' : 'Te faltan'} {resumen.porMarcar.length} por marcar (asistió
              / no asistió)
            </h3>
            <Link href={agendas} className="text-xs font-medium text-brand-400 underline-offset-2 hover:underline">
              Abrir Agendas
            </Link>
          </div>
          <ul className="mt-2 divide-y divide-border/60 text-sm">
            {resumen.porMarcar.slice(0, 6).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2">
                <span className="min-w-0 truncate text-foreground max-sm:basis-full">{c.contacto ?? 'Sin nombre'}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {fechaCorta(c.appointment_datetime)} · {hora(c.appointment_datetime)}
                </span>
                <span className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    disabled={marcando === c.id}
                    onClick={() => marcar(c.id, 'show')}
                    className="rounded border border-emerald-500/40 px-3 py-0.5 text-xs max-sm:min-h-10 text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-50"
                  >
                    Asistió
                  </button>
                  <button
                    type="button"
                    disabled={marcando === c.id}
                    onClick={() => marcar(c.id, 'no_show')}
                    className="rounded border border-red-500/40 px-3 py-0.5 text-xs max-sm:min-h-10 text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    No asistió
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {errorMarca && (
            <p role="alert" className="mt-2 text-xs text-red-400">
              {errorMarca}
            </p>
          )}
          {resumen.porMarcar.length > 6 && (
            <p className="mt-2 text-xs text-muted-foreground">y {resumen.porMarcar.length - 6} más en Agendas.</p>
          )}
        </div>
      )}

      {resumen && (
        <div className="rounded-lg border border-border p-4">
          <h3 className="text-sm font-semibold text-foreground">
            Hoy{soloAgenda && resumen.hoy.length > 0 ? ` (${resumen.hoy.length})` : ''}
          </h3>
          {resumen.hoy.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">No tienes llamadas agendadas hoy.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border/60 text-sm">
              {resumen.hoy.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="truncate text-foreground">{c.contacto ?? 'Sin nombre'}</span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {hora(c.appointment_datetime)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {soloAgenda && resumen && (
        <div className="rounded-lg border border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">Próximos 7 días ({resumen.proximas7.length})</h3>
            <Link href={agendas} className="text-xs font-medium text-brand-400 underline-offset-2 hover:underline">
              Abrir Agendas
            </Link>
          </div>
          {resumen.proximas7.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">No tienes llamadas en los próximos 7 días.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border/60 text-sm">
              {resumen.proximas7.slice(0, 6).map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="truncate text-foreground">{c.contacto ?? 'Sin nombre'}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {fechaCorta(c.appointment_datetime)} · {hora(c.appointment_datetime)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {resumen.proximas7.length > 6 && (
            <p className="mt-2 text-xs text-muted-foreground">y {resumen.proximas7.length - 6} más en Agendas.</p>
          )}
        </div>
      )}
    </section>
  )
}
