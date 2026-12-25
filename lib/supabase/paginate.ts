// Lectura COMPLETA de una consulta de PostgREST, página a página.
//
// POR QUÉ EXISTE. PostgREST devuelve como máximo 1.000 filas por petición (el tope por defecto de
// Supabase) y NO avisa de que ha recortado: la consulta responde `ok` con las primeras 1.000. Una
// suma sobre eso —gasto de campañas, cash collected, comisiones del mes— da un número más pequeño
// que el real y con toda la pinta de ser correcto. Es el fallo silencioso más caro de esta base de
// datos. Aquí se recorren TODAS las páginas, en un solo sitio.
//
// El tipo es estructural a propósito: encaja con cualquier query builder de supabase-js sin
// arrastrar sus genéricos.

export type RangeQuery<T> = {
  range: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>
}

export const PAGE_SIZE = 1000

export type PaginatedResult<T> = {
  rows: T[]
  /** `null` si no se pudo leer. Un hueco no es un cero: quien llama debe distinguirlo. */
  error: string | null
  /** `true` si se alcanzó el tope de páginas y por tanto PUEDE faltar información. */
  truncated: boolean
}

/**
 * `make` se llama una vez por página y debe devolver una consulta NUEVA (los builders de
 * supabase-js no se pueden reutilizar tras ejecutarlos).
 */
export async function fetchAllRows<T>(
  make: () => RangeQuery<T>,
  opts: { pageSize?: number; maxPages?: number } = {}
): Promise<PaginatedResult<T>> {
  const pageSize = opts.pageSize ?? PAGE_SIZE
  const maxPages = opts.maxPages ?? 50
  const rows: T[] = []
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize
    const { data, error } = await make().range(from, from + pageSize - 1)
    if (error) return { rows, error: error.message, truncated: false }
    const batch = data ?? []
    rows.push(...batch)
    if (batch.length < pageSize) return { rows, error: null, truncated: false }
  }
  return { rows, error: null, truncated: true }
}

/**
 * `fetchAllRows` con la forma `{ data, error }` de supabase-js, para usarla dentro de un `Promise.all`.
 *
 * Sustituye a `.range(0, 49999)`: pedir 50.000 filas NO salta el tope de 1.000 del servidor, solo lo esconde. `make` tiene
 * que ordenar por una columna única. Si se llega al tope de páginas es un ERROR, no un dato corto con pinta de correcto.
 */
export async function leerTodas<T>(
  make: () => RangeQuery<T>
): Promise<{ data: T[] | null; error: { message: string } | null }> {
  const { rows, error, truncated } = await fetchAllRows(make)
  if (error) return { data: null, error: { message: error } }
  if (truncated) return { data: null, error: { message: 'Hay más datos de los que se pueden leer de una vez' } }
  return { data: rows, error: null }
}

/**
 * Las primeras `max` filas en el orden de `make` («las N últimas»), por páginas. `truncado` dice si había más: es lo que
 * la pantalla usa para avisar de que la cifra es parcial. Un `.limit(max)` mayor de 1.000 no sirve: devuelve 1.000 y el
 * aviso no salta nunca.
 */
export async function leerHasta<T>(
  make: () => RangeQuery<T>,
  max: number
): Promise<{ data: T[] | null; error: { message: string; code?: string } | null; truncado: boolean }> {
  const filas: T[] = []
  while (filas.length <= max) {
    const { data, error } = await make().range(filas.length, filas.length + PAGE_SIZE - 1)
    if (error) return { data: null, error, truncado: false }
    filas.push(...(data ?? []))
    if ((data?.length ?? 0) < PAGE_SIZE) break
  }
  return { data: filas.slice(0, max), error: null, truncado: filas.length > max }
}
