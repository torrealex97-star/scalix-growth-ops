type Vista = { id: string; tenant_id: string }

/**
 * Lo leído del servidor más lo que se guardó mientras se leía. Si alguien guarda una vista antes de que termine de
 * cargar el dashboard, la lectura salió sin ella: sustituir la lista entera la borraba hasta recargar.
 */
export function unirVistas<T extends Vista>(leidas: T[], enPantalla: T[], tenantId: string): T[] {
  const ids = new Set(leidas.map((v) => v.id))
  return [...leidas, ...enPantalla.filter((v) => v.tenant_id === tenantId && !ids.has(v.id))]
}
