// Doble de `@/lib/supabase/server`: el cliente de sesión de Next usa cookies y contexto de
// petición, que no existen al llamar al handler desde un test. Devuelve el mismo cliente falso
// (con `auth.getUser()` resuelto) para que la ruta siga su camino normal.
import * as fake from './fake-supabase.mjs'

export const createClient = fake.createClient
export const createServerClient = fake.createServerClient
export const createServiceClient = fake.createClient

export default fake
