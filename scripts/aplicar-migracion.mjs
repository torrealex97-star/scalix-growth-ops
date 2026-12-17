// Aplica UNA migración del repo contra la base real, con dry-run por defecto.
//
// POR QUÉ EXISTE. El historial se desalineó y varias migraciones se aplicaron a mano sin registrar.
// Para cerrar la deriva hay que poder (a) probar un fichero dentro de una transacción y revertirlo,
// y (b) aplicarlo y registrar su versión EXACTA, en la misma transacción, sin `supabase db push`
// (que intentaría reaplicar las 60 versiones sin fila).
//
// Uso:
//   node scripts/aplicar-migracion.mjs 20261110110000            # dry-run: BEGIN … verificación … ROLLBACK
//   node scripts/aplicar-migracion.mjs 20261110110000 --commit    # aplica + registra + notify pgrst
//
// No imprime credenciales. Aborta si el fichero no existe, si la versión ya está registrada o si el
// SQL falla (entonces no queda nada aplicado: la transacción entera se revierte).

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'
import { leerEnvLocal } from './env-local.mjs'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const version = process.argv[2]
const commit = process.argv.includes('--commit')
if (!version || !/^\d{14}$/.test(version)) {
  console.error('Uso: node scripts/aplicar-migracion.mjs <version 14 dígitos> [--commit]')
  process.exit(1)
}

const env = leerEnvLocal()
const base = [process.env.POSTGRES_URL, env.POSTGRES_URL].find(
  (v) => v && v.startsWith('postgres') && !v.includes('SENSITIVE')
)
if (!base) {
  console.error('Falta POSTGRES_URL utilizable en .env.local.')
  process.exit(1)
}

const u = new URL(base)
const ref = u.hostname.startsWith('db.') ? u.hostname.split('.')[1] : u.hostname
const password = encodeURIComponent(decodeURIComponent(u.password))
const pooler = `postgres://postgres.${ref}:${password}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres`
const sql = postgres(pooler, { max: 1, idle_timeout: 3, connect_timeout: 10, prepare: false })

const { readdirSync } = await import('node:fs')
const nombreFichero = readdirSync(join(raiz, 'supabase/migrations')).find((f) => f.startsWith(`${version}_`))
if (!nombreFichero) {
  console.error(`No existe ningún fichero con la versión ${version}.`)
  await sql.end({ timeout: 2 })
  process.exit(1)
}
const contenido = readFileSync(join(raiz, 'supabase/migrations', nombreFichero), 'utf8')
const nombre = nombreFichero.slice(15).replace(/\.sql$/, '')

const [fila] = await sql`select version from supabase_migrations.schema_migrations where version = ${version}`
if (fila) {
  console.error(`La versión ${version} ya está registrada: no se reaplica.`)
  await sql.end({ timeout: 2 })
  process.exit(2)
}

// `sql.begin` confirma al volver del callback y revierte si el callback lanza: por eso el dry-run
// lanza una excepción marcada y el modo real termina normalmente. Cualquier error del propio SQL
// (incluidos los VERIFY con RAISE EXCEPTION) revierte todo y se reporta tal cual.
const ROLLBACK = Symbol('rollback')
try {
  await sql.begin(async (tx) => {
    await tx.unsafe(contenido)
    if (commit) {
      await tx`insert into supabase_migrations.schema_migrations (version, name)
               values (${version}, ${nombre})`
      await tx`notify pgrst, 'reload schema'`
      return
    }
    throw ROLLBACK
  })
} catch (err) {
  if (err !== ROLLBACK) {
    console.error(`FALLÓ ${nombreFichero}: ${err.message}`)
    console.error('No quedó nada aplicado (transacción revertida).')
    await sql.end({ timeout: 2 })
    process.exit(3)
  }
}

console.log(`${commit ? 'APLICADA Y REGISTRADA' : 'DRY-RUN OK (revertido)'}: ${nombreFichero}`)
await sql.end({ timeout: 3 })
