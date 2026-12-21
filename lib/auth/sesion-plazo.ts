// PLAZO Y CLASIFICACIÓN DE LA SESIÓN (aprendizaje de IA WINNERS, 21-dic).
//
// Antes, si Auth de Supabase tardaba o fallaba de forma temporal, `getUser()` podía quedarse
// colgado hasta el techo de la plataforma o devolver un error que el código leía como «no hay
// sesión»: la persona acababa en el login con su sesión borrada. Aquí hay un solo presupuesto
// (5 s, contando renovación y reintentos del SDK) y una sola forma de distinguir tres cosas:
//   · valida       → hay usuario.
//   · sin_sesion   → Auth dice que no hay sesión (token ausente, caducado o inválido): va al login.
//   · no_disponible → Auth no respondió a tiempo o respondió un error temporal: 503 y reintentar,
//                     conservando la sesión.
//
// Módulo puro (sin Next ni Supabase): lo usan middleware, `requireTenant` y el layout del tenant.

/** Presupuesto total para validar la sesión. Debe terminar antes del límite del middleware. */
export const PLAZO_SESION_MS = 5_000

export const MENSAJE_SESION_NO_DISPONIBLE = 'No se pudo comprobar tu sesión. Vuelve a intentarlo en unos segundos.'

export const MENSAJE_SESION_CONSERVADA =
  'El servicio de acceso está tardando en responder. Tu sesión se conserva. Vuelve a intentarlo en unos segundos.'

export class SesionNoDisponibleError extends Error {
  constructor(mensaje = MENSAJE_SESION_CONSERVADA) {
    super(mensaje)
    this.name = 'SesionNoDisponibleError'
  }
}

export type ErrorSesion = { name?: string; status?: number; code?: string; error_code?: string }

const NOMBRES_INVALIDA = new Set(['AuthSessionMissingError', 'AuthInvalidJwtError'])
const CODIGOS_INVALIDA = new Set([
  'bad_jwt',
  'session_not_found',
  'session_expired',
  'refresh_token_not_found',
  'refresh_token_already_used',
])

/** ¿El error de Auth significa de verdad «no hay sesión válida»? Un 500 o un timeout NO lo son. */
export function esSesionInvalida(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as ErrorSesion
  if (e.name && NOMBRES_INVALIDA.has(e.name)) return true
  if (e.status === 401 || e.status === 403) return true
  return CODIGOS_INVALIDA.has(e.code ?? '') || CODIGOS_INVALIDA.has(e.error_code ?? '')
}

export type ResultadoAuth = {
  data: { user: { id: string } | null } | null
  error?: unknown
}

export type EstadoSesion = 'valida' | 'sin_sesion' | 'no_disponible'

/** Clasifica el resultado de `auth.getUser()` sin confundir un fallo temporal con «sin sesión». */
export function clasificarSesion(resultado: ResultadoAuth | null | undefined): EstadoSesion {
  if (!resultado) return 'no_disponible'
  if (resultado.data?.user?.id) return 'valida'
  if (resultado.error && !esSesionInvalida(resultado.error)) return 'no_disponible'
  return 'sin_sesion'
}

/** Resuelve con plazo máximo; si se agota, rechaza con `SesionNoDisponibleError`. */
export function conPlazo<T>(operacion: PromiseLike<T>, ms = PLAZO_SESION_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const reloj = setTimeout(() => reject(new SesionNoDisponibleError()), ms)
    Promise.resolve(operacion).then(
      (valor) => {
        clearTimeout(reloj)
        resolve(valor)
      },
      (error) => {
        clearTimeout(reloj)
        reject(error)
      }
    )
  })
}

/**
 * Espera la validación de sesión con plazo y la clasifica. Nunca lanza: devuelve `no_disponible`
 * cuando Auth tarda o falla de forma temporal, y `sin_sesion` cuando el error ES de sesión inválida.
 */
export async function esperarSesion<T extends ResultadoAuth>(
  operacion: PromiseLike<T>,
  ms = PLAZO_SESION_MS
): Promise<{ estado: EstadoSesion; resultado: T | null }> {
  try {
    const resultado = await conPlazo(operacion, ms)
    return { estado: clasificarSesion(resultado), resultado }
  } catch (error) {
    if (esSesionInvalida(error)) return { estado: 'sin_sesion', resultado: null }
    return { estado: 'no_disponible', resultado: null }
  }
}
