import type { SupabaseClient } from '@supabase/supabase-js'
import { firstMemberOf, resolveUserIdByTrackingCode, normalizeTrackingCode as norm } from '@/lib/tracking'
import { leerTodas } from '@/lib/supabase/paginate'

export type AttributionPatch = {
  setter_id?: string
  affiliate_id?: string
  affiliate_commission_percent?: number | null
}

type SaleForAttribution = {
  id: string
  contact_id?: string | null
  setter_id: string | null
  affiliate_id: string | null
  affiliate_commission_percent: number | null
  appointment_id?: string | null
}

// Dada una venta a la que le falta setter y/o afiliado, deduce el usuario a partir de la
// atribución (UTM) del contacto y actualiza la venta. La regla de negocio es la misma que usa el
// sistema de enlaces (ver sección Enlaces / webhooks):
//   - utm_term    → users.tracking_code   (setter / cold caller)
//   - utm_content → users.affiliate_code  (afiliado)
// Solo rellena lo que esté vacío: NUNCA pisa una asignación manual ni un rep ya puesto por el
// webhook. Devuelve el parche aplicado (objeto vacío si no encontró a nadie).
export async function resolveSaleAttribution(
  sb: SupabaseClient,
  sale: SaleForAttribution,
  tenantId: string,
  opts: {
    /**
     * Completar el % AUSENTE de una venta cuyo afiliado/colaborador ya estaba puesto. Es una decisión de dinero
     * RETROACTIVA (genera comisión sobre cobros ya hechos donde hasta ahora `null` significaba «sin comisión»), así
     * que solo se activa a petición explícita (reasignar un colaborador a un contacto), nunca en reparaciones
     * masivas ni al editar una venta cualquiera. Un afiliado recién deducido del contacto sí recibe su %.
     */
    completarPorcentaje?: boolean
  } = {}
): Promise<AttributionPatch> {
  const needSetter = !sale.setter_id
  const needAffiliate = !sale.affiliate_id
  // `null`, no 0: un 0 % explícito es una decisión y no se toca.
  const needPercent = !!opts.completarPorcentaje && !!sale.affiliate_id && sale.affiliate_commission_percent == null
  if (!needSetter && !needAffiliate && !needPercent) return {}

  const patch: AttributionPatch = {}

  // 1) Si la venta viene de una agenda, respeta el setter que ya asignó Calendly/GHL (por utm/email).
  if (needSetter && sale.appointment_id) {
    const { data: appt, error: apptErr } = await sb
      .from('appointments')
      .select('setter_id')
      .eq('id', sale.appointment_id)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    // Un fallo de lectura no puede convertirse en "sin setter": la comisión iría a nadie.
    if (apptErr) throw new Error(`No se pudo leer la agenda para atribuir la venta: ${apptErr.message}`)
    if (appt?.setter_id) patch.setter_id = appt.setter_id
  }

  // 2) UTM del contacto (atribución primaria; si no, la más reciente). Coalesce first → plano → last.
  // COLABORADOR (FK estructurada, migración 20260918150000): si el contacto trae
  // contact_attributions.collaborator_id, esa relación ES la fuente para el
  // colaborador — el texto de utm_content queda como respaldo/interoperabilidad,
  // nunca como base financiera (§7 del brief: no comparar strings para dinero).
  let term = ''
  let content = ''
  let colaboradorIdDelContacto: string | null = null
  let collaboratorAttributionBlocked = false
  // La ficha del colaborador ya se leyó en 2b (con su % vacío): no se vuelve a consultar en el paso 5.
  let fichaYaLeida = false
  if (sale.contact_id && ((needSetter && !patch.setter_id) || needAffiliate)) {
    const { data: attr, error: attrErr } = await sb
      .from('contact_attributions')
      .select(
        'utm_term, first_utm_term, last_utm_term, utm_content, first_utm_content, last_utm_content, collaborator_id, collaborator_attribution_blocked, is_primary, last_touch_at'
      )
      .eq('contact_id', sale.contact_id)
      .eq('tenant_id', tenantId)
      .order('is_primary', { ascending: false })
      .order('last_touch_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (attrErr) throw new Error(`No se pudo leer la atribución del contacto: ${attrErr.message}`)
    if (attr) {
      const a = attr as {
        first_utm_term: string | null
        utm_term: string | null
        last_utm_term: string | null
        first_utm_content: string | null
        utm_content: string | null
        last_utm_content: string | null
        collaborator_id: string | null
        collaborator_attribution_blocked: boolean
      }
      term = norm(a.first_utm_term || a.utm_term || a.last_utm_term)
      content = norm(a.first_utm_content || a.utm_content || a.last_utm_content)
      colaboradorIdDelContacto = a.collaborator_id ?? null
      collaboratorAttributionBlocked = a.collaborator_attribution_blocked === true
    }
  }

  // 2b) El colaborador del contacto pasa a ser el affiliate_id de la venta.
  // OJO: sales.affiliate_id tiene FK a users(id) — lo que se guarda es el USER_ID del
  // colaborador, nunca el UUID del perfil (la FK lo rechazaría). El lane 'collaborator'
  // del ledger lo decide después participantTypeForUser() comparando contra los perfiles
  // activos; aquí solo rellena lo vacío: una asignación manual del admin no se pisa nunca.
  if (needAffiliate && !collaboratorAttributionBlocked && !patch.affiliate_id && colaboradorIdDelContacto) {
    const { data: perfil, error: perfilErr } = await sb
      .from('collaborator_profiles')
      .select('user_id, default_commission_percent')
      .eq('id', colaboradorIdDelContacto)
      .maybeSingle()
    if (perfilErr) throw new Error(`No se pudo leer el perfil del colaborador: ${perfilErr.message}`)
    const p = perfil as { user_id: string; default_commission_percent: number | string | null } | null
    if (p?.user_id) {
      fichaYaLeida = true
      patch.affiliate_id = p.user_id
      if (sale.affiliate_commission_percent == null && p.default_commission_percent != null) {
        patch.affiliate_commission_percent = Number(p.default_commission_percent)
      }
    }
  }

  // 3) Setter / cold caller por utm_term → tracking_code (punto único de resolución)
  if (needSetter && !patch.setter_id && term) {
    const setterId = await resolveUserIdByTrackingCode(sb, term, tenantId)
    if (setterId) patch.setter_id = setterId
  }

  // 4) Afiliado por utm_content → affiliate_code (con su % por defecto si la venta no lo trae)
  if (needAffiliate && !collaboratorAttributionBlocked && content) {
    const { data: affs, error: affsErr } = await leerTodas(() =>
      sb
        .from('users')
        .select('id, affiliate_code, default_affiliate_commission_percent')
        .not('affiliate_code', 'is', null)
        .order('id')
    )
    if (affsErr) throw new Error(`No se pudieron leer los afiliados: ${affsErr.message}`)
    // `users` es GLOBAL: el afiliado tiene que ser miembro de ESTA subcuenta, o una venta de una
    // acabaría pagando comisión a un afiliado de otra.
    const candidatos = (affs ?? []).filter((u) => norm(u.affiliate_code as string) === content)
    const elegido = await firstMemberOf(
      sb,
      tenantId,
      candidatos.map((u) => u.id as string)
    )
    const match = candidatos.find((u) => u.id === elegido)
    if (match) {
      patch.affiliate_id = match.id as string
      if (sale.affiliate_commission_percent == null) {
        patch.affiliate_commission_percent = (match.default_affiliate_commission_percent as number | null) ?? null
      }
    }
  }

  // 5) % de comisión que falta. Al afiliado recién deducido arriba siempre; al que ya traía la venta solo con
  // `completarPorcentaje` (caso real: contactos reasignados a una colaboradora cuyas ventas ya apuntaban a ella con
  // el % vacío → cero comisión sin ningún aviso). Solo rellena un % AUSENTE; nunca pisa uno puesto a mano. Si no hay
  // % en ningún sitio no se inventa ninguno: quien llama lo detecta (`afiliadoSinPorcentaje`) y avisa.
  const afiliadoFinal = patch.affiliate_id ?? sale.affiliate_id
  if (
    afiliadoFinal &&
    (patch.affiliate_id !== undefined || opts.completarPorcentaje) &&
    sale.affiliate_commission_percent == null &&
    patch.affiliate_commission_percent === undefined
  ) {
    const pct = await porcentajePorDefecto(sb, tenantId, afiliadoFinal, { saltarFicha: fichaYaLeida })
    if (pct !== null) patch.affiliate_commission_percent = pct
  }

  if (Object.keys(patch).length) {
    // Con `.select()` y comprobando el error: una escritura bloqueada por RLS afecta a 0 filas SIN
    // error, y antes esto se daba por hecho — la venta se quedaba sin setter y nadie se enteraba.
    const { data: updated, error } = await sb
      .from('sales')
      .update(patch)
      .eq('id', sale.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error) throw new Error(`No se pudo atribuir la venta: ${error.message}`)
    if (!updated || updated.length === 0) return {}
  }
  return patch
}

const comoPorcentaje = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * % por defecto de una persona que comisiona como afiliado/colaborador: primero el de su FICHA de colaborador
 * (donde se gestiona) y, si ahí está vacío, el del USUARIO (Configuración › Usuarios, que antes quedaba sin efecto
 * para quien ya tenía ficha). `null` = no hay % en ningún sitio.
 */
export async function porcentajePorDefecto(
  sb: SupabaseClient,
  tenantId: string,
  userId: string,
  opts: { saltarFicha?: boolean } = {}
): Promise<number | null> {
  if (!opts.saltarFicha) {
    const { data: perfil } = await sb
      .from('collaborator_profiles')
      .select('default_commission_percent')
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle()
    const deLaFicha = comoPorcentaje(
      (perfil as { default_commission_percent?: unknown } | null)?.default_commission_percent
    )
    if (deLaFicha !== null) return deLaFicha
  }
  const { data: usuario } = await sb
    .from('users')
    .select('default_affiliate_commission_percent')
    .eq('id', userId)
    .maybeSingle()
  return comoPorcentaje(
    (usuario as { default_affiliate_commission_percent?: unknown } | null)?.default_affiliate_commission_percent
  )
}
