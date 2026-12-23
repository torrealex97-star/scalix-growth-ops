import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { cargarPanelKpis } from '@/lib/students/kpis-servidor'
import { construirCsvKpis } from '@/lib/students/kpis'

export const runtime = 'nodejs'

// P6 — Exportación CSV de los KPIs por cohorte. Usa la misma carga y el mismo cálculo que el panel:
// lo que se ve es lo que se descarga. Sin `cohorte`, exporta todas las cohortes.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const cohorte = req.nextUrl.searchParams.get('cohorte')
    const carga = await cargarPanelKpis(sb, t.tenantId)
    if (!carga.ok) return NextResponse.json({ error: carga.error }, { status: 500 })
    const fila = cohorte ? (carga.filas.find((f) => f.clave === cohorte) ?? null) : null
    if (cohorte && !fila) {
      return NextResponse.json({ error: 'Cohorte no encontrada' }, { status: 404 })
    }
    const filas = fila ? [fila] : carga.filas
    const csv = construirCsvKpis(filas)
    const dia = carga.generado_en.slice(0, 10)
    // El nombre distingue la exportación de una cohorte de la de todas: mismo día, ficheros distintos.
    const trozo = (valor: string) =>
      valor
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50)
    const nombreArchivo =
      cohorte && fila
        ? `kpis-${trozo(fila.programa) || 'programa'}-${trozo(fila.cohorte ?? 'sin-cohorte') || 'sin-cohorte'}-${dia}.csv`
        : `kpis-cohortes-${dia}.csv`
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${nombreArchivo}"`,
        'Cache-Control': 'no-store',
        'X-Exportacion-Truncada': carga.truncada ? '1' : '0',
      },
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
