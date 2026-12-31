'use client'

import { CuantoHaVuelto, EmbudoCinta, Tarjeta, costeMedio } from '@/components/marketing/graficas'
import { sinDecimales } from '@/components/cobros/tabla'
import { Skeleton } from '@/components/ui/skeleton'
import type { CobradoAtribuido } from '@/lib/hooks/useCobradoAtribuido'
import { pasoEtapa, totalesMeta, type FilaCampana } from '@/lib/marketing/retorno'
import { formatPercent } from '@/lib/utils'

const pct = (n: number) => formatPercent(n, 0)

/** Las dos preguntas de Campañas: qué ha vuelto de lo gastado, y dónde se queda la gente por el camino. */
export function ResumenCampanas({ filas, estado }: { filas: FilaCampana[]; estado: CobradoAtribuido['estado'] }) {
  if (estado === 'cargando')
    return (
      <div className="grid gap-4 lg:grid-cols-2" aria-label="Calculando lo cobrado">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    )
  if (estado === 'error')
    return (
      <p role="alert" className="dashboard-card p-5 text-sm text-muted-foreground">
        No se pudo leer qué llamadas y cobros trajo cada campaña. Abajo tienes el gasto y los leads. Recarga la página
        para volver a intentarlo.
      </p>
    )
  const t = totalesMeta(filas)
  const hayManuales = filas.some((f) => !f.esMeta)
  const decididas = t.asistieron + t.noShows
  return (
    <div>
      <div className="grid gap-4 lg:grid-cols-[1.05fr_1fr]">
        <Tarjeta
          titulo="Por cada euro, cuánto ha vuelto"
          nota={`${sinDecimales(t.gasto)} gastados · ${sinDecimales(t.cobrado)} cobrados · ${sinDecimales(t.facturado)} facturados`}
        >
          <CuantoHaVuelto filas={filas} />
        </Tarjeta>
        <Tarjeta
          titulo="Del anuncio a la venta"
          nota={
            t.gasto > 0 && t.asistieron > 0 ? `${costeMedio(t.gasto / t.asistieron)} por llamada asistida` : undefined
          }
        >
          <EmbudoCinta
            etapas={[
              {
                nombre: 'Leads',
                valor: t.leads,
                detalle: t.leads > 0 && t.gasto > 0 ? `${costeMedio(t.gasto / t.leads)} cada uno` : '—',
              },
              { nombre: 'Agendas', valor: t.agendas, detalle: pasoEtapa(t.agendas, t.leads, 'de los leads', pct) },
              {
                nombre: 'Asistieron',
                valor: t.asistieron,
                detalle: decididas > 0 ? `${pct((t.asistieron / decididas) * 100)} de asistencia` : '—',
              },
              {
                nombre: 'Compraron',
                valor: t.ventas,
                detalle: pasoEtapa(t.ventas, t.asistieron, 'de asistentes', pct),
              },
            ]}
          />
        </Tarjeta>
      </div>
      {hayManuales && (
        <p className="mt-2 text-xs text-muted-foreground">
          Las gráficas solo cuentan Meta: en las campañas manuales no se sabe qué llamadas y cobros trajo cada una.
        </p>
      )}
    </div>
  )
}
