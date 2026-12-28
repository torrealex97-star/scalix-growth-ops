import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { PERMISSIONS, type AppRole } from '@/lib/auth/permissions'
import { esVentaAjenaDeSetter } from '@/lib/auth/acceso-por-propiedad'
import { requireTenant } from '@/lib/auth/requireTenant'
import { contactIdsDeScope, resolverScopeColaborador } from '@/lib/collaborators/scope'
import { businessToday, businessYm } from '@/lib/dates/business'
import { situacionDeVenta, type VentaCartera } from '@/lib/payments/cartera'
import { revisionVigente } from '@/lib/payments/revision-cobro'
import { fetchAllRows } from '@/lib/supabase/paginate'
import type { CobroDeVenta, CuotaDeCalendario } from '@/lib/sales/cuotas-cubiertas'

export const runtime = 'nodejs'

// CARTERA DE COBROS: cada venta viva con lo cobrado, lo vencido y lo que falta. La usan Cobros y Morosidad.
// Va por servidor porque quien reclama (rol Cobros) no lee `sales` con su sesión: sin esto veía las cuotas
// sin nombre.

type Uno<T> = T | T[] | null
const uno = <T>(v: Uno<T> | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))

type VentaFila = {
  id: string
  contact_id: string | null
  gross_amount: number | string
  sale_date: string | null
  setter_id: string | null
  closer_id: string | null
  status: string
  reservation_completed_at: string | null
  contacts: Uno<{ full_name: string | null; email: string | null; phone: string | null }>
  products: Uno<{ name: string }>
  payment_plans: Uno<{
    name: string | null
    method: string | null
    number_of_payments: number | null
    financing_provider: string | null
  }>
  closer: Uno<{ full_name: string | null }>
}
type CobroFila = CobroDeVenta & { sale_id: string; collected_at: string | null }
type CuotaFila = CuotaDeCalendario & { sale_id: string; flagged_delinquent: boolean | null }
type NotaFila = {
  sale_id: string
  note: string
  created_at: string
  created_by: string | null
  users: Uno<{ full_name: string | null }>
}

const VEN_TODO = ['admin', 'director', 'manager', 'cobros']
const VIVAS = ['active', 'partial_refund']

export async function GET(_req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const t = auth.tenantId

  try {
    // SCOPE DE COLABORADOR: solo las personas de SUS contactos atribuidos (§16).
    const contactIds = await contactIdsDeScope(sb, t, await resolverScopeColaborador(sb, auth.userId, t))
    // La leen quienes venden o cobran, y cada colaboradora con su alcance. Nadie más de la subcuenta.
    if (!contactIds && !auth.isSuperAdmin && !PERMISSIONS.canViewPaymentPipeline(auth.role as AppRole)) {
      return NextResponse.json({ error: 'Tu rol no tiene acceso a los cobros.' }, { status: 403 })
    }

    const [ventas, cobros, cuotas, notas] = await Promise.all([
      fetchAllRows<VentaFila>(() =>
        sb
          .from('sales')
          .select(
            'id, contact_id, gross_amount, sale_date, setter_id, closer_id, status, reservation_completed_at, contacts(full_name, email, phone), products(name), payment_plans(name, method, number_of_payments, financing_provider), closer:closer_id(full_name)'
          )
          .eq('tenant_id', t)
          .order('id')
      ),
      fetchAllRows<CobroFila>(() =>
        sb
          .from('collections')
          .select('sale_id, gross_amount, status, collected_at, expected_installment_id')
          .eq('tenant_id', t)
          .eq('status', 'collected')
          .order('id')
      ),
      fetchAllRows<CuotaFila>(() =>
        sb
          .from('sale_expected_installments')
          .select(
            'id, sale_id, installment_number, due_date, expected_gross_amount, status, is_monitoring, flagged_delinquent'
          )
          .eq('tenant_id', t)
          .neq('status', 'cancelled')
          .order('id')
      ),
      fetchAllRows<NotaFila>(() =>
        sb
          .from('payment_follow_ups')
          .select('sale_id, note, created_at, created_by, users(full_name)')
          .eq('tenant_id', t)
          .order('created_at', { ascending: false })
      ),
    ])
    // Un hueco leído como cero daría por moroso a quien ha pagado: si falta una fuente, no hay cartera.
    const fallo = [ventas, cobros, cuotas, notas].find((r) => r.error || r.truncated)
    if (fallo) throw new Error(fallo.error ?? 'Hay más registros de los que caben en una lectura.')

    const cobrosDe = Map.groupBy(cobros.rows, (c) => c.sale_id)
    const cuotasDe = Map.groupBy(cuotas.rows, (q) => q.sale_id)
    const notasDe = Map.groupBy(
      notas.rows.map((n) => ({
        ...n,
        quien: uno(n.users)?.full_name ?? (n.created_by ? 'Alguien' : 'Sistema'),
      })),
      (n) => n.sale_id
    )

    const hoy = businessToday()
    const permitidos = contactIds ? new Set(contactIds) : null
    // Se recorta aquí y no en la pantalla: lo que llega al navegador ya se ha visto.
    const alcance = ventas.rows
      .filter((v) => !permitidos || (v.contact_id && permitidos.has(v.contact_id)))
      .filter((v) => !esVentaAjenaDeSetter(auth, v))
    const veTodo = auth.isSuperAdmin || VEN_TODO.includes(auth.role ?? '')

    const filas: VentaCartera[] = alcance
      .filter((v) => VIVAS.includes(v.status))
      .map((v) => {
        const contacto = uno(v.contacts)
        const plan = uno(v.payment_plans)
        const suyos = cobrosDe.get(v.id) ?? []
        const suyas = cuotasDe.get(v.id) ?? []
        const suyasNotas = notasDe.get(v.id) ?? []
        const nota = suyasNotas[0]
        const propia = veTodo || !!permitidos || v.closer_id === auth.userId || v.setter_id === auth.userId
        const cobradoPorMes: Record<string, number> = {}
        for (const c of suyos) {
          if (!c.collected_at) continue
          const ym = businessYm(new Date(c.collected_at))
          cobradoPorMes[ym] = (cobradoPorMes[ym] ?? 0) + Number(c.gross_amount || 0)
        }
        return {
          ...situacionDeVenta({
            precio: v.gross_amount,
            cobros: suyos,
            cuotas: suyas,
            reservaAbierta: plan?.method === 'reserva' && !v.reservation_completed_at,
            hoy,
          }),
          id: v.id,
          contactId: v.contact_id,
          contacto: contacto?.full_name?.trim() || contacto?.email || 'Sin nombre',
          email: contacto?.email ?? null,
          telefono: propia ? (contacto?.phone ?? null) : null,
          producto: uno(v.products)?.name ?? '—',
          plan: plan?.name ?? null,
          financiera: plan?.financing_provider ?? null,
          pagosDelPlan: plan?.number_of_payments ?? null,
          closer: propia ? (uno(v.closer)?.full_name ?? null) : null,
          fecha: v.sale_date,
          precio: Number(v.gross_amount || 0),
          propia,
          morosas: suyas.filter((q) => q.flagged_delinquent).map((q) => q.id),
          vigiladas: suyas
            .filter((q) => q.is_monitoring && q.status !== 'collected')
            .map((q) => ({
              id: q.id,
              numero: Number(q.installment_number || 0),
              vence: q.due_date,
              importe: Number(q.expected_gross_amount || 0),
              vencida: q.status === 'overdue' || (!!q.due_date && q.due_date < hoy),
            })),
          cobradoPorMes,
          ultimoIntento: nota && propia ? { nota: nota.note, cuando: nota.created_at, quien: nota.quien } : null,
          revision: propia ? revisionVigente(suyasNotas) : null,
        }
      })

    return NextResponse.json({ hoy, ventas: filas, fuera: alcance.length - filas.length })
  } catch (e) {
    console.error('[api/finanzas/control-pagos]', e)
    return NextResponse.json({ error: 'No se pudo leer la cartera de cobros. Vuelve a intentarlo.' }, { status: 500 })
  }
}
