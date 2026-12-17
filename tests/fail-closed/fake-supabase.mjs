// Cliente Supabase FALSO para las pruebas de ejecución de «un hueco no es un cero».
//
// No habla con la red: cada consulta devuelve lo que diga la configuración vigente de
// `globalThis.__falloLectura` — { fallos: { tabla: {message, code} }, datos: { tabla: fila|filas } }.
// Sirve para provocar un fallo de LECTURA real (el `{ error }` de supabase-js) y comprobar qué
// responde la ruta de verdad: si la ruta lo sirve como 403/404/lista vacía, el test falla.
//
// El builder es «thenable»: `await sb.from('x').select().eq().maybeSingle()` resuelve el resultado,
// y cualquier método de PostgREST encadena devolviendo el mismo builder.

function config() {
  const c = globalThis.__falloLectura
  if (!c) throw new Error('Falta globalThis.__falloLectura: configura el fallo antes de llamar a la ruta')
  return c
}

class Query {
  constructor(table) {
    this.table = table
    this._single = null
    this.count = false
  }

  select(_cols, opts) {
    if (opts && opts.count) this.count = true
    return this
  }

  insert() {
    this.escritura = true
    return this
  }

  update() {
    this.escritura = true
    return this
  }

  upsert() {
    this.escritura = true
    return this
  }

  delete() {
    this.escritura = true
    return this
  }

  // Todos los filtros/orden/paginación son no-ops: el test decide el resultado por tabla.
  eq() {
    return this
  }
  neq() {
    return this
  }
  gt() {
    return this
  }
  gte() {
    return this
  }
  lt() {
    return this
  }
  lte() {
    return this
  }
  like() {
    return this
  }
  ilike() {
    return this
  }
  is() {
    return this
  }
  in() {
    return this
  }
  or() {
    return this
  }
  not() {
    return this
  }
  filter() {
    return this
  }
  match() {
    return this
  }
  order() {
    return this
  }
  limit() {
    return this
  }
  range() {
    return this
  }
  abortSignal() {
    return this
  }
  maybeSingle() {
    this._single = 'maybe'
    return this
  }
  single() {
    this._single = 'one'
    return this
  }
  csv() {
    return this
  }

  resultado() {
    const cfg = config()
    const fallo = (cfg.fallos || {})[this.table]
    if (fallo) {
      const error = {
        message: fallo.message || `fallo simulado en ${this.table}`,
        code: fallo.code ?? 'XX000',
        details: '',
        hint: '',
      }
      return { data: null, error, count: null, status: 500, statusText: 'Internal Server Error' }
    }
    const fila = (cfg.datos || {})[this.table]
    if (this.escritura) {
      return { data: fila ?? null, error: null, count: null, status: 200, statusText: 'OK' }
    }
    if (this._single) {
      const una = Array.isArray(fila) ? (fila[0] ?? null) : (fila ?? null)
      return { data: una, error: null, count: this.count ? 1 : null, status: 200, statusText: 'OK' }
    }
    const filas = fila === undefined ? [] : Array.isArray(fila) ? fila : [fila]
    return { data: filas, error: null, count: this.count ? filas.length : null, status: 200, statusText: 'OK' }
  }

  then(resolve, reject) {
    return Promise.resolve(this.resultado()).then(resolve, reject)
  }

  catch(reject) {
    return Promise.resolve(this.resultado()).catch(reject)
  }
}

export function createClient() {
  const sb = {
    from(table) {
      return new Query(table)
    },
    rpc() {
      return new Query('rpc')
    },
    auth: {
      getUser: async () => ({ data: { user: { id: 'u-test', email: 'test@example.test' } }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      admin: {
        deleteUser: async () => ({ data: null, error: null }),
        createUser: async () => ({ data: { user: { id: 'u-test' } }, error: null }),
      },
    },
    storage: {
      from: () => ({
        upload: async () => ({ data: null, error: null }),
        download: async () => ({ data: null, error: null }),
        remove: async () => ({ data: null, error: null }),
        createSignedUrl: async () => ({ data: { signedUrl: 'https://example.test/x.pdf' }, error: null }),
        getPublicUrl: () => ({ data: { publicUrl: 'https://example.test/x.pdf' } }),
      }),
    },
  }
  return sb
}

export const createServerClient = createClient
export const createBrowserClient = createClient

export default { createClient, createServerClient, createBrowserClient }
