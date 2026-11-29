// `next/headers` en Node: sin request context real, pero suficiente para los handlers que solo
// leen cookies. Devuelve un almacén vacío y acepta escrituras.

const vacio = {
  get: () => undefined,
  getAll: () => [],
  has: () => false,
  set: () => {},
  delete: () => {},
}

export async function cookies() {
  return vacio
}

export async function headers() {
  return new Headers()
}

export function draftMode() {
  return { isEnabled: false, enable: () => {}, disable: () => {} }
}

export default { cookies, headers, draftMode }
