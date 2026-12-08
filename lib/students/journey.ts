/**
 * Journey del alumno: el pipeline por el que avanza cada alumn@ dentro de la subcuenta.
 *
 * El catálogo de pasos VIVE EN LA BASE DE DATOS (`student_journey_steps`), porque cada subcuenta mueve a sus alumn@s por
 * sus propios pasos y renombrarlos no puede reescribir el progreso de nadie. Aquí solo está la SEMILLA que se siembra
 * la primera vez que se abre el pipeline en una subcuenta, y los helpers puros que usan la API y la pantalla.
 *
 * Módulo puro (sin React ni Supabase): así la agrupación del kanban y el sembrado se prueban sin base de datos.
 */

/** Nombre del journey que se siembra por defecto. El modelo admite varios; este es el primero. */
export const JOURNEY_POR_DEFECTO = 'Formación'

/**
 * Clave de «sin paso»: las ventas que todavía no se han movido. No es un paso (ni el primero), así que nunca colisiona
 * con un `step_id` real.
 */
export const SIN_PASO = 'sin_paso'

export type PasoJourney = {
  id: string
  journey: string
  category: string
  slug: string
  name: string
  position: number
  is_terminal: boolean
}

export type PasoSemilla = {
  slug: string
  name: string
  category: string
  isTerminal?: boolean
}

/**
 * Pasos del journey de formación, en el orden real del programa.
 *
 * Los nombres son EXACTAMENTE los que usa el negocio (WDC), incluido el guion de «Roleplay - Objeciones»: el equipo
 * reconoce su lista de siempre y no una traducción. La lista que llegó pedida traía «Formación Finalizada» dos veces;
 * aquí va una sola vez, porque dos pasos con el mismo nombre son dos columnas indistinguibles en el kanban y el
 * `slug` único lo impide de todos modos.
 */
export const PASOS_SEMILLA: readonly PasoSemilla[] = [
  { slug: 'onboarding', name: 'Onboarding', category: 'Onboarding' },
  { slug: 'roleplay_inicio_llamada', name: 'Roleplay - Inicio de llamada', category: 'Roleplay' },
  { slug: 'roleplay_objeciones', name: 'Roleplay - Objeciones', category: 'Roleplay' },
  { slug: 'roleplay_llamada_completa', name: 'Roleplay - Llamada completa', category: 'Roleplay' },
  { slug: 'captacion_proyectos', name: 'Captación de proyectos', category: 'Captación' },
  { slug: 'caso_exito_grabado', name: 'Caso de éxito grabado', category: 'Casos de éxito' },
  { slug: 'inactiva_roleplay', name: 'Inactiva - Roleplay', category: 'Roleplay' },
  { slug: 'formacion_finalizada', name: 'Formación Finalizada', category: 'Formación', isTerminal: true },
  // Incidencias: estados fuera del camino feliz del programa. Van al final del pipeline a propósito —no son un avance—
  // y se quedan en la categoría propia para poder filtrarlas solas.
  { slug: 'devoluciones', name: 'Devoluciones', category: 'Incidencias' },
  { slug: 'impagos', name: 'Impagos', category: 'Incidencias' },
]

export type CategoriaConPasos = {
  category: string
  pasos: PasoJourney[]
}

/** Pasos en el orden del pipeline. `position` manda; el nombre solo desempata (dos pasos no deberían empatar). */
export function ordenarPasos(pasos: readonly PasoJourney[]): PasoJourney[] {
  return [...pasos].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'es'))
}

/**
 * Agrupa los pasos por categoría conservando el orden del pipeline: la categoría aparece donde sale su primer paso, y
 * dentro de cada una los pasos van ordenados. Es lo que pinta el filtro y el selector agrupado por categoría.
 */
export function agruparPasosPorCategoria(pasos: readonly PasoJourney[]): CategoriaConPasos[] {
  const grupos: CategoriaConPasos[] = []
  for (const paso of ordenarPasos(pasos)) {
    const grupo = grupos.find((g) => g.category === paso.category)
    if (grupo) grupo.pasos.push(paso)
    else grupos.push({ category: paso.category, pasos: [paso] })
  }
  return grupos
}

/** Pasos que un filtro de categoría deja visibles (sin categoría = todos). */
export function pasosDeCategoria(pasos: readonly PasoJourney[], category: string): PasoJourney[] {
  return category === 'all' ? ordenarPasos(pasos) : ordenarPasos(pasos.filter((p) => p.category === category))
}

/** Alfabeto y tope de `student_journey_steps.slug` (CHECK de la migración): `^[a-z0-9_]{1,60}$`. */
const SLUG_MAX = 60

/**
 * Slug estable a partir del nombre visible: se calcula al crear el paso y no se recalcula al renombrarlo, porque es la
 * clave de sembrado (`tenant_id, journey, slug`) y corregir una tilde no debe cambiar la identidad del paso.
 */
export function slugDePaso(nombre: string): string {
  const limpio = nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/_+$/, '')
  // Un nombre sin ningún carácter ASCII dejaría la cadena vacía, que el CHECK de la base rechaza.
  return limpio || 'paso'
}

/**
 * Slug libre dentro del journey: el del nombre, o con sufijo `_2`, `_3`… si ya está ocupado. Devuelve `null` solo si se
 * agotan los sufijos, para que la ruta responda 409 en vez de inventar una clave con el reloj o al azar.
 */
export function slugDePasoLibre(nombre: string, ocupados: readonly string[]): string | null {
  const base = slugDePaso(nombre)
  if (!ocupados.includes(base)) return base
  for (let n = 2; n <= 99; n++) {
    const sufijo = `_${n}`
    const candidato = `${base.slice(0, SLUG_MAX - sufijo.length)}${sufijo}`
    if (!ocupados.includes(candidato)) return candidato
  }
  return null
}

export type PosicionPaso = { id: string; position: number }

/**
 * Posiciones nuevas a partir del orden pedido. `null` si el orden no es EXACTAMENTE el de estos pasos (falta uno, sobra
 * uno, se repite o es de otra subcuenta): aplicar la mitad dejaría el catálogo en un orden que nadie eligió.
 */
export function posicionesSegunOrden(
  pasos: readonly { id: string }[],
  orden: readonly string[]
): PosicionPaso[] | null {
  if (orden.length !== pasos.length) return null
  const ids = new Set(pasos.map((p) => p.id))
  const vistos = new Set<string>()
  const filas: PosicionPaso[] = []
  for (const [position, id] of orden.entries()) {
    if (!ids.has(id) || vistos.has(id)) return null
    vistos.add(id)
    filas.push({ id, position })
  }
  return filas
}

/**
 * Índice `sale_id → step_id` del progreso guardado. Una fila con `step_id` vacío se ignora (un hueco no es un paso);
 * si llegaran dos filas para la misma venta gana la última, que es la que la base de datos permite (`PRIMARY KEY`
 * por `(tenant_id, sale_id)`), pero el helper no depende de eso para no romper la pantalla.
 */
export function indexarProgreso(filas: readonly { sale_id: string; step_id: string | null }[]): Record<string, string> {
  const mapa: Record<string, string> = {}
  for (const fila of filas) {
    if (!fila.sale_id || !fila.step_id) continue
    mapa[fila.sale_id] = fila.step_id
  }
  return mapa
}
