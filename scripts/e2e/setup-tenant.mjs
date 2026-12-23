// Aprovisiona el entorno E2E: idempotente, re-ejecutable N veces.
//
//   node scripts/e2e/setup-tenant.mjs
//
// Crea (si no existen):
//   · tenant del CI (por defecto 'qa-e2e-ci'; nunca los de QA manual 'qa-e2e'/'qa-manual')
//   · usuario auth admin@<slug>.test + fila users (rol 'admin') + tenant_members (admin)
//   · producto 'E2E Producto' con plan 'reserva' (300) y plan 'pago completo' (3000)
//   · contactos 'E2E Contacto' y 'E2E Contacto Dos'
//   · custom_field_defs 'E2E Campo Texto' (text) y 'E2E Campo Booleano' (boolean)
//   · colaborador 'colaborador@<slug>.test' con perfil 'E2E-COLAB' en 'pending_contract'
//     + contrato de equipo 'E2E Contrato Colaborador' en 'enviado' (spec de contratos)
//   · cohorte KPI 'E2E Mentoría · E2E Cohort' con una venta real y NPS 2 (NPS -100) para
//     /students/kpis, y sin secretos de webhook entrante guardados (aviso pendiente)
//
// SIEMPRE limpia antes la actividad transaccional del tenant (ventas, cobros, comisiones,
// contratos… FK-safe, ver lib/e2e/limpieza.ts): los specs parten de un tenant sin métricas.
// Credenciales: SOLO el password viene de env (E2E_PASSWORD); nunca se imprime.
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { limpiarActividadTenant } from '../../lib/e2e/limpieza.ts'
import { buscarIdAuth } from '../../lib/e2e/usuario-auth.ts'
import { resolverTenantE2E } from '../../lib/e2e/tenant.ts'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const password = process.env.E2E_PASSWORD
if (!url || !serviceKey || !password) {
  console.error('Faltan NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY o E2E_PASSWORD')
  process.exit(1)
}
const sb = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })

const { slug: SLUG, emailAdmin: EMAIL, emailColaborador: EMAIL_COLAB } = resolverTenantE2E(process.env)

// ── 1. TENANT ────────────────────────────────────────────────────────────────
let tenantId
{
  const { data } = await sb.from('tenants').select('id').eq('slug', SLUG).single()
  if (data) {
    tenantId = data.id
    const { error } = await sb.from('tenants').update({ status: 'active' }).eq('id', tenantId)
    if (error) throw error
  } else {
    const { data: created, error } = await sb
      .from('tenants')
      .insert({ slug: SLUG, name: 'QA E2E CI' })
      .select('id')
      .single()
    if (error) throw error
    tenantId = created.id
  }
}

// ── 2. ROL admin (global) ────────────────────────────────────────────────────
let roleId
{
  const { data } = await sb.from('roles').select('id').eq('key', 'admin').single()
  if (!data) throw new Error("rol 'admin' no existe en la BD")
  roleId = data.id
}

// ── 3. USUARIO auth + users + membership ─────────────────────────────────────
let userId
{
  const existenteId = await buscarIdAuth(sb, EMAIL)
  if (existenteId) {
    userId = existenteId
    await sb.auth.admin.updateUserById(userId, { password, email_confirm: true })
  } else {
    const { data: created, error } = await sb.auth.admin.createUser({ email: EMAIL, password, email_confirm: true })
    if (error) throw error
    userId = created.user.id
  }
  const { error: userErr } = await sb
    .from('users')
    .upsert({ id: userId, full_name: 'QA E2E Admin', email: EMAIL, role_id: roleId, is_active: true })
  if (userErr) throw userErr
  const { error } = await sb
    .from('tenant_members')
    .upsert({ tenant_id: tenantId, user_id: userId, role: 'admin' }, { onConflict: 'tenant_id,user_id' })
  if (error) throw error
}

// ── 4. PRODUCTO + PLANES ─────────────────────────────────────────────────────
let productId
{
  const { data } = await sb.from('products').select('id').eq('tenant_id', tenantId).eq('name', 'E2E Producto').single()
  if (data) productId = data.id
  else {
    const { data: created, error } = await sb
      .from('products')
      .insert({ tenant_id: tenantId, name: 'E2E Producto', description: 'Fixture E2E', is_active: true })
      .select('id')
      .single()
    if (error) throw error
    productId = created.id
  }
}
let reservaPlanId
let completoPlanId
{
  const { data: planes } = await sb
    .from('payment_plans')
    .select('id, name, method')
    .eq('tenant_id', tenantId)
    .eq('product_id', productId)
  const reserva = planes?.find((p) => p.method === 'reserva')
  const completo = planes?.find((p) => p.method === 'stripe' || p.method === null)
  if (reserva) reservaPlanId = reserva.id
  else {
    const { data: created, error } = await sb
      .from('payment_plans')
      .insert({
        tenant_id: tenantId,
        product_id: productId,
        name: 'E2E Reserva',
        code: 'e2e_reserva',
        gross_price: 300,
        number_of_payments: 1,
        method: 'reserva',
        cash_collection_ratio: 1.0,
        is_active: true,
        sort_order: 1,
      })
      .select('id')
      .single()
    if (error) throw error
    reservaPlanId = created.id
  }
  if (completo) completoPlanId = completo.id
  else {
    const { data: created, error } = await sb
      .from('payment_plans')
      .insert({
        tenant_id: tenantId,
        product_id: productId,
        name: 'E2E Pago completo',
        code: 'e2e_completo',
        gross_price: 3000,
        number_of_payments: 1,
        method: 'stripe',
        cash_collection_ratio: 1.0,
        is_active: true,
        sort_order: 2,
      })
      .select('id')
      .single()
    if (error) throw error
    completoPlanId = created.id
  }
}

// ── 5. CONTACTO ──────────────────────────────────────────────────────────────
let contactId
{
  const { data } = await sb
    .from('contacts')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('email', 'e2e-contacto@test.local')
    .single()
  if (data) contactId = data.id
  else {
    const { data: created, error } = await sb
      .from('contacts')
      .insert({
        tenant_id: tenantId,
        full_name: 'E2E Contacto',
        email: 'e2e-contacto@test.local',
        first_name: 'E2E',
        last_name: 'Contacto',
      })
      .select('id')
      .single()
    if (error) throw error
    contactId = created.id
  }
}

// ── 6. CONTACTO 2 (para el flujo de selección manual, sin prefill) ───────────
let contactDosId
{
  const { data } = await sb
    .from('contacts')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('email', 'e2e-contacto-dos@test.local')
    .single()
  if (data) contactDosId = data.id
  else {
    const { data: created, error } = await sb
      .from('contacts')
      .insert({
        tenant_id: tenantId,
        full_name: 'E2E Contacto Dos',
        email: 'e2e-contacto-dos@test.local',
        first_name: 'E2E Contacto',
        last_name: 'Dos',
      })
      .select('id')
      .single()
    if (error) throw error
    contactDosId = created.id
  }
}

// ── 7. CUSTOM FIELD DEFS ─────────────────────────────────────────────────────
{
  for (const def of [
    { field_key: 'e2e_campo_texto', label: 'E2E Campo Texto', field_type: 'text', sort_order: 1 },
    { field_key: 'e2e_campo_booleano', label: 'E2E Campo Booleano', field_type: 'boolean', sort_order: 2 },
  ]) {
    const { data: existing } = await sb
      .from('custom_field_defs')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('field_key', def.field_key)
      .single()
    if (!existing) {
      const { error } = await sb.from('custom_field_defs').insert({ tenant_id: tenantId, ...def })
      if (error) throw error
    }
  }
}

// ── 8. RESET de transaccional (SIEMPRE: actividad anterior fuera antes de la suite) ─
// Misma limpieza FK-safe que el global-teardown: borra ventas/cobros/comisiones/contratos…
// del tenant en orden de FKs. Sin esto, el DELETE masivo de ventas moría por FK (contratos
// colgando) y el error se ignoraba → las ventas se acumulaban corrida tras corrida.
{
  const { ok, total, resultados } = await limpiarActividadTenant(sb, tenantId)
  if (!ok) {
    const fallos = resultados
      .filter((r) => r.error)
      .map((r) => r.error)
      .join(' · ')
    throw new Error(`No se pudo limpiar el tenant QA: ${fallos}`)
  }
  if (total > 0) console.error(`[setup] Limpieza previa: ${total} filas de actividad borradas`)
}

// ── 9. COLABORADOR + CONTRATO DE EQUIPO (fixture del spec de adjuntar firmado) ──
// Va DESPUÉS del reset porque el reset borra contratos: cada corrida deja el contrato
// 'enviado' con token fresco y el perfil en 'pending_contract', que es exactamente el
// estado inicial que el spec necesita.
//
//   · usuario auth colaborador@<slug>.test (rol closer) — NO entra a la app, es el firmante.
//   · perfil collaborator_profiles 'E2E-COLAB' en pending_contract (estado de 'contrato
//     enviado, pendiente de firma': el alta lo deja así y FIRMAR es lo que lo activa).
//   · contrato de equipo 'E2E Contrato Colaborador' en 'enviado' con signing_token, para
//     que la UI ofrezca 'Adjuntar firmado' y el enlace de firma nativa.
let colaboradorId
let colaboradorPerfilId
let contratoEquipoId
let appointmentId
{
  const { data: rolCloser } = await sb.from('roles').select('id').eq('key', 'closer').single()
  const existenteColabId = await buscarIdAuth(sb, EMAIL_COLAB)
  if (existenteColabId) {
    colaboradorId = existenteColabId
  } else {
    // Password del firmante: el colaborador NO se autentica en la app (la firma es por token),
    // se genera desechable. email_confirm true para que no quede pendiente de verificación.
    const { data: created, error } = await sb.auth.admin.createUser({
      email: EMAIL_COLAB,
      password: randomUUID() + 'Aa1!',
      email_confirm: true,
    })
    if (error) throw error
    colaboradorId = created.user.id
  }
  const { error: colabUserErr } = await sb.from('users').upsert({
    id: colaboradorId,
    full_name: 'E2E Colaborador',
    email: EMAIL_COLAB,
    role_id: rolCloser?.id ?? roleId,
    is_active: true,
  })
  if (colabUserErr) throw colabUserErr
  const { error } = await sb
    .from('tenant_members')
    .upsert({ tenant_id: tenantId, user_id: colaboradorId, role: 'member' }, { onConflict: 'tenant_id,user_id' })
  if (error) throw error

  const { data: perfil } = await sb
    .from('collaborator_profiles')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('user_id', colaboradorId)
    .single()
  if (perfil) {
    colaboradorPerfilId = perfil.id
    // Reset al estado inicial del flujo: una firma previa pudo dejarlo 'active'.
    const { error } = await sb
      .from('collaborator_profiles')
      .update({ status: 'pending_contract' })
      .eq('id', colaboradorPerfilId)
    if (error) throw error
  } else {
    const { data: created, error } = await sb
      .from('collaborator_profiles')
      .insert({
        tenant_id: tenantId,
        user_id: colaboradorId,
        code: 'E2E-COLAB',
        name: 'E2E Colaborador',
        status: 'pending_contract',
      })
      .select('id')
      .single()
    if (error) throw error
    colaboradorPerfilId = created.id
  }

  const { data: contrato, error: cErr } = await sb
    .from('contracts')
    .insert({
      tenant_id: tenantId,
      kind: 'equipo',
      user_id: colaboradorId,
      title: 'E2E Contrato Colaborador',
      status: 'enviado',
      signing_token: randomUUID().replace(/-/g, ''),
    })
    .select('id')
    .single()
  if (cErr) throw cErr
  contratoEquipoId = contrato.id
}

// ── 10. ATRIBUCIÓN + AGENDA DEL RECORRIDO CRÍTICO ───────────────────────────
// Fixture realista para que el E2E no empiece directamente en la venta: el contacto llega desde
// un anuncio, agenda con un closer y la UI debe conservar esos vínculos hasta cobro y comisión.
{
  const { error: oldAppointmentErr } = await sb
    .from('appointments')
    .delete()
    .eq('tenant_id', tenantId)
    .like('external_id', 'e2e-critical-%')
  if (oldAppointmentErr) throw oldAppointmentErr
  const { error: oldAttributionErr } = await sb
    .from('contact_attributions')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('contact_id', contactDosId)
    .eq('funnel', 'e2e-critical-journey')
  if (oldAttributionErr) throw oldAttributionErr

  const ahora = new Date().toISOString()
  const { error: attrErr } = await sb.from('contact_attributions').insert({
    tenant_id: tenantId,
    contact_id: contactDosId,
    source: 'meta_ads',
    funnel: 'e2e-critical-journey',
    utm_source: 'facebook',
    utm_medium: 'paid_social',
    utm_campaign: 'e2e-campaign',
    utm_content: 'e2e-ad-42',
    first_utm_source: 'facebook',
    first_utm_medium: 'paid_social',
    first_utm_campaign: 'e2e-campaign',
    first_utm_content: 'e2e-ad-42',
    last_utm_source: 'facebook',
    last_utm_medium: 'paid_social',
    last_utm_campaign: 'e2e-campaign',
    last_utm_content: 'e2e-ad-42',
    first_touch_at: ahora,
    last_touch_at: ahora,
    is_primary: true,
  })
  if (attrErr) throw attrErr

  const cita = new Date()
  cita.setMinutes(0, 0, 0)
  cita.setHours(Math.min(Math.max(cita.getHours() + 1, 9), 19))
  const { data: appointment, error: appointmentErr } = await sb
    .from('appointments')
    .insert({
      tenant_id: tenantId,
      external_source: 'manual',
      external_id: `e2e-critical-${randomUUID()}`,
      contact_id: contactDosId,
      appointment_datetime: cita.toISOString(),
      status: 'confirmed',
      closer_id: colaboradorId,
      source: 'meta_ads',
      pipeline_name: 'E2E Critical Journey',
      pipeline_stage: 'Agendada',
      utm_source: 'facebook',
      utm_medium: 'paid_social',
      utm_campaign: 'e2e-campaign',
      utm_content: 'e2e-ad-42',
      raw_payload: { fixture: 'critical-journey' },
    })
    .select('id')
    .single()
  if (appointmentErr) throw appointmentErr
  appointmentId = appointment.id
}

// ── 11. FIXTURE P6 (panel de KPIs por cohorte, conectores y CSV) ─────────────
// Va DESPUÉS del reset (que borra ventas y formaciones): cada corrida deja una cohorte
// mínima con NPS -100 y sin secretos de webhook entrante guardados. El teardown la
// elimina al terminar la suite (`student_formations` y `sales` están en ORDEN_BORRADO).
const KPI_PROGRAMA = 'E2E Mentoría'
const KPI_COHORTE = 'E2E Cohort'
let kpiContactId
let kpiSaleId
let kpiFormationId
{
  const { data: contactoExistente, error: contactoErr } = await sb
    .from('contacts')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('email', 'e2e-kpis@test.local')
    .maybeSingle()
  if (contactoErr) throw contactoErr
  if (contactoExistente) {
    kpiContactId = contactoExistente.id
    // NPS 2 = detractor: con un único alumno en la cohorte el NPS clásico queda en -100.
    const { error } = await sb.from('contacts').update({ nps: 2 }).eq('id', kpiContactId).eq('tenant_id', tenantId)
    if (error) throw error
  } else {
    const { data: creado, error } = await sb
      .from('contacts')
      .insert({ tenant_id: tenantId, full_name: 'E2E KPIs', email: 'e2e-kpis@test.local', nps: 2 })
      .select('id')
      .single()
    if (error) throw error
    kpiContactId = creado.id
  }

  kpiSaleId = randomUUID()
  const { error: ventaErr } = await sb.from('sales').insert({
    id: kpiSaleId,
    tenant_id: tenantId,
    contact_id: kpiContactId,
    product_id: productId,
    payment_plan_id: completoPlanId,
    sale_date: '2026-12-01',
    refund_deadline_at: '2026-12-01',
    gross_amount: 3000,
    status: 'active',
    created_by: userId,
  })
  if (ventaErr) throw ventaErr

  kpiFormationId = randomUUID()
  const { error: formacionErr } = await sb.from('student_formations').insert({
    id: kpiFormationId,
    tenant_id: tenantId,
    sale_id: kpiSaleId,
    program_name: KPI_PROGRAMA,
    cohort: KPI_COHORTE,
    start_date: '2026-12-01',
    source_platform: 'propia',
    access_active: true,
    created_by: userId,
  })
  if (formacionErr) throw formacionErr

  // Sin secretos de webhook entrante guardados: el panel debe mostrar «pendiente» una sola vez.
  // Solo se borran esas dos claves del tenant QA; el resto de la configuración no se toca.
  const { error: webhookErr } = await sb
    .from('integration_settings')
    .delete()
    .eq('tenant_id', tenantId)
    .in('key', ['GHL_WEBHOOK_SECRET', 'WHOP_WEBHOOK_SECRET'])
  if (webhookErr) throw webhookErr
}

// ── SALIDA para Playwright (JSON en stdout, nada más) ────────────────────────
process.stdout.write(
  JSON.stringify({
    tenantId,
    userId,
    productId,
    reservaPlanId,
    completoPlanId,
    contactId,
    contactDosId,
    colaboradorPerfilId,
    contratoEquipoId,
    appointmentId,
    kpiContactId,
    kpiSaleId,
    kpiFormationId,
    kpiPrograma: KPI_PROGRAMA,
    kpiCohorte: KPI_COHORTE,
    email: EMAIL,
    slug: SLUG,
  })
)
