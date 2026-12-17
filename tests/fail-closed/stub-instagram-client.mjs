// Doble mínimo del cliente de Instagram: `lib/instagram/client.ts` usa «parameter properties» de
// TypeScript, que el type-stripping de Node no soporta, así que no se puede importar tal cual en
// una prueba de ejecución. `lib/youtube/backfill` solo necesita `refreshOwnMediaUrl`; el resto de
// este arnés ya prueba con el cliente falso de Supabase, no con la API de Meta.
export async function refreshOwnMediaUrl() {
  return null
}
