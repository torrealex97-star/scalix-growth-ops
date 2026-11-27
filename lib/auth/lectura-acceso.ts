// UN HUECO NO ES UN CERO, TAMPOCO EN LA PUERTA DE ENTRADA.
//
// `requireTenant` y `requirePantalla` deciden con lecturas a la base (subcuenta, membresía, overrides
// de pantalla). Si una de esas lecturas FALLA —red, permisos, un cambio de esquema— el resultado no
// es "no existe" ni "no tienes acceso": es que no se pudo comprobar. Colapsarlo con un 404/403 hace
// dos daños: le dice a la persona que revise permisos que ya tiene, y en el caso de los overrides
// puede AMPLIAR el acceso (sin overrides se cae al rol por defecto, que suele ser más ancho).
//
// Este helper concentra la decisión y devuelve el código que corresponde. Es puro a propósito: se
// prueba entero sin base de datos ni Next.

export type LecturaDeAcceso<T> = {
  data: T | null
  error: { message?: string | null } | null
}

export type AccesoOk<T> = { ok: true; data: T }
export type AccesoFallido = { ok: false; status: 403 | 404 | 500; mensaje: string }

export const MENSAJE_FALLO_DE_LECTURA = 'No se pudo comprobar tu acceso. Inténtalo de nuevo.'

/**
 * `sinFila` es lo que significa NO HABER ENCONTRADO la fila (404 subcuenta inexistente, 403 sin
 * membresía). Un error de la consulta siempre es 500: no se sabe si la fila existe.
 */
export function evaluarLecturaAcceso<T>(
  lectura: LecturaDeAcceso<T>,
  sinFila: { status: 403 | 404; mensaje: string }
): AccesoOk<T> | AccesoFallido {
  if (lectura.error) return { ok: false, status: 500, mensaje: MENSAJE_FALLO_DE_LECTURA }
  if (!lectura.data) return { ok: false, status: sinFila.status, mensaje: sinFila.mensaje }
  return { ok: true, data: lectura.data }
}
