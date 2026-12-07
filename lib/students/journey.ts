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

/** Paso de una venta dentro del journey, o `null` si todavía no se ha movido (no es el primero: es «sin paso»). */
export function pasoDeVenta(progreso: Record<string, string>, saleId: string): string | null {
  return progreso[saleId] ?? null
}
