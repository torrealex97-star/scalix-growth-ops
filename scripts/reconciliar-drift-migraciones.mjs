// Reconcilia `supabase_migrations.schema_migrations` con los ficheros del repo, con evidencia.
//
// Dos operaciones, ambas justificadas por `npm run auditar:drift` (docs/AUDITORIA_DRIFT_MIGRACIONES.md):
//   1. RENUMERAR filas cuya migración se aplicó con otro número y hoy tiene fichero con el mismo SQL
//      (26 casos). No se borra nada: cambia el número de la fila para que coincida con el repo, así
//      `db push` ve la migración como aplicada y no la reejecuta.
//   2. REGISTRAR los ficheros cuyo efecto está verificado en el catálogo (aplicado-verificado) o
//      cuyo cuerpo quedó superado por una migración posterior ya aplicada (superado).
//
// NUNCA registra un fichero con veredicto `pendiente-decision` (data repair financiero) ni toca
// filas marcadas `efecto-parcial`.
//
// Uso: node scripts/reconciliar-drift-migraciones.mjs           (plan, sin tocar nada)
//      node scripts/reconciliar-drift-migraciones.mjs --commit  (aplica en una transacción)

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'
import { leerEnvLocal } from './env-local.mjs'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const commit = process.argv.includes('--commit')
const informe = JSON.parse(readFileSync('/tmp/drift.json', 'utf8'))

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
const url = `postgres://postgres.${ref}:${encodeURIComponent(decodeURIComponent(u.password))}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres`
const sql = postgres(url, { max: 1, idle_timeout: 3, connect_timeout: 10, prepare: false })

const nombres = new Map(
  readdirSync(join(raiz, 'supabase/migrations'))
    .filter((f) => /^\d{14}_.*\.sql$/.test(f))
    .map((f) => [f.slice(0, 14), f.slice(15).replace(/\.sql$/, '')])
)

const renombrables = informe.huerfanas.filter((h) => h.veredicto === 'renombrada' && h.mismaVersionDestino)
const registrables = informe.ficheros.filter(
  (f) => !f.registrado && ['aplicado-verificado', 'superado'].includes(f.veredicto)
)

const yaRegistradas = new Set(
  (await sql`select version from supabase_migrations.schema_migrations`).map((r) => r.version)
)

console.log(`RENUMERAR (${renombrables.length}):`)
for (const h of renombrables) {
  const colision = yaRegistradas.has(h.mismaVersionDestino)
  console.log(`  ${h.version} -> ${h.mismaVersionDestino}  ${colision ? '⚠️ destino ya registrado, SE OMITE' : ''}`)
}
console.log(`REGISTRAR (${registrables.length}):`)
for (const f of registrables) console.log(`  ${f.version}  ${f.veredicto}`)

if (!commit) {
  console.log('\nPlan sin aplicar. Repite con --commit.')
  await sql.end({ timeout: 2 })
  process.exit(0)
}

await sql.begin(async (tx) => {
  for (const h of renombrables) {
    if (yaRegistradas.has(h.mismaVersionDestino)) continue
    await tx`update supabase_migrations.schema_migrations
             set version = ${h.mismaVersionDestino}
             where version = ${h.version}`
    yaRegistradas.delete(h.version)
    yaRegistradas.add(h.mismaVersionDestino)
  }
  for (const f of registrables) {
    if (yaRegistradas.has(f.version)) continue
    const nombre = nombres.get(f.version)
    if (!nombre) continue
    await tx`insert into supabase_migrations.schema_migrations (version, name)
             values (${f.version}, ${nombre})`
    yaRegistradas.add(f.version)
  }
  await tx`notify pgrst, 'reload schema'`
})

const total = await sql`select count(*)::int n from supabase_migrations.schema_migrations`
console.log(`\nHecho. Filas en schema_migrations: ${total[0].n}`)
await sql.end({ timeout: 3 })
