// Agregaciones puras para el centro de mando (dashboard, ranking, atribución, objetivos).
// Sin I/O: reciben filas crudas de Supabase y devuelven datos listos para pintar.

import { businessToday } from '@/lib/dates/business'
import { esOrigenDeRegistro, etiquetaDeCanal, SIN_CANAL } from '@/lib/contacts/canal-alias'
import { isAttended, isCancelled, isNoShow } from '@/lib/appointments/status'
import { esReservaAbierta } from '@/lib/metrics/agregados'
import { medirKpisVenta, type KpisVenta } from '@/lib/metrics/kpis-venta'
import { inPeriod, type PeriodRange } from '@/lib/filters/period'
import { esSenalMeta, resolveMetaAttribution, utmLegible, type MetaAttributionCatalog } from '@/lib/meta/ad-attribution'

/**
 * FECHA REAL DE UN LEAD — para el filtro de periodo de cualquier métrica de leads.
 *
 * `created_at` es cuándo la fila entró en esta base (la importación histórica de GHL estampó
 * todas las filas el mismo día), NO cuándo llegó el lead. La fecha de negocio vive en:
 *   1. `first_seen_at` — el importador la guarda desde GHL `dateAdded` (history-sync).
 *   2. `first_contact_at` — primer contacto registrado en la app.
 *   3. `created_at` — la fila nació en la app (alta manual, webhooks en vivo): sí es fecha real.
 * Se devuelve SIEMPRE un valor no nulo para que un lead importado sin fecha jamás desaparezca
 * de los totales: peor mostrarlo en un mes equivocado que perderlo del cómputo total.
 */
export function leadDate(c: {
  first_seen_at?: string | null
  first_contact_at?: string | null
  created_at?: string | null
}): string {
  return c.first_seen_at || c.first_contact_at || c.created_at || ''
}

export type SaleRow = {
  id: string
  gross_amount: number | string
  status: string
  sale_date: string | null
  closer_id: string | null
  setter_id: string | null
  contact_id: string | null
  product_id?: string | null
  /**
   * Datos de RESERVA. Opcionales porque no todas las pantallas los piden todavía, pero sin ellos
   * una reserva abierta es indistinguible de una venta: quien consulte `sales` para estas
   * funciones tiene que traerlos (`reservation_completed_at, payment_plans(method)`). Hay un test
   * que lo comprueba consulta a consulta.
   */
  reservation_completed_at?: string | null
  payment_plan_method?: string | null
  /** Número de pagos del plan: 1 = pago único (PIF). `null` si no viene. */
  payment_plan_payments?: number | null
  /** El embed crudo de PostgREST, antes de aplanarlo con `metodoDePlan`. */
  payment_plans?: unknown
}
export type CollectionRow = {
  id?: string
  payment_reference?: string | null
  sale_id: string
  gross_amount: number | string
  collected_at: string | null
  status: string
}
export type AttributionRow = {
  contact_id: string
  source: string | null
  utm_source: string | null
  utm_campaign: string | null
  utm_content: string | null
  is_primary: boolean
  // Relación estructurada contacto→colaborador (FK a collaborator_profiles). null = directo.
  collaborator_id?: string | null
  // Último toque conocido (el primero vive en `source`/`utm_source`). Solo hace falta para el modelo
  // «último toque» de funnelBySource.
  last_utm_source?: string | null
  // Campos del PRIMER y ÚLTIMO toque completos (campaign/content, no solo source) y sus marcas de
  // tiempo — solo hacen falta para el reparto multi-touch de funnelMultiToque(). `contact_attributions`
  // guarda exactamente dos toques por contacto (primero y último), nunca el historial completo
  // intermedio: por eso el reparto es entre ESOS DOS, no un modelo lineal de N toques — sería
  // fabricar puntos que no se registraron.
  first_utm_campaign?: string | null
  first_utm_content?: string | null
  first_touch_at?: string | null
  last_utm_campaign?: string | null
  last_utm_content?: string | null
  last_touch_at?: string | null
}
export type AppointmentRow = {
  appointment_datetime: string | null
  status: string
  setter_id: string | null
  closer_id: string | null
  contact_id?: string | null
  offered?: boolean | null
}
export type UserRow = { id: string; full_name: string; role?: string | null }

// Una venta cuenta para facturación si no está anulada/devuelta del todo.
export const ACTIVE_SALE_STATUSES = ['active', 'partial_refund']
export const isActiveSale = (s: { status: string }) => ACTIVE_SALE_STATUSES.includes(s.status)

/**
 * ¿Cuenta esta fila como VENTA de negocio?
 *
 * Estado activo Y que no sea una reserva todavía abierta. La segunda mitad es la decisión D8 de
 * `docs/MONEY.md`: quien paga la seña y no completa el pago no es cliente, no factura y no
 * comisiona. `lib/metrics/agregados.ts` ya lo aplicaba —y el motor de comisiones también—, pero
 * este módulo, que es el que alimenta el Dashboard, el ranking, el P&L y la IA, solo miraba el
 * estado. El resultado era que la MISMA reserva salía como 0 ventas en un sitio y como 1 venta,
 * con su importe completo, en otro (auditoría F03).
 *
 * El predicado de reserva NO se reescribe aquí: se importa el canónico. Dos definiciones de lo
 * mismo es exactamente cómo nació esta discrepancia.
 */
export const cuentaComoVenta = (
  s: { status: string } & Partial<Pick<SaleRow, 'reservation_completed_at' | 'payment_plan_method'>>
) =>
  isActiveSale(s) &&
  !esReservaAbierta({
    payment_plan_method: s.payment_plan_method ?? null,
    reservation_completed_at: s.reservation_completed_at ?? null,
  })
const isCollected = (c: { status: string }) => c.status === 'collected'
export const num = (x: number | string | null | undefined) => Number(x ?? 0)
// 'YYYY-MM' — exportada: la clasificación nuevo vs recurrente y las series de cash por mes la
// necesitan fuera de este módulo (dashboard, resumen financiero).
export const ymOf = (d: string | null | undefined) => (d ? String(d).slice(0, 7) : '') // 'YYYY-MM'
const dayOf = (d: string | null | undefined) => (d ? String(d).slice(0, 10) : '') // 'YYYY-MM-DD'

/**
 * Canal del toque para las tablas por fuente.
 *
 * `source` describe quién CREÓ la fila (typeform, calendly, la importación de GHL) y no cómo llegó la
 * persona: mientras mandaba, un lead de Meta salía como «typeform» y uno de una colaboradora como
 * «tiktok». Si el valor es de registro se usa el toque (`utm_source`); si tampoco hay toque, el lead
 * queda en el hueco `SIN_CANAL` (un hueco no es un cero). El ID numérico de campaña de Meta se pinta
 * como «Meta Ads»: es tráfico de pago, no un canal con nombre legible.
 */
const labelSource = (a?: { source: string | null; utm_source: string | null }) => {
  const fuente = (a?.source ?? '').trim()
  const toque = (a?.utm_source ?? '').trim()
  const canal = fuente && !esOrigenDeRegistro(fuente) ? fuente : toque && !esOrigenDeRegistro(toque) ? toque : ''
  return (canal ? etiquetaDeCanal(canal) : '') || SIN_CANAL
}

/**
 * Etiqueta de la fuente que pintan las métricas (Actividad por fuente, embudo por fuente).
 *
 * Cuando la atribución estructurada nombra una COLABORADORA (`contact_attributions.collaborator_id`),
 * la etiqueta ES esa persona: llevar al lead es el trabajo que las métricas deben acertar a mostrar,
 * y leérselo bajo el canal crudo («instagram», «ficha»…) esconde su atribución, sus agendas y sus
 * ventas detrás de una etiqueta que no es de ella. Los rankings por persona (TeamRanking,
 * AgendasPorPersona) ya la nombraban; aquí la tabla por FUENTE hace lo mismo.
 *
 * Sin nombre legible queda «Colaboradora» a secas: la relación es cierta, el nombre no se inventa
 * (mismo convenio que `nameOf… || 'Colaborador'` en ventasPorColaborador).
 */
export type EtiquetaFuenteOpts = { nombresColaboradora?: Map<string, string> }
export function etiquetaDeFuente(
  row: Pick<AttributionRow, 'source' | 'utm_source' | 'collaborator_id'> | undefined,
  opts?: EtiquetaFuenteOpts
): string {
  if (row?.collaborator_id) {
    const nombre = opts?.nombresColaboradora?.get(row.collaborator_id)
    return nombre ? `Colaboradora: ${nombre}` : 'Colaboradora'
  }
  return labelSource(row)
}

// --- Meses ---
export function lastNMonths(n: number, refYm: string): string[] {
  const [y, m] = refYm.split('-').map(Number)
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1))
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  return out
}
export function prevMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 2, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1, 1))
  return d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit', timeZone: 'UTC' })
}

// --- KPIs de un mes concreto ---
export function monthlyKpis(sales: SaleRow[], collections: CollectionRow[], ym: string) {
  const monthSales = sales.filter((s) => cuentaComoVenta(s) && ymOf(s.sale_date) === ym)
  const gross = monthSales.reduce((acc, s) => acc + num(s.gross_amount), 0)
  const count = monthSales.length
  const cash = collections
    .filter((c) => isCollected(c) && ymOf(c.collected_at) === ym)
    .reduce((acc, c) => acc + num(c.gross_amount), 0)
  return { gross, count, cash, avgTicket: count ? gross / count : 0 }
}

/** KPIs financieros del rango activo. Booked se fecha por venta y collected por cobro (MONEY D1). */
export function periodKpis(sales: SaleRow[], collections: CollectionRow[]) {
  const activeSales = sales.filter(cuentaComoVenta)
  const gross = activeSales.reduce((acc, sale) => acc + num(sale.gross_amount), 0)
  const count = activeSales.length
  const collected = collections.filter(isCollected)
  const cash = collected.reduce((acc, collection) => acc + num(collection.gross_amount), 0)
  const salesWithCash = new Set(collected.map((collection) => collection.sale_id)).size
  const customers = new Set(
    activeSales.map((sale) => (sale.contact_id ? `contact:${sale.contact_id}` : `sale:${sale.id}`))
  ).size
  return {
    gross,
    count,
    cash,
    avgTicket: customers ? gross / customers : 0,
    avgCash: salesWithCash ? cash / salesWithCash : 0,
  }
}

export type FinancialTrendPoint = { date: string; amount: number; cash: number }

const isoDay = (value: string | null | undefined) => (value ? String(value).slice(0, 10) : '')
const isoMonth = (value: string | null | undefined) => (value ? String(value).slice(0, 7) : '')

/**
 * Serie de facturación y cash del MISMO rango que las tarjetas. Hasta 45 días conserva detalle
 * diario; para periodos mayores agrupa por mes para mantener una gráfica legible.
 */
export function financialTrend(
  sales: SaleRow[],
  collections: CollectionRow[],
  range: PeriodRange,
  canonicalCashByDay?: Map<string, number>
): { points: FinancialTrendPoint[]; granularity: 'día' | 'mes' } {
  const saleDates = sales
    .filter(cuentaComoVenta)
    .map((sale) => isoDay(sale.sale_date))
    .filter(Boolean)
  const cashDates = collections
    .filter(isCollected)
    .map((row) => isoDay(row.collected_at))
    .filter(Boolean)
  const availableDates = [...saleDates, ...(canonicalCashByDay ? [...canonicalCashByDay.keys()] : cashDates)].sort()
  // En la zona del negocio, no en la del navegador: fuera de la península el mes empezaba un día antes.
  const from = range.from ? businessToday(range.from) : availableDates[0]
  const requestedTo = range.to ? businessToday(range.to) : availableDates.at(-1)
  const today = businessToday()
  const to = requestedTo && requestedTo > today ? today : requestedTo
  if (!from || !to || from > to) return { points: [], granularity: 'día' }

  const durationDays = Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  const daily = durationDays <= 45
  const values = new Map<string, { amount: number; cash: number }>()
  const keyOf = daily ? isoDay : isoMonth

  for (const sale of sales) {
    if (!cuentaComoVenta(sale) || !inPeriod(sale.sale_date, range)) continue
    const key = keyOf(sale.sale_date)
    const current = values.get(key) ?? { amount: 0, cash: 0 }
    current.amount += num(sale.gross_amount)
    values.set(key, current)
  }
  for (const collection of canonicalCashByDay ? [] : collections) {
    if (!isCollected(collection) || !inPeriod(collection.collected_at, range)) continue
    const key = keyOf(collection.collected_at)
    const current = values.get(key) ?? { amount: 0, cash: 0 }
    current.cash += num(collection.gross_amount)
    values.set(key, current)
  }

  if (canonicalCashByDay)
    for (const [date, cash] of canonicalCashByDay) {
      const key = keyOf(date)
      const current = values.get(key) ?? { amount: 0, cash: 0 }
      current.cash += cash
      values.set(key, current)
    }
  const points: FinancialTrendPoint[] = []
  const cursor = new Date(`${daily ? from : `${from.slice(0, 7)}-01`}T00:00:00Z`)
  const end = new Date(`${daily ? to : `${to.slice(0, 7)}-01`}T00:00:00Z`)
  while (cursor <= end) {
    const iso = cursor.toISOString()
    const key = daily ? iso.slice(0, 10) : iso.slice(0, 7)
    const value = values.get(key) ?? { amount: 0, cash: 0 }
    const date = cursor.toLocaleDateString(
      'es-ES',
      daily ? { day: '2-digit', month: 'short', timeZone: 'UTC' } : { month: 'short', year: '2-digit', timeZone: 'UTC' }
    )
    points.push({ date, ...value })
    if (daily) cursor.setUTCDate(cursor.getUTCDate() + 1)
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1)
  }
  return { points, granularity: daily ? 'día' : 'mes' }
}

export function pctDelta(curr: number, prev: number): number | null {
  if (!prev) return null
  return ((curr - prev) / prev) * 100
}

// --- Series por mes (para gráficas) ---
export function revenueByMonth(sales: SaleRow[], months: string[]) {
  return months.map((ym) => ({
    date: monthLabel(ym),
    amount: sales
      .filter((s) => cuentaComoVenta(s) && ymOf(s.sale_date) === ym)
      .reduce((acc, s) => acc + num(s.gross_amount), 0),
  }))
}

// --- Ranking del equipo ---
export type RankRow = { userId: string; name: string; sales: number; gross: number; cash: number }
export function teamRanking(
  sales: SaleRow[],
  collections: CollectionRow[],
  users: UserRow[],
  role: 'closer' | 'setter'
): RankRow[] {
  const nameOf = new Map(users.map((u) => [u.id, u.full_name]))
  // SIN filtro por rol: la venta ya lleva su closer/setter asignado y quien cierra puede tener
  // rol admin (caso real: Claudia cierra con rol admin en WDC — filtrarla borraba al closer con
  // más ventas del ranking). Si un setter cierra puntualmente, su venta se le contabiliza: es
  // su trabajo real del periodo, no un error de datos.
  const saleOwner = new Map<string, string | null>() // sale_id -> userId del rol
  const agg = new Map<string, RankRow>()
  const ensure = (id: string) =>
    agg.get(id) ??
    agg.set(id, { userId: id, name: nameOf.get(id) || 'Sin asignar', sales: 0, gross: 0, cash: 0 }).get(id)!

  for (const s of sales) {
    const owner = role === 'closer' ? s.closer_id : s.setter_id
    saleOwner.set(s.id, owner)
    if (!owner || !cuentaComoVenta(s)) continue
    const row = ensure(owner)
    row.sales += 1
    row.gross += num(s.gross_amount)
  }
  for (const c of collections) {
    if (!isCollected(c)) continue
    const owner = saleOwner.get(c.sale_id)
    if (!owner) continue
    const row = ensure(owner)
    row.cash += num(c.gross_amount)
  }
  return Array.from(agg.values()).sort((a, b) => b.gross - a.gross)
}

// --- Atribución por fuente / anuncio ---
export type AttribRow = { source: string; leads: number; sales: number; gross: number; convRate: number }
export function attributionBySource(
  contactIds: string[],
  attributions: AttributionRow[],
  sales: SaleRow[],
  opts?: EtiquetaFuenteOpts
): AttribRow[] {
  // fuente principal por contacto (is_primary si existe, si no la primera)
  const bySource = new Map<string, AttribRow>()
  const contactSource = new Map<string, string>()
  const primaryFirst = [...attributions].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
  for (const a of primaryFirst) {
    if (!contactSource.has(a.contact_id)) contactSource.set(a.contact_id, etiquetaDeFuente(a, opts))
  }
  const ensure = (src: string) =>
    bySource.get(src) ?? bySource.set(src, { source: src, leads: 0, sales: 0, gross: 0, convRate: 0 }).get(src)!

  for (const cid of contactIds) ensure(contactSource.get(cid) || SIN_CANAL).leads += 1
  for (const s of sales) {
    if (!cuentaComoVenta(s) || !s.contact_id) continue
    const src = contactSource.get(s.contact_id) || SIN_CANAL
    const row = ensure(src)
    row.sales += 1
    row.gross += num(s.gross_amount)
  }
  bySource.forEach((row) => {
    row.convRate = row.leads ? (row.sales / row.leads) * 100 : 0
  })
  return Array.from(bySource.values()).sort((a, b) => b.gross - a.gross)
}

// --- Agendas por setter (agendadas, shows, % show) ---
export type SetterAgendaRow = {
  userId: string
  name: string
  /** Citas asignadas a esta persona en el periodo, pasadas o futuras. */
  total: number
  shows: number
  noShows: number
  /** Ni asistida ni no asistida ni cancelada: todavía no se sabe qué pasó. */
  sinResolver: number
  /**
   * % de asistencia sobre las citas RESUELTAS. `null` = ninguna resuelta todavía, que no es un 0.
   *
   * POR QUÉ SOBRE LAS RESUELTAS (visto en producción el 25-sep). Se dividía entre el total: una
   * persona con 68 agendas, 34 asistidas y CERO no-shows aparecía con «50% show». Los otros 34 no
   * faltaron a nada — nadie los ha marcado todavía. La definición canónica
   * (`lib/metrics/agregados.ts`) mide solo lo resuelto por esto mismo: un 0% inventado es un
   * problema inventado, y aquí era medio equipo pareciendo la mitad de bueno de lo que es.
   */
  showRate: number | null
}
export function setterAgendaStats(appointments: AppointmentRow[], users: UserRow[]): SetterAgendaRow[] {
  const nameOf = new Map(users.map((u) => [u.id, u.full_name]))
  // SIN filtro por rol (misma razón que teamRanking): la agenda ya lleva a la persona asignada.
  const map = new Map<string, SetterAgendaRow>()
  for (const a of appointments) {
    if (!a.setter_id) continue
    const row =
      map.get(a.setter_id) ??
      map
        .set(a.setter_id, {
          userId: a.setter_id,
          name: nameOf.get(a.setter_id) || 'Sin asignar',
          total: 0,
          shows: 0,
          noShows: 0,
          sinResolver: 0,
          showRate: null,
        })
        .get(a.setter_id)!
    row.total += 1
    // `isAttended`, no `status === 'show'`: 'completed' también es asistir, y contarlo como no
    // resuelto hundía el ratio de quien cierra la llamada marcándola completada.
    if (isAttended(a.status)) row.shows += 1
    else if (isNoShow(a.status)) row.noShows += 1
    else if (!isCancelled(a.status)) row.sinResolver += 1
  }
  map.forEach((r) => {
    const resueltas = r.shows + r.noShows
    r.showRate = resueltas > 0 ? (r.shows / resueltas) * 100 : null
  })
  return Array.from(map.values()).sort((a, b) => b.total - a.total)
}

// --- Embudo completo por fuente: lead → agenda → venta (para adscripción) ---
export type FunnelRow = {
  source: string
  leads: number
  appointments: number
  sales: number
  gross: number
  leadToAppt: number
  apptToSale: number
  leadToSale: number
}
/**
 * MODELO DE ATRIBUCIÓN. `primer` (por defecto, lo que siempre se ha mostrado) reparte cada lead entre
 * el canal que lo trajo; `ultimo` entre el último toque conocido (el que remata). Ninguno es «el
 * bueno»: el primero dice quién capta, el segundo quién cierra, y comparar los dos enseña qué canales
 * solo remata y cuáles captan de verdad. Un lead con un único toque sale igual en los dos modelos, y si
 * no hay último toque registrado se usa el primero (no se inventa un canal).
 */
export type ModeloAtribucion = 'primer' | 'ultimo'

export function funnelBySource(
  contactIds: string[],
  attributions: AttributionRow[],
  sales: SaleRow[],
  appointments: AppointmentRow[],
  modelo: ModeloAtribucion = 'primer',
  opts?: EtiquetaFuenteOpts
): FunnelRow[] {
  const contactSource = new Map<string, string>()
  const primaryFirst = [...attributions].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
  for (const a of primaryFirst) {
    if (contactSource.has(a.contact_id)) continue
    // Mismo filtro que el primer toque: un «ghl» como último toque describe el sistema, no el canal.
    const ultimo =
      modelo === 'ultimo' ? labelSource({ source: null, utm_source: (a.last_utm_source ?? '').trim() || null }) : null
    contactSource.set(a.contact_id, ultimo && ultimo !== SIN_CANAL ? ultimo : etiquetaDeFuente(a, opts))
  }
  const srcOf = (cid?: string | null) => (cid && contactSource.get(cid)) || SIN_CANAL

  const map = new Map<string, FunnelRow>()
  const ensure = (s: string) =>
    map.get(s) ??
    map
      .set(s, { source: s, leads: 0, appointments: 0, sales: 0, gross: 0, leadToAppt: 0, apptToSale: 0, leadToSale: 0 })
      .get(s)!

  for (const cid of contactIds) ensure(srcOf(cid)).leads += 1
  for (const a of appointments) ensure(srcOf(a.contact_id)).appointments += 1
  for (const s of sales) {
    if (!cuentaComoVenta(s)) continue
    const row = ensure(srcOf(s.contact_id))
    row.sales += 1
    row.gross += num(s.gross_amount)
  }
  map.forEach((r) => {
    r.leadToAppt = r.leads ? (r.appointments / r.leads) * 100 : 0
    r.apptToSale = r.appointments ? (r.sales / r.appointments) * 100 : 0
    r.leadToSale = r.leads ? (r.sales / r.leads) * 100 : 0
  })
  return Array.from(map.values()).sort((a, b) => b.gross - a.gross)
}

export type FunnelTotals = {
  leads: number
  appointments: number
  sales: number
  leadToAppt: number
  apptToSale: number
  leadToSale: number
}

// Colapsa el desglose por fuente de funnelBySource() en un único funnel agregado
// (Leads → Agendas → Ventas) para el resumen ejecutivo del Dashboard.
export function aggregateFunnel(rows: FunnelRow[]): FunnelTotals {
  const leads = rows.reduce((sum, r) => sum + r.leads, 0)
  const appointments = rows.reduce((sum, r) => sum + r.appointments, 0)
  const sales = rows.reduce((sum, r) => sum + r.sales, 0)
  return {
    leads,
    appointments,
    sales,
    leadToAppt: leads ? (appointments / leads) * 100 : 0,
    apptToSale: appointments ? (sales / appointments) * 100 : 0,
    leadToSale: leads ? (sales / leads) * 100 : 0,
  }
}

// --- Desglose por CAMPAÑA Y ANUNCIO exactos (no solo canal) ---
//
// funnelBySource agrupa por fuente genérica (Meta/Instagram/Orgánico) — suficiente para ver qué
// CANAL funciona, pero no para decidir qué anuncio concreto escalar o cortar. Este desglose usa
// el mismo resolvedor que ya traduce IDs de Meta a nombres reales en el detalle de cada cita
// (lib/meta/ad-attribution.ts, con el respaldo de utm_content cuando no hay ad_id de un toque
// real) para que el Dashboard sepa, no solo "vino de Meta", sino DE QUÉ anuncio exactamente.
export type CampaignAdFunnelRow = {
  campaignExternalId: string | null
  campaignName: string | null
  /** Campaña sin resolver contra el catálogo sincronizado: se enseña el crudo, nunca un nombre inventado. */
  campaignResolved: boolean
  adExternalId: string | null
  adName: string | null
  adResolved: boolean
  leads: number
  appointments: number
  sales: number
  gross: number
  leadToSale: number
}

export function funnelByCampaignAndAd(
  contactIds: string[],
  attributions: AttributionRow[],
  sales: SaleRow[],
  appointments: AppointmentRow[],
  catalog: MetaAttributionCatalog
): CampaignAdFunnelRow[] {
  // Mismo criterio que funnelBySource: el toque PRIMARIO manda (es el que decide qué trajo al
  // lead), un contacto con varios toques registrados no se cuenta más de una vez.
  const primaryFirst = [...attributions].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
  const porContacto = new Map<string, { r: ReturnType<typeof resolveMetaAttribution>; a: AttributionRow }>()
  for (const a of primaryFirst) {
    if (porContacto.has(a.contact_id)) continue
    porContacto.set(a.contact_id, { r: resolveMetaAttribution(a, catalog), a })
  }

  // Nombre de campaña/anuncio que SÍ trae el UTM cuando el catálogo de Meta aún no lo resolvió.
  // Solo se usa con señal de Meta (ID de campaña en utm_source o canal Meta): un utm_campaign
  // 'organic' de tráfico directo no se convierte en nombre de campaña.
  const nombreCampana = (r: ReturnType<typeof resolveMetaAttribution>, a: AttributionRow) =>
    r.campaign.name ?? (esSenalMeta(a.utm_source) ? utmLegible(a.utm_campaign) : null)
  const nombreAnuncio = (r: ReturnType<typeof resolveMetaAttribution>, a: AttributionRow) =>
    r.ad.name ?? (esSenalMeta(a.utm_source) ? utmLegible(a.utm_content) : null)

  const SIN_CAMPANA = '__sin_campana__'
  const claveDe = (item: { r: ReturnType<typeof resolveMetaAttribution>; a: AttributionRow } | undefined) =>
    item
      ? `${item.r.campaign.externalId ?? nombreCampana(item.r, item.a) ?? SIN_CAMPANA}::${
          item.r.ad.externalId ?? nombreAnuncio(item.r, item.a) ?? ''
        }`
      : SIN_CAMPANA

  const map = new Map<string, CampaignAdFunnelRow>()
  const ensure = (item: { r: ReturnType<typeof resolveMetaAttribution>; a: AttributionRow } | undefined) => {
    const key = claveDe(item)
    const existing = map.get(key)
    if (existing) return existing
    const r = item?.r
    const a = item?.a
    const row: CampaignAdFunnelRow = {
      campaignExternalId: r?.campaign.externalId ?? null,
      campaignName: item && a ? nombreCampana(item.r, a) : null,
      campaignResolved: r?.campaign.resolved ?? false,
      adExternalId: r?.ad.externalId ?? null,
      adName: item && a ? nombreAnuncio(item.r, a) : null,
      adResolved: r?.ad.resolved ?? false,
      leads: 0,
      appointments: 0,
      sales: 0,
      gross: 0,
      leadToSale: 0,
    }
    map.set(key, row)
    return row
  }

  for (const cid of contactIds) ensure(porContacto.get(cid)).leads += 1
  for (const a of appointments) {
    if (!a.contact_id) continue
    ensure(porContacto.get(a.contact_id)).appointments += 1
  }
  for (const s of sales) {
    if (!cuentaComoVenta(s) || !s.contact_id) continue
    const row = ensure(porContacto.get(s.contact_id))
    row.sales += 1
    row.gross += num(s.gross_amount)
  }
  map.forEach((r) => {
    r.leadToSale = r.leads ? (r.sales / r.leads) * 100 : 0
  })
  return Array.from(map.values()).sort((a, b) => b.gross - a.gross || b.leads - a.leads)
}

// --- Reparto MULTI-TOQUE entre primer y último toque (no un modelo lineal de N toques) ---
//
// `contact_attributions` guarda exactamente DOS toques por contacto (primero y último), nunca el
// historial completo intermedio — por diseño (ver la cabecera de lib/contacts/atribucion.ts).
// Un modelo "lineal" o "U-shaped" de verdad necesita saber CUÁNTOS toques hubo y cuándo cada uno;
// con solo dos puntos, matemáticamente linear/posición/U-shaped COINCIDEN (reparten 50/50 entre
// los dos extremos porque no hay "medio" que repartir). Por eso aquí solo hay dos modelos, los dos
// honestos sobre qué datos usan:
//
//   'reparto': 50/50 fijo. Si el primer y el último toque son el mismo canal (o solo hay uno
//     registrado), ese canal se lleva el 100% — no se inventa un segundo toque que no existe.
//   'decaimiento': el peso depende del tiempo ENTRE los dos toques (semivida de 7 días, el valor
//     por defecto que usan Google Ads y Meta Ads en su propio time-decay). Dos toques el mismo día
//     convergen a 50/50 igual que 'reparto'; cuanto más viejo el primer toque frente al último, más
//     credita al último — un lead que vio un anuncio hace 3 meses y reservó ayer por email no
//     reparte igual que uno que vio el anuncio y reservó el mismo día.
export type ModeloMultiToque = 'reparto' | 'decaimiento'
export type CreditoFuente = { source: string; leads: number; sales: number; gross: number }

const SEMIVIDA_DIAS = 7
function pesosDelReparto(
  modelo: ModeloMultiToque,
  primerAt: string | null | undefined,
  ultimoAt: string | null | undefined
): { primero: number; ultimo: number } {
  if (modelo === 'reparto' || !primerAt || !ultimoAt) return { primero: 0.5, ultimo: 0.5 }
  const gapDias = Math.max(0, (new Date(ultimoAt).getTime() - new Date(primerAt).getTime()) / 86_400_000)
  if (!Number.isFinite(gapDias)) return { primero: 0.5, ultimo: 0.5 }
  // Peso relativo: el último toque es la referencia (1); el primero decae según se aleja de él.
  const pesoPrimero = Math.pow(2, -gapDias / SEMIVIDA_DIAS)
  const total = pesoPrimero + 1
  return { primero: pesoPrimero / total, ultimo: 1 / total }
}

export function funnelMultiToque(
  contactIds: string[],
  attributions: AttributionRow[],
  sales: SaleRow[],
  modelo: ModeloMultiToque = 'reparto'
): CreditoFuente[] {
  const primaryFirst = [...attributions].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
  const porContacto = new Map<string, AttributionRow>()
  for (const a of primaryFirst) if (!porContacto.has(a.contact_id)) porContacto.set(a.contact_id, a)

  const map = new Map<string, CreditoFuente>()
  const ensure = (src: string) => map.get(src) ?? map.set(src, { source: src, leads: 0, sales: 0, gross: 0 }).get(src)!

  const repartoDe = (contactId: string) => {
    const a = porContacto.get(contactId)
    if (!a) return [{ source: SIN_CANAL, peso: 1 }]
    const fuentePrimero = labelSource({ source: a.source, utm_source: a.utm_source })
    const fuenteUltimo = labelSource({ source: null, utm_source: a.last_utm_source ?? null })
    if (fuenteUltimo === SIN_CANAL || fuenteUltimo === fuentePrimero) return [{ source: fuentePrimero, peso: 1 }]
    const pesos = pesosDelReparto(modelo, a.first_touch_at, a.last_touch_at)
    return [
      { source: fuentePrimero, peso: pesos.primero },
      { source: fuenteUltimo, peso: pesos.ultimo },
    ]
  }

  for (const cid of contactIds) {
    for (const { source, peso } of repartoDe(cid)) ensure(source).leads += peso
  }
  for (const s of sales) {
    if (!cuentaComoVenta(s) || !s.contact_id) continue
    for (const { source, peso } of repartoDe(s.contact_id)) {
      const row = ensure(source)
      row.sales += peso
      row.gross += num(s.gross_amount) * peso
    }
  }
  return Array.from(map.values()).sort((a, b) => b.gross - a.gross)
}

// --- Progreso real de un objetivo ---
export type TargetLike = {
  metric_key: string
  scope_type: string
  scope_user_id: string | null
  period_start: string
  period_end: string
  // 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual'. Define la unidad de la ventana móvil.
  period_type?: string | null
}

export type TargetContactRow = {
  created_at?: string | null
  first_seen_at?: string | null
  first_contact_at?: string | null
  lead_status?: string | null
}
export type TargetData = {
  sales: SaleRow[]
  collections: CollectionRow[]
  appointments: AppointmentRow[]
  contacts?: TargetContactRow[]
}
const KPI_VENTA_KEYS: readonly (keyof KpisVenta)[] = [
  'offers_made_pct',
  'pif_rate',
  'cash_collection_ratio',
  'aov',
  'contact_rate',
  'speed_to_lead',
  'booking_rate',
]
type TargetWindow = { start: string; end: string; label: string }

// --- Utilidades de fecha sobre cadenas 'YYYY-MM-DD' (UTC, sin deriva de zona horaria) ---
const pad2 = (n: number) => String(n).padStart(2, '0')
const ymdStr = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
const parseYmd = (s: string) =>
  new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))))
const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MONTHS_ES_LONG = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]
const dayLabel = (d: Date) => `${d.getUTCDate()} ${MONTHS_ES[d.getUTCMonth()]}`

// Devuelve la ventana calendario (unidad) del tipo de periodo que contiene a `dayStr`.
function targetUnitBounds(periodType: string | null | undefined, dayStr: string): TargetWindow {
  const d = parseYmd(dayStr)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  switch (periodType) {
    case 'weekly': {
      const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay() // lunes = 1
      const start = new Date(d)
      start.setUTCDate(d.getUTCDate() - dow + 1)
      const end = new Date(start)
      end.setUTCDate(start.getUTCDate() + 6)
      return { start: ymdStr(start), end: ymdStr(end), label: `${dayLabel(start)} – ${dayLabel(end)}` }
    }
    case 'monthly': {
      const start = new Date(Date.UTC(y, m, 1))
      const end = new Date(Date.UTC(y, m + 1, 0))
      return { start: ymdStr(start), end: ymdStr(end), label: `${MONTHS_ES_LONG[m]} ${y}` }
    }
    case 'quarterly': {
      const q = Math.floor(m / 3)
      const start = new Date(Date.UTC(y, q * 3, 1))
      const end = new Date(Date.UTC(y, q * 3 + 3, 0))
      return { start: ymdStr(start), end: ymdStr(end), label: `T${q + 1} ${y}` }
    }
    case 'annual': {
      return { start: `${y}-01-01`, end: `${y}-12-31`, label: String(y) }
    }
    case 'daily':
    default:
      return { start: dayStr, end: dayStr, label: dayLabel(d) }
  }
}

// Ventana que corresponde a "ahora" (la unidad que contiene a `today`), acotada a la validez del objetivo.
// state: 'upcoming' (aún no empieza), 'active' (en curso), 'ended' (ya terminó su rango de validez).
function targetCurrentWindow(
  t: TargetLike,
  today: string
): { window: TargetWindow; state: 'upcoming' | 'active' | 'ended' } {
  const pt = t.period_type || 'daily'
  if (today < t.period_start) return { window: targetUnitBounds(pt, t.period_start), state: 'upcoming' }
  if (today > t.period_end) return { window: targetUnitBounds(pt, t.period_end), state: 'ended' }
  return { window: targetUnitBounds(pt, today), state: 'active' }
}

// Todas las ventanas (unidades) del objetivo desde period_start hasta period_end. Para el historial.
function targetWindows(t: TargetLike): TargetWindow[] {
  const pt = t.period_type || 'daily'
  const wins: TargetWindow[] = []
  let cursor = t.period_start
  let guard = 0
  while (cursor <= t.period_end && guard < 800) {
    const w = targetUnitBounds(pt, cursor)
    wins.push(w)
    const next = parseYmd(w.end)
    next.setUTCDate(next.getUTCDate() + 1)
    cursor = ymdStr(next)
    guard++
  }
  return wins
}

// Valor de la métrica del objetivo dentro de una ventana [start, end] concreta.
// Devuelve null si la métrica no se puede medir con los datos disponibles (un hueco no es un cero).
function targetValueBetween(t: TargetLike, data: TargetData, start: string, end: string): number | null {
  const inWindow = (d: string | null | undefined) => {
    const day = dayOf(d)
    return !!day && day >= start && day <= end
  }
  const uid = t.scope_user_id
  const userScope = t.scope_type === 'user' && uid
  const matchCloser = (s: SaleRow) => !userScope || s.closer_id === uid
  const matchSetterAppt = (a: AppointmentRow) => !userScope || a.setter_id === uid

  // Los objetivos se miden contra las mismas ventas que enseña el Dashboard: una reserva abierta
  // no puede acercar a nadie a su objetivo de facturación.
  const periodSales = data.sales.filter((s) => cuentaComoVenta(s) && inWindow(s.sale_date) && matchCloser(s))
  const saleIds = new Set(periodSales.map((s) => s.id))

  // KPIs de venta del embudo: reutilizan la fórmula canónica de medirKpisVenta sobre la ventana.
  if ((KPI_VENTA_KEYS as readonly string[]).includes(t.metric_key)) {
    const ownerSale = new Map(data.sales.map((s) => [s.id, s]))
    const kpis = medirKpisVenta({
      ventas: periodSales,
      citas: data.appointments.filter((a) => inWindow(a.appointment_datetime) && matchSetterAppt(a)),
      cobros: data.collections.filter(
        (c) => inWindow(c.collected_at) && (!userScope || ownerSale.get(c.sale_id)?.closer_id === uid)
      ),
      contactos: (data.contacts ?? []).filter((c) => inWindow(leadDate(c))),
    })
    return kpis[t.metric_key as keyof KpisVenta].valor
  }

  switch (t.metric_key) {
    case 'revenue':
      return periodSales.reduce((a, s) => a + num(s.gross_amount), 0)
    case 'sales_count':
      return periodSales.length
    case 'cash_collected': {
      const ownerSale = new Map(data.sales.map((s) => [s.id, s]))
      return data.collections
        .filter((c) => c.status === 'collected' && inWindow(c.collected_at))
        .filter((c) => !userScope || ownerSale.get(c.sale_id)?.closer_id === uid)
        .reduce((a, c) => a + num(c.gross_amount), 0)
    }
    case 'appointments_set':
      return data.appointments.filter((a) => inWindow(a.appointment_datetime) && matchSetterAppt(a)).length
    case 'shows':
      return data.appointments.filter(
        (a) => a.status === 'show' && inWindow(a.appointment_datetime) && matchSetterAppt(a)
      ).length
    case 'conversion_rate': {
      const appts = data.appointments.filter((a) => inWindow(a.appointment_datetime) && matchSetterAppt(a)).length
      return appts ? (saleIds.size / appts) * 100 : 0
    }
    default:
      return 0
  }
}

// Progreso "ahora": valor acumulado dentro de la ventana móvil vigente (hoy / esta semana / este mes…).
// `today` en formato 'YYYY-MM-DD'. Si se omite, evalúa todo el rango de validez (comportamiento antiguo).
export function targetCurrentValue(t: TargetLike, data: TargetData, today?: string): number | null {
  if (!today) return targetValueBetween(t, data, t.period_start, t.period_end)
  const { window } = targetCurrentWindow(t, today)
  return targetValueBetween(t, data, window.start, window.end)
}
