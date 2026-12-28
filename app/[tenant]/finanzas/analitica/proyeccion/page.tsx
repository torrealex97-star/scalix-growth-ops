'use client'

import { Skeleton } from '@/components/ui/skeleton'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, ResponsiveContainer } from 'recharts'
import { TONO, sinDecimales } from '@/components/cobros/tabla'
import { Aviso } from '@/components/marketing/graficas'
import { Degradado, EjeX, EjeY, Globo, Rejilla } from '@/components/os/grafica'
import { Button } from '@/components/ui/button'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { createClient } from '@/lib/supabase/client'
import { Download } from 'lucide-react'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'
import { useCartera } from '@/components/cobros/useCartera'
import { diasDeRetraso } from '@/lib/payments/cartera'
import { downloadCSV } from '@/lib/filters/period'

// Proyección de caja a 30/60/90 días: lo que FALTA por entrar de las cuotas (docs/MONEY.md D14: una cuota cuyo
// dinero ya entró no se proyecta aunque nadie la enlazara) menos las comisiones que se liquidarán en cada
// ventana. Solo lectura. Las cuotas de la financiera no son caja nuestra y no entran.

type CommissionRow = {
  commission_amount: number | string
  direction: string
  status: string
  liquidation_month: string | null
}

const WINDOWS = [30, 60, 90] as const
const num = (x: number | string | null | undefined) => Number(x ?? 0)

export default function ProyeccionPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const cartera = useCartera()
  const [loadingComisiones, setLoading] = useState(true)
  const [commissions, setCommissions] = useState<CommissionRow[]>([])
  const [comisionesEnError, setComisionesEnError] = useState(false)

  useEffect(() => {
    let mounted = true
    const load = async () => {
      setLoading(true)
      const supabase = createClient()
      const res = await supabase
        .from('commissions')
        .select('commission_amount, direction, status, liquidation_month')
        .eq('tenant_id', tenantId)
        .in('status', ['approved', 'pending'])
      if (!mounted) return
      if (res.error) {
        setComisionesEnError(true)
        setCommissions([])
        setLoading(false)
        return
      }
      setComisionesEnError(false)
      setCommissions((res.data as CommissionRow[]) ?? [])
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
  }, [tenantId])

  // Un fallo de lectura NO es «sin cuotas por cobrar»: se declara y la proyección no se pinta.
  const loading = loadingComisiones || cartera.cargando
  const fuentesEnError = [cartera.error && 'cuotas', comisionesEnError && 'comisiones'].filter(Boolean)
  const hoy = cartera.hoy
  const installments = useMemo(
    () =>
      cartera.ventas
        .flatMap((v) => v.cuotas.map((q) => ({ ...q, alumno: v.contacto })))
        .filter((q) => q.estado === 'vencida' || q.estado === 'pendiente')
        .sort((a, b) => (a.vence ?? '9999').localeCompare(b.vence ?? '9999')),
    [cartera.ventas]
  )

  const proj = useMemo(() => {
    const daysFromNow = (d: string | null) => (d ? -diasDeRetraso(d.slice(0, 10), hoy) : null)

    const buckets = WINDOWS.map((w) => {
      const cobros = installments
        .filter((i) => {
          const dd = daysFromNow(i.vence)
          return dd !== null && dd <= w // incluye vencidas (dd<=0) y las que vencen dentro de la ventana
        })
        .reduce((a, i) => a + i.falta, 0)
      // Comisiones a liquidar dentro de la ventana (por liquidation_month)
      const comisiones = commissions
        .filter((c) => {
          const dd = daysFromNow(c.liquidation_month)
          return dd !== null && dd <= w
        })
        .reduce((a, c) => a + (c.direction === 'negative' ? -num(c.commission_amount) : num(c.commission_amount)), 0)
      return { w, cobros, comisiones, neto: cobros - comisiones }
    })

    const overdue = installments
      .filter((i) => {
        const dd = daysFromNow(i.vence)
        return dd !== null && dd < 0
      })
      .reduce((a, i) => a + i.falta, 0)

    // Lo que vence cada semana de las próximas trece (90 días); lo vencido va aparte, nunca mezclado con lo previsto.
    const semanas = Array.from({ length: 13 }, (_, n) => ({ n, importe: 0, cuotas: 0 }))
    let sinFecha = 0
    for (const i of installments) {
      const dd = daysFromNow(i.vence)
      if (dd === null) sinFecha += i.falta
      else if (dd >= 0 && dd <= 90) {
        const s = semanas[Math.min(12, Math.floor(dd / 7))]
        s.importe += i.falta
        s.cuotas += 1
      }
    }
    const inicio = new Date(`${hoy}T12:00:00`)
    const dia = (n: number) => {
      const d = new Date(inicio)
      d.setDate(d.getDate() + n)
      return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
    }
    return {
      buckets,
      overdue,
      sinFecha,
      semanas: semanas.map((s) => ({
        ...s,
        label: dia(s.n * 7),
        hasta: dia(s.n === 12 ? 90 : s.n * 7 + 6),
      })),
    }
  }, [installments, commissions, hoy])

  const handleExport = () => {
    const rows = installments.map((i) => [
      i.vence ?? '',
      i.alumno,
      i.falta.toFixed(2),
      i.estado === 'vencida' ? 'Vencida' : 'Pendiente',
    ])
    downloadCSV('proyeccion_cuotas.csv', ['Vencimiento', 'Cliente', 'Falta por cobrar', 'Estado'], rows)
  }

  const [en30, en60, en90] = proj.buckets
  return (
    <div className="dashboard-surface space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Proyección de caja</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Lo que debería entrar en los próximos 90 días si los clientes pagan sus cuotas
          </p>
        </div>
        <Button variant="outline" onClick={handleExport} disabled={loading || fuentesEnError.length > 0}>
          <Download /> Exportar CSV
        </Button>
      </div>

      {fuentesEnError.length > 0 && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-4" role="alert">
          <p className="text-sm text-red-400">
            No se pudieron leer: {fuentesEnError.join(', ')}. La proyección NO se muestra porque estaría incompleta.
            Recarga cuando la fuente vuelva a responder.
          </p>
        </div>
      )}

      {loading ? (
        <div className="space-y-4" aria-busy>
          <Skeleton className="h-80" />
          <Skeleton className="h-40" />
        </div>
      ) : fuentesEnError.length > 0 ? null : installments.length === 0 ? (
        <div className="dashboard-card p-10 text-center text-sm">
          <p>No hay cuotas por cobrar apuntadas.</p>
          <p className="mt-1 text-muted-foreground">
            No quiere decir que nadie deba nada: solo aparecen las ventas con su calendario de cuotas.
          </p>
        </div>
      ) : (
        <>
          {proj.overdue > 0 && (
            <Aviso
              titulo={`${sinDecimales(proj.overdue)} ya deberían haber entrado`}
              accion={
                <Link href={`/${tenant}/finanzas/morosidad`} className="text-sm text-brand-400 hover:underline">
                  Ver quién debe
                </Link>
              }
            >
              Son cuotas vencidas. Están sumadas en los totales, pero no en las barras.
            </Aviso>
          )}
          <section className="dashboard-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">Qué vence cada semana</h2>
              <span className="text-xs text-muted-foreground">próximos 90 días</span>
            </div>
            <div className="mt-5 h-60" aria-hidden>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={proj.semanas} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                  <defs>
                    <Degradado id="proy-semanas" color={TONO.marca} barra />
                  </defs>
                  <Rejilla />
                  <EjeX dataKey="label" />
                  <EjeY width={52} tickFormatter={(v: number) => formatNumber(v, { notation: 'compact' })} />
                  <Globo
                    barras
                    formatoConPunto={(v, { punto }) => {
                      const n = (punto as { cuotas?: number }).cuotas ?? 0
                      return `${sinDecimales(v)} · ${n === 1 ? '1 cuota' : `${n} cuotas`}`
                    }}
                    etiqueta={(l, p) => `Del ${l} al ${(p as { hasta?: string }).hasta ?? ''}`}
                    colores={{ Vence: TONO.marca }}
                  />
                  <Bar
                    dataKey="importe"
                    name="Vence"
                    fill="url(#proy-semanas)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={34}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="dashboard-card overflow-x-auto">
            <table data-fija className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-border text-2xs uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="px-5 py-3 text-left font-medium">
                    De aquí a
                  </th>
                  {proj.buckets.map((b) => (
                    <th key={b.w} scope="col" className="px-5 py-3 text-right font-medium">
                      {b.w} días
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Debería entrar', en30.cobros, en60.cobros, en90.cobros],
                    ['Comisiones que pagar', -en30.comisiones, -en60.comisiones, -en90.comisiones],
                    ['Te queda', en30.neto, en60.neto, en90.neto],
                  ] as const
                ).map(([nombre, ...v], i) => (
                  <tr
                    key={nombre}
                    className={cn('border-b border-border/50 last:border-0', i === 2 && 'bg-foreground/[0.03]')}
                  >
                    <th scope="row" className={cn('px-5 py-3 text-left', i === 2 ? 'font-semibold' : 'font-normal')}>
                      {nombre}
                    </th>
                    {v.map((n, k) => (
                      <td
                        key={k}
                        className={cn(
                          'px-5 py-3 text-right whitespace-nowrap tabular-nums',
                          i === 1 && 'text-muted-foreground',
                          i === 2 && 'text-base font-semibold',
                          i === 2 && n < 0 && 'text-red-400'
                        )}
                      >
                        {formatCurrency(n || 0)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
              Cada columna incluye la anterior. No resta sueldos, publicidad ni otros gastos, ni cuenta ventas nuevas.
              {proj.sinFecha > 0 && ` Hay ${sinDecimales(proj.sinFecha)} en cuotas sin fecha que no están aquí.`}
            </p>
          </div>
        </>
      )}
    </div>
  )
}
