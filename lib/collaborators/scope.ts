import type { SupabaseClient } from '@supabase/supabase-js'
import { esAjena, ROLES_SOLO_LO_SUYO, type FilaConResponsables } from '@/lib/auth/acceso-por-propiedad'
import { leerTodas } from '@/lib/supabase/paginate'

// SCOPE DE COLABORADOR — la capa de datos, no de UI (§16, §55, §56, §57).
//
// Un colaborador es un usuario con el MISMO login y las MISMAS pantallas que
// cualquiera, pero sus queries llevan un filtro extra que NO puede quitar: solo
// ve lo atribuido a SU collaborator_profiles.id. El filtro se aplica aquí, en la
// capa de datos; el RLS es el backstop de base de datos (la policy enmendada de
// la migración 20260918150000), y esto es la primera línea: incluso donde RLS
// aún no cubre, la app no pide lo que el colaborador no debe ver.
//
// CÓMO FILTRA. La relación canónica contacto↔colaborador vive en
// contact_attributions.collaborator_id (FK estructurada, no un string de custom
// field). Para acotar contacts/appointments/sales/commissions por colaborador
// NO se copian queries por pantalla: se restringe el conjunto de contact_ids
// primero y el resto de la query encadena `.in('contact_id', ids)`.
//
//   const scope = await resolverScopeColaborador(sb, userId, tenantId)
//   const q = sb.from('sales').select('*').eq('tenant_id', tenantId)
//   const scoped = aplicarScopeAContactos(q, scope)  // ← no-op para el resto

export type ScopeColaborador =
  { tipo: 'none' } | { tipo: 'collaborator'; collaboratorId: string; code: string } | { tipo: 'error' }

/**
 * Resuelve el perfil de colaborador de un usuario EN ESTA subcuenta.
 *
 * `none` cuando no lo es (o su perfil está inactivo): el resto del sistema
 * sigue funcionando igual para admins, closers y setters — esta capa solo
 * añade el estrechamiento cuando existe el perfil.
 *
 * FAIL CLOSED: un error de lectura NO puede resolverse como `none` — eso
 * dejaría a un colaborador real (a quien la consulta falló por una razón
 * transitoria) viendo el tenant sin restringir, exactamente lo que este
 * módulo existe para impedir. `error` se trata en `contactIdsDeScope` igual
 * que un colaborador sin contactos atribuidos: pantalla vacía, nunca fuga.
 */
export async function resolverScopeColaborador(
  sb: SupabaseClient,
  userId: string,
  tenantId: string
): Promise<ScopeColaborador> {
  const { data, error } = await sb
    .from('collaborator_profiles')
    .select('id, code, status')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.error('[collaborators/scope] no se pudo resolver el perfil de colaborador:', error.message)
    return { tipo: 'error' }
  }

  const row = data as { id: string; code: string; status: string } | null
  if (!row || row.status !== 'active') return { tipo: 'none' }
  return { tipo: 'collaborator', collaboratorId: row.id, code: row.code }
}

/**
 * user_ids con perfil de colaborador ACTIVO en la subcuenta. Lo consume el motor
 * de comisiones para emitir el ledger con participant_type='collaborator' (una
 * sola query por cobro, no una por fila) — los 'affiliate' históricos siguen
 * saliendo igual; solo los beneficiarios con perfil estructurado cambian de lane.
 */
export async function usuariosColaboradoresActivos(sb: SupabaseClient, tenantId: string): Promise<Set<string>> {
  const { data, error } = await sb
    .from('collaborator_profiles')
    .select('user_id')
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
  if (error) {
    // Fail-closed para el scope de lectura; aquí un fallo solo degradaría la
    // etiqueta del ledger a 'affiliate', así que no tumba el cobro: se registra.
    console.error('[collaborators/scope] perfiles activos no legibles:', error.message)
    return new Set()
  }
  return new Set(((data ?? []) as { user_id: string | null }[]).map((r) => r.user_id).filter((x): x is string => !!x))
}

/**
 * Resuelve por código público (?ref=WDC-0472) → UUID del perfil, SIEMPRE dentro
 * del tenant y SOLO si está activo. El código nunca es identidad: se resuelve
 * server-side y la relación se guarda por id (§43).
 *
 * SIN DISTINGUIR MAYÚSCULAS. El código llega por enlaces, formularios y campos de GHL, y por el camino se
 * pasa a minúsculas (`ab12cd34` frente a `AB12CD34`): con una comparación exacta, TODO contacto nuevo de una
 * colaboradora quedaba sin atribuir y ella no veía sus agendas (detectado en octubre: 7 de 7 contactos
 * nuevos con su código sin atribuir). Si dos perfiles de la misma subcuenta solo difirieran en mayúsculas
 * gana el de coincidencia exacta; si no hay exacta, NO se adivina.
 */
export async function resolverColaboradorPorCodigo(
  sb: SupabaseClient,
  tenantId: string,
  rawCode: string
): Promise<{ id: string } | null> {
  const code = rawCode.trim()
  if (!code) return null
  // ilike sin comodines: `%`, `_` y `\` del código se escapan para que se comparen como texto.
  const patron = code.replace(/[\\%_]/g, '\\$&')
  const { data, error } = await sb
    .from('collaborator_profiles')
    .select('id, code')
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .ilike('code', patron)
    .limit(2)
  // Un fallo leído como «código no válido» deja la venta sin colaborador y su comisión sin pagar.
  if (error) throw new Error(`No se pudo resolver el código de colaborador: ${error.message}`)
  const filas = (data ?? []) as { id: string; code: string }[]
  if (filas.length === 1) return { id: filas[0].id }
  if (filas.length > 1) {
    const exacta = filas.find((f) => f.code === code)
    return exacta ? { id: exacta.id } : null
  }
  return null
}

/**
 * Los contact_ids atribuidos al colaborador. Devuelve `null` cuando el scope no
 * aplica (equipo) para que el caller NO filtre; devuelve `[]` cuando el
 * colaborador aún no tiene nadie atribuido (verá vacío, no todo).
 *
 * FAIL CLOSED: ante un error de base de datos se devuelve `[]`, nunca `null`.
 * Un fallo transitorio jamás puede dejar a un colaborador viendo el tenant
 * entero — el peor escenario legítimo es una pantalla vacía reintentable.
 */
export async function contactIdsDeScope(
  sb: SupabaseClient,
  tenantId: string,
  scope: ScopeColaborador
): Promise<string[] | null> {
  if (scope.tipo === 'error') return []
  if (scope.tipo !== 'collaborator') return null
  const { data, error } = await leerTodas(() =>
    sb
      .from('contact_attributions')
      .select('contact_id')
      .eq('tenant_id', tenantId)
      .eq('collaborator_id', scope.collaboratorId)
      .order('id')
  )
  if (error) {
    console.error('[collaborators/scope] no se pudo leer el scope:', error.message)
    return []
  }
  return ((data ?? []) as { contact_id: string | null }[]).map((r) => r.contact_id).filter((x): x is string => !!x)
}

// USO en cada pantalla (patrón único, sin duplicar queries):
//
//   const scope = await resolverScopeColaborador(sb, sesion.userId, tenantId)
//   const contactIds = await contactIdsDeScope(sb, tenantId, scope)
//   let q = sb.from('sales').select('*').eq('tenant_id', tenantId)
//   if (contactIds) q = q.in('contact_id', contactIds)  // ← solo colaboradores
//
// El patrón es idéntico para appointments y para comisiones (tras join a
// sales.contact_id). En clientes con select embebido, el filtro de contactos
// va en la tabla raíz; PostgREST no permite filtrar el padre por el hijo, así
// que para `contacts` se usa `.in('id', contactIds)`.

/** Contactos de su ficha de colaboradora, o `null` si no tiene ficha activa. Un fallo de lectura da un conjunto vacío. */
export async function contactosAtribuidos(
  sb: SupabaseClient,
  tenantId: string,
  userId: string
): Promise<ReadonlySet<string> | null> {
  const ids = await contactIdsDeScope(sb, tenantId, await resolverScopeColaborador(sb, userId, tenantId))
  return ids && new Set(ids)
}

type Fila = Partial<FilaConResponsables> & { contact_id?: string | null }

/** Para las pantallas: `esMia(fila)` con la regla de `esAjena`. Sin sesión, nada es de nadie. */
export async function filtroDeLoMio(
  sb: SupabaseClient,
  tenantId: string,
  sesion: { userId: string; rol: string | null; isSuperAdmin: boolean } | null | undefined
): Promise<{ esMia: (fila: Fila) => boolean; atribuidos: ReadonlySet<string> | null; recorta: boolean }> {
  if (!sesion) return { esMia: () => false, atribuidos: null, recorta: true }
  const atribuidos = await contactosAtribuidos(sb, tenantId, sesion.userId)
  const quien = { userId: sesion.userId, role: sesion.rol, isSuperAdmin: sesion.isSuperAdmin }
  return {
    esMia: (fila) => !esAjena(quien, fila, atribuidos),
    atribuidos,
    recorta: !sesion.isSuperAdmin && (!!atribuidos || ROLES_SOLO_LO_SUYO.includes(sesion.rol ?? '')),
  }
}

/** Para las rutas de UNA venta con service-role. Los demás puestos conservan la regla de cada ruta. */
export async function esVentaAjena(
  sb: SupabaseClient,
  quien: { userId: string; role: string | null; isSuperAdmin: boolean; tenantId: string },
  venta: Fila
): Promise<boolean> {
  if (!ROLES_SOLO_LO_SUYO.includes(quien.role ?? '') || !esAjena(quien, venta, null)) return false
  return esAjena(quien, venta, await contactosAtribuidos(sb, quien.tenantId, quien.userId))
}
