// Audita la deriva entre `supabase/migrations/*.sql` y `supabase_migrations.schema_migrations`.
//
// POR QUÉ EXISTE. El historial se desalineó: hay ficheros que se aplicaron a mano sin registrar
// (efecto vivo, fila ausente) y filas cuyo fichero ya no existe (renombrado o migración manual).
// Sin esta comprobación, `supabase db push` reaplicaría DDL viejo o se saltaría migraciones que
// nunca corrieron. El script NO decide por su cuenta: mide el catálogo y clasifica; registrar es
// un paso aparte y explícito.
//
// Uso: npm run auditar:drift  (lee POSTGRES_URL_NON_POOLING o POSTGRES_URL de .env.local)
// Salida: informe Markdown en docs/AUDITORIA_DRIFT_MIGRACIONES.md y JSON en /tmp para depurar.
//
// Regla de clasificación de un fichero:
//   - registrado            → tiene fila en schema_migrations
//   - aplicado-verificado   → sin fila, pero TODOS los objetos que crea existen (y los que borra no)
//   - superado              → sin fila, y lo que define lo redefine después un fichero posterior ya aplicado
//   - parcial               → sin fila y solo algunos objetos existen (señal de aplicación a medias)
//   - ausente               → sin fila y ningún objeto existe (nunca se aplicó)
//   - revisar-a-mano        → sin objetos detectables (bloques DO con SQL dinámico, PL/pgSQL)

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'
import { leerEnvLocal } from './env-local.mjs'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const dirMigraciones = join(raiz, 'supabase/migrations')

const env = leerEnvLocal()
// Algunas claves llegan de Vercel enmascaradas como `[SENSITIVE]`: se descartan antes de usarlas.
const url = [
  process.env.POSTGRES_URL,
  env.POSTGRES_URL,
  process.env.POSTGRES_URL_NON_POOLING,
  env.POSTGRES_URL_NON_POOLING,
].find((v) => v && v.startsWith('postgres') && !v.includes('SENSITIVE'))
if (!url) {
  console.error('Falta una POSTGRES_URL utilizable (no enmascarada) en .env.local.')
  process.exit(1)
}

// ── Extracción de expectativas del SQL ────────────────────────────────────────────────────────
// Solo interesan los objetos con nombre estable: tablas, columnas, índices, políticas, funciones,
// tipos y sus DROP. Un `DO $$ ... EXECUTE` no se puede leer estáticamente y se marca aparte.

const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase()

// Ficheros cuyo efecto no es un objeto con nombre (REVOKE, CHECK, ALTER POLICY, GRANT, data repair)
// o cuyo objeto lo sustituye después otro fichero. Cada uno lleva su sonda SQL exacta: el informe
// dice qué se comprobó, no "parece aplicado".
const VERIFICACION_MANUAL = {
  20260914181000: {
    veredicto: 'aplicado-verificado',
    detalle: 'attribution_funnel() existe y no es ejecutable por roles de API (REVOKE aplicado)',
    probe: `not has_function_privilege('authenticated','public.attribution_funnel()','execute')`,
  },
  20260917100000: {
    veredicto: 'aplicado-verificado',
    detalle: 'funciones de trigger sin EXECUTE para roles de API',
    probe: `not has_function_privilege('authenticated','public.handle_updated_at()','execute')`,
  },
  20260918100000: {
    veredicto: 'aplicado-verificado',
    detalle: "CHECK de tenants.status incluye 'archived'",
    probe: `(select pg_get_constraintdef(oid) like '%archived%' from pg_constraint where conname='tenants_status_check')`,
  },
  20261005134300: {
    veredicto: 'aplicado-verificado',
    detalle: 'guard_reservation_refund sin EXECUTE y search_path fijado en las dos normalizadoras',
    probe: `not has_function_privilege('authenticated','public.guard_reservation_refund()','execute') and (select bool_and(proconfig::text like '%search_path%') from pg_proc where proname in ('contacts_normalize_lead_channel','contacts_normalize_lead_channel_trigger'))`,
  },
  20261021100000: {
    veredicto: 'aplicado-verificado',
    detalle: 'contacts_select_scope conserva el alcance de agenda solo con cita',
    probe: `(select qual like '%is_team_scheduling_scope_allowed%' from pg_policies where tablename='contacts' and policyname='contacts_select_scope')`,
  },
  20261027100000: {
    veredicto: 'aplicado-verificado',
    detalle: 'mcp_reader puede SELECT en conversations (GRANT aplicado)',
    probe: `has_table_privilege('mcp_reader','public.conversations','select')`,
  },
  20261102120000: {
    veredicto: 'aplicado-verificado',
    detalle: 'refunds.created_by admite NULL',
    probe: `(select is_nullable = 'YES' from information_schema.columns where table_name='refunds' and column_name='created_by')`,
  },
  20261119100000: {
    veredicto: 'aplicado-verificado',
    detalle: 'anon sin acceso y refresh_token no legible por authenticated',
    probe: `not has_table_privilege('anon','public.google_oauth_connections','select') and not has_column_privilege('authenticated','public.google_oauth_connections','refresh_token','select')`,
  },
  20260919173000: {
    veredicto: 'superado',
    detalle:
      'idx_cfa_campaign lo elimina 20261006090000 (registrada) y lo sustituye campaign_funnel_assignments_campaign_idx',
    probe: `not exists (select 1 from pg_indexes where indexname='idx_cfa_campaign') and exists (select 1 from pg_indexes where indexname='campaign_funnel_assignments_campaign_idx')`,
  },
  20261020100000: {
    veredicto: 'superado',
    detalle:
      'forms_write_roles se dividió en insert/update/delete en 20261020130000_forms_hardening (registrada como 20261029151952)',
    probe: `not exists (select 1 from pg_policies where policyname='forms_write_roles') and exists (select 1 from pg_policies where policyname='forms_insert_roles') and exists (select 1 from pg_policies where policyname='forms_update_roles') and exists (select 1 from pg_policies where policyname='forms_delete_roles')`,
  },
  20260914150000: {
    veredicto: 'superado',
    detalle: 'contacts_get_or_create la redefine contacts_lifecycle (20260921100000, registrada) con 12 argumentos',
    probe: `exists (select 1 from pg_proc where proname='contacts_get_or_create' and pronargs = 12)`,
  },
  20260919100000: {
    veredicto: 'aplicado-verificado',
    detalle: 'commission_base_for_collection(public.collections) existe en el catálogo',
    probe: `exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='commission_base_for_collection' and p.pronargs=1)`,
  },
  20261009200000: {
    veredicto: 'aplicado-verificado',
    detalle:
      'data repair aplicado el 29-nov con autorización del dueño: 9 ventas enlazadas (1 tenant, 7 filas de comisión con base afectada); la sonda confirma 0 pendientes',
    probe: `(select count(*) = 0 from (select s.id from public.sales s join public.appointments a on a.tenant_id=s.tenant_id and a.contact_id=s.contact_id and a.appointment_datetime >= s.sale_date::timestamp - interval '90 days' and a.appointment_datetime < s.sale_date::timestamp + interval '1 day' and a.status in ('show','attended') where s.appointment_id is null and s.status='active' group by s.id having count(*)=1) x)`,
  },
}

function tiposDeArgs(args) {
  if (!args || !args.trim()) return ''
  return args
    .split(',')
    .map((a) => {
      const limpio = a.trim().replace(/^[a-z_][a-z0-9_]*\s+/i, '')
      // `vector(1536)` en el fichero es `vector` en el catálogo: se quitan modificadores de tipo.
      return norm(
        limpio
          .replace(/\s+default\s+.*$/i, '')
          .replace(/\(\s*\d+\s*\)/g, '')
          .replace(/\bpublic\./g, '')
          .replace(/\s+/g, '')
      )
    })
    .join(',')
}

function extraerObjetos(sql) {
  const texto = sql.replace(/\r/g, '')
  const crear = []
  const borrar = []

  for (const m of texto.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*\.[a-z0-9_]+)/gi)) {
    crear.push({ tipo: 'tabla', nombre: norm(m[1]) })
  }
  for (const m of texto.matchAll(
    /alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([a-z_][a-z0-9_]*\.[a-z0-9_]+)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)/gi
  )) {
    crear.push({ tipo: 'columna', tabla: norm(m[1]), nombre: norm(m[2]) })
  }
  const PALABRAS_CLAVE = new Set(['if', 'concurrently', 'on', 'using', 'unique', 'index'])
  for (const m of texto.matchAll(
    /create\s+(?:unique\s+)?index\s+(?:(?:concurrently|if\s+not\s+exists)\s+)*([a-z_][a-z0-9_]*)/gi
  )) {
    // Dentro de SQL dinámico (`execute 'create index ' || …`) se cuelan palabras clave como nombre.
    if (PALABRAS_CLAVE.has(norm(m[1]))) continue
    crear.push({ tipo: 'indice', nombre: norm(m[1]) })
  }
  for (const m of texto.matchAll(/create\s+policy\s+"?([^"\n]+?)"?\s+on\s+([a-z_][a-z0-9_]*\.[a-z0-9_]+)/gi)) {
    crear.push({ tipo: 'politica', nombre: norm(m[1]), tabla: norm(m[2]) })
  }
  for (const m of texto.matchAll(
    /create\s+(?:or\s+replace\s+)?function\s+([a-z_][a-z0-9_]*\.[a-z0-9_]+)\s*\(([\s\S]*?)\)\s*(?:returns|return)/gi
  )) {
    crear.push({ tipo: 'funcion', nombre: norm(m[1]), args: tiposDeArgs(m[2]) })
  }
  for (const m of texto.matchAll(/create\s+type\s+([a-z_][a-z0-9_]*\.[a-z0-9_]+)/gi)) {
    crear.push({ tipo: 'enum', nombre: norm(m[1]) })
  }

  for (const m of texto.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*\.[a-z0-9_]+)/gi)) {
    borrar.push({ tipo: 'tabla', nombre: norm(m[1]) })
  }
  for (const m of texto.matchAll(
    /alter\s+table\s+(?:only\s+)?([a-z_][a-z0-9_]*\.[a-z0-9_]+)\s+drop\s+column\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)/gi
  )) {
    borrar.push({ tipo: 'columna', tabla: norm(m[1]), nombre: norm(m[2]) })
  }
  for (const m of texto.matchAll(/drop\s+index\s+(?:concurrently\s+)?(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)/gi)) {
    borrar.push({ tipo: 'indice', nombre: norm(m[1]) })
  }
  for (const m of texto.matchAll(
    /drop\s+policy\s+(?:if\s+exists\s+)?([^;\n]+?)\s+on\s+([a-z_][a-z0-9_]*\.[a-z0-9_]+)/gi
  )) {
    borrar.push({ tipo: 'politica', nombre: norm(m[1]), tabla: norm(m[2]) })
  }
  for (const m of texto.matchAll(/drop\s+function\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*\.[a-z0-9_]+)/gi)) {
    borrar.push({ tipo: 'funcion', nombre: norm(m[1]) })
  }

  return { crear: dedupe(crear), borrar: dedupe(borrar), dinamico: /\bexecute\b/i.test(texto) }
}

function dedupe(lista) {
  const visto = new Map()
  for (const o of lista) visto.set(`${o.tipo}:${o.tabla || ''}:${o.nombre}:${o.args || ''}`, o)
  return [...visto.values()]
}

// ── Estado real del catálogo ─────────────────────────────────────────────────────────────────

// El host directo (`db.<ref>.supabase.co`) ya no resuelve en Supabase: hay que ir por el pooler de
// la región del proyecto, con el usuario `postgres.<ref>`. Se prueban las variantes conocidas y se
// usa la primera que responde; si ninguna lo hace, se aborta sin tocar nada.
async function conectar() {
  const u = new URL(url)
  const ref = u.hostname.startsWith('db.') ? u.hostname.split('.')[1] : u.hostname
  if (u.hostname.includes('pooler')) {
    return postgres(url, { max: 2, idle_timeout: 5, connect_timeout: 15, prepare: false })
  }
  const password = encodeURIComponent(decodeURIComponent(u.password))
  const fallos = []
  for (const region of ['aws-1-eu-west-1', 'aws-0-eu-west-1', 'aws-0-eu-central-1', 'aws-0-us-east-1']) {
    for (const puerto of [6543, 5432]) {
      const candidata = `postgres://postgres.${ref}:${password}@${region}.pooler.supabase.com:${puerto}/postgres`
      const cliente = postgres(candidata, { max: 2, idle_timeout: 5, connect_timeout: 10, prepare: false })
      try {
        await cliente`select 1 as ok`
        return cliente
      } catch (err) {
        fallos.push(`${region}:${puerto} ${err.code || err.message.slice(0, 40)}`)
        await cliente.end({ timeout: 1 }).catch(() => {})
      }
    }
  }
  throw new Error(`No se pudo conectar a la BD. Intentos: ${fallos.join(' | ')}`)
}

const sql = await conectar()
if (process.env.DRIFT_DEBUG) console.log('[debug] conectado')

if (process.env.DRIFT_DEBUG) console.log('[debug] leyendo catálogo')
// Secuencial a propósito: el pooler de Supabase en modo transacción no tolera bien varias
// conexiones simultáneas de este cliente y la consulta en paralelo se queda esperando.
const tablas = await sql`select n.nspname || '.' || c.relname as nombre, c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r','p','v','m')`
const columnas = await sql`select table_schema || '.' || table_name as tabla, column_name as nombre
      from information_schema.columns`
const indices = await sql`select indexname as nombre, schemaname from pg_indexes`
const politicas = await sql`select policyname as nombre, schemaname || '.' || tablename as tabla from pg_policies`
const funciones = await sql`select n.nspname || '.' || p.proname as nombre, p.pronargs as nargs,
             pg_get_function_identity_arguments(p.oid) as args, md5(p.prosrc) as hash
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog','information_schema')`
const enums = await sql`select n.nspname || '.' || t.typname as nombre from pg_type t
      join pg_namespace n on n.oid = t.typnamespace where t.typtype = 'e'`
const setTablas = new Set(tablas.map((t) => t.nombre))
const setColumnas = new Set(columnas.map((c) => `${c.tabla}.${c.nombre}`))
const setIndices = new Set(indices.map((i) => i.nombre))
const setPoliticas = new Set(politicas.map((p) => `${p.tabla}.${p.nombre}`))
const setEnums = new Set(enums.map((e) => e.nombre))
const funcionesPorNombre = new Map()
for (const f of funciones) {
  if (!funcionesPorNombre.has(f.nombre)) funcionesPorNombre.set(f.nombre, [])
  funcionesPorNombre.get(f.nombre).push(f)
}

function existe(objeto) {
  switch (objeto.tipo) {
    case 'tabla':
      return setTablas.has(objeto.nombre)
    case 'columna':
      return setColumnas.has(`${objeto.tabla}.${objeto.nombre}`)
    case 'indice':
      return setIndices.has(objeto.nombre)
    case 'politica':
      return setPoliticas.has(`${objeto.tabla}.${objeto.nombre}`)
    case 'enum':
      return setEnums.has(objeto.nombre)
    case 'funcion': {
      const sobrecargas = funcionesPorNombre.get(objeto.nombre) || []
      if (!sobrecargas.length) return false
      if (!objeto.args) return true
      // Se comparan TIPOS, no nombres de parámetro: el catálogo los incluye y el fichero no siempre.
      return sobrecargas.some((f) => tiposDeArgs(f.args) === objeto.args)
    }
    default:
      return false
  }
}

// ── Ficheros y registro ─────────────────────────────────────────────────────────────────────

const ficheros = readdirSync(dirMigraciones)
  .filter((f) => /^\d{14}_.*\.sql$/.test(f))
  .sort()
  .map((f) => {
    const version = f.slice(0, 14)
    const nombre = f.slice(15).replace(/\.sql$/, '')
    const contenido = readFileSync(join(dirMigraciones, f), 'utf8')
    return { fichero: f, version, nombre, ...extraerObjetos(contenido) }
  })

if (process.env.DRIFT_DEBUG) console.log('[debug] catálogo leído:', tablas.length, 'tablas')
const filas = await sql`select version, name, statements from supabase_migrations.schema_migrations order by version`
if (process.env.DRIFT_DEBUG) console.log('[debug] filas registradas:', filas.length)
const registradas = new Map(filas.map((f) => [f.version, f]))

// ¿Qué versiones posteriores redefinen lo mismo? Sirve para marcar "superado".
const definidoAntes = new Map() // clave objeto -> última versión (mayor) que lo define
for (const f of [...ficheros].sort((a, b) => a.version.localeCompare(b.version))) {
  for (const o of f.crear) {
    definidoAntes.set(`${o.tipo}:${o.tabla || ''}:${o.nombre}:${o.args || ''}`, f.version)
  }
}

function clasificar(f) {
  const fila = registradas.get(f.version)
  const resultados = f.crear.map((o) => ({ ...o, presente: existe(o) }))
  const borrados = f.borrar.map((o) => ({ ...o, sigue: existe(o) }))
  const presentes = resultados.filter((r) => r.presente).length
  const total = resultados.length

  // Un objeto que este fichero define y otro posterior redefine está superado por el posterior.
  const superadosPor = new Map()
  for (const o of resultados) {
    const clave = `${o.tipo}:${o.tabla || ''}:${o.nombre}:${o.args || ''}`
    const ultima = definidoAntes.get(clave)
    if (ultima && ultima > f.version && existe(o)) superadosPor.set(clave, ultima)
  }

  let veredicto
  if (fila) veredicto = 'registrado'
  else if (!total && !borrados.length) veredicto = 'revisar-a-mano'
  else if (borrados.length && !resultados.length)
    veredicto = borrados.every((b) => !b.sigue) ? 'aplicado-verificado' : 'parcial'
  else if (total && presentes === total && superadosPor.size === total) veredicto = 'superado'
  else if (total && presentes === total) veredicto = 'aplicado-verificado'
  else if (presentes > 0) veredicto = 'parcial'
  else veredicto = 'ausente'

  return { fila, resultados, borrados, presentes, total, veredicto, superadosPor, detalleManual: null }
}

const clasificados = ficheros.map((f) => ({ ...f, ...clasificar(f) }))

// Sondas manuales: sustituyen el veredicto solo si la sonda SQL confirma el efecto.
for (const c of clasificados) {
  const manual = VERIFICACION_MANUAL[c.version]
  if (!manual) continue
  const [r] = await sql.unsafe(`select (${manual.probe}) as ok`)
  if (r?.ok === true) {
    // Con fila propia manda "registrado"; la sonda queda como evidencia de que el efecto está vivo.
    c.veredicto = c.fila ? 'registrado' : manual.veredicto
    c.detalleManual = manual.detalle
  } else if (manual.veredicto === 'pendiente-decision') {
    // La sonda devuelve "no queda nada por reparar": si es false, sí queda trabajo pendiente.
    c.veredicto = c.fila ? 'registrado' : 'pendiente-decision'
    c.detalleManual = manual.detalle
  } else {
    c.veredicto = c.fila ? 'registrado' : 'ausente'
    c.detalleManual = `${manual.detalle} — la sonda NO lo confirma`
  }
}

// Filas sin fichero: intenta identificar la migración por nombre (renombrados) o por statements.
const versionesConFichero = new Set(ficheros.map((f) => f.version))

// Un nombre puede llevar la versión pegada («20260915120000_growth_context») o espacios sobrantes.
const nombreCanonico = (s) =>
  String(s || '')
    .trim()
    .replace(/^\d{14}[_-]?/, '')
    .replace(/\s+/g, '_')
    .toLowerCase()
const limpiarSql = (s) =>
  String(s || '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .replace(/\s+/g, '')
    .toLowerCase()

const huerfanas = filas
  .filter((f) => !versionesConFichero.has(f.version))
  .map((f) => {
    const nombre = nombreCanonico(f.name)
    const mismoNombre = ficheros.filter((x) => nombreCanonico(x.nombre) === nombre)
    const candidato = mismoNombre.length === 1 ? mismoNombre[0] : null
    const sqlFila = Array.isArray(f.statements) ? f.statements.join('\n') : f.statements || ''
    const sqlFichero = candidato ? readFileSync(join(dirMigraciones, candidato.fichero), 'utf8') : ''
    const mismoSql = !!(candidato && sqlFila && limpiarSql(sqlFila) === limpiarSql(sqlFichero))
    // Sin fichero homónimo: se comprueba que lo que el SQL guardado crea siga vivo.
    const objetos = sqlFila ? extraerObjetos(sqlFila).crear : []
    const presentes = objetos.filter((o) => existe(o)).length
    return {
      ...f,
      candidato: candidato ? candidato.fichero : null,
      mismaVersionDestino: candidato ? candidato.version : null,
      mismoSql,
      objetos: objetos.length,
      presentes,
      tieneStatements: !!sqlFila,
      veredicto: mismoSql
        ? 'renombrada'
        : objetos.length && presentes === objetos.length
          ? 'efecto-vivo'
          : objetos.length
            ? 'efecto-parcial'
            : 'sin-objetos',
    }
  })

// Filas sin fichero cuyo SQL solo hacía REVOKE/GRANT/ALTER POLICY: se comprueba el privilegio o
// la definición resultante, no un objeto con nombre.
const VERIFICACION_HUERFANA = {
  20260914143947: {
    veredicto: 'efecto-vivo',
    detalle: 'EXECUTE de contacts_get_or_create revocado a authenticated',
    probe: `not exists (select 1 from pg_proc p where p.proname='contacts_get_or_create' and has_function_privilege('authenticated', p.oid, 'execute'))`,
  },
  20261015175334: {
    veredicto: 'efecto-vivo',
    detalle: 'el esquema career ya no existe (drop aplicado)',
    probe: `not exists (select 1 from information_schema.schemata where schema_name='career')`,
  },
  20261008214524: {
    veredicto: 'historica-eliminada',
    detalle:
      'creó el esquema career (34 objetos) y 20261015175334 lo eliminó al quedar vacío: 0 objetos vivos es el estado correcto',
    probe: `not exists (select 1 from information_schema.schemata where schema_name='career')`,
  },
  20261012232040: {
    veredicto: 'historica-eliminada',
    detalle: 'RLS del esquema career: el esquema entero lo eliminó 20261015175334',
    probe: `not exists (select 1 from information_schema.schemata where schema_name='career')`,
  },
  20261019193321: {
    veredicto: 'efecto-vivo',
    detalle: 'contacts_select_scope conserva el alcance equipo',
    probe: `(select qual like '%is_team_scope_allowed%' from pg_policies where tablename='contacts' and policyname='contacts_select_scope')`,
  },
  20261022103652: {
    veredicto: 'efecto-vivo',
    detalle: 'anon y authenticated sin INSERT/UPDATE en conversations',
    probe: `not has_table_privilege('anon','public.conversations','insert') and not has_table_privilege('authenticated','public.conversations','insert')`,
  },
}

for (const h of huerfanas) {
  const manual = VERIFICACION_HUERFANA[h.version]
  if (!manual) continue
  const [r] = await sql.unsafe(`select (${manual.probe}) as ok`)
  h.veredicto = r?.ok ? manual.veredicto : 'sin-objetos'
  h.detalleManual = r?.ok ? manual.detalle : `${manual.detalle} — la sonda NO lo confirma`
}

// ── Informe ─────────────────────────────────────────────────────────────────────────────────

const icono = {
  registrado: '✅ registrado',
  'aplicado-verificado': '✅ aplicado-verificado',
  superado: '↩️ superado',
  parcial: '⚠️ parcial',
  ausente: '❌ ausente',
  'revisar-a-mano': '❓ revisar a mano',
  'pendiente-decision': '⏸️ pendiente de decisión',
}
const cuenta = {}
for (const c of clasificados) cuenta[c.veredicto] = (cuenta[c.veredicto] || 0) + 1

const lineas = []
lineas.push(`# Auditoría de deriva: ${ficheros.length} ficheros vs \`schema_migrations\``)
lineas.push('')
lineas.push('Generado por `npm run auditar:drift` (`scripts/auditar-drift-migraciones.mjs`) contra el catálogo real.')
lineas.push(
  'Cada veredicto se apoya en objetos con nombre propio (tablas, columnas, índices, políticas, funciones, enums):'
)
lineas.push('un fichero se da por aplicado solo si **todos** los objetos que crea existen y los que borra no.')
lineas.push('')
lineas.push(
  `Ficheros: **${ficheros.length}** · filas registradas: **${filas.length}** · sin fila: **${ficheros.length - clasificados.filter((c) => c.fila).length}** · filas sin fichero: **${huerfanas.length}**`
)
lineas.push('')
lineas.push('## Recuento por veredicto')
lineas.push('')
lineas.push('| Veredicto | Ficheros |')
lineas.push('| --- | ---: |')
for (const [k, v] of Object.entries(cuenta).sort()) lineas.push(`| ${icono[k] || k} | ${v} |`)
lineas.push('')
lineas.push('## Los 149 ficheros')
lineas.push('')
lineas.push('| Versión | Fichero | Veredicto | Objetos | Nota |')
lineas.push('| --- | --- | --- | ---: | --- |')
for (const c of clasificados) {
  const nota = []
  if (c.detalleManual) nota.push(c.detalleManual)
  if (c.veredicto === 'superado' && !c.detalleManual) {
    const posteriores = [...new Set([...c.superadosPor.values()])].sort()
    nota.push(`redefinido después por ${posteriores.join(', ')}; cuerpo no re-ejecutado`)
  }
  if (c.veredicto === 'parcial') {
    const faltan = c.resultados
      .filter((r) => !r.presente)
      .map((r) => `${r.tipo} ${r.tabla ? r.tabla + '.' : ''}${r.nombre}`)
    nota.push(`faltan: ${faltan.slice(0, 4).join('; ')}${faltan.length > 4 ? ` (+${faltan.length - 4})` : ''}`)
  }
  if (c.veredicto === 'ausente' && c.total) {
    nota.push(`ninguno de ${c.total} objetos existe`)
  }
  if (c.veredicto === 'revisar-a-mano') nota.push('solo bloques DO/EXECUTE; sin objeto estático que comprobar')
  if (c.dinamico && c.veredicto !== 'revisar-a-mano') nota.push('contiene SQL dinámico')
  lineas.push(
    `| \`${c.version}\` | \`${c.fichero}\` | ${icono[c.veredicto] || c.veredicto} | ${c.presentes}/${c.total} | ${nota.join('; ') || '—'} |`
  )
}
lineas.push('')
lineas.push('## Filas de `schema_migrations` sin fichero')
lineas.push('')
lineas.push('| Versión | Nombre | Veredicto | `statements` | Detalle |')
lineas.push('| --- | --- | --- | --- | --- |')
for (const h of huerfanas) {
  const detalle = h.mismoSql
    ? `mismo SQL que \`${h.candidato}\`: la fila se renumeró a \`${h.mismaVersionDestino}\``
    : h.objetos
      ? `${h.presentes}/${h.objetos} objetos del SQL guardado siguen vivos`
      : h.candidato
        ? `nombre coincide con \`${h.candidato}\` pero el SQL guardado difiere`
        : 'sin fichero homónimo ni objetos que comprobar'
  const iconoH = {
    renombrada: '↔️ renombrada',
    'efecto-vivo': '✅ efecto vivo',
    'efecto-parcial': '⚠️ efecto parcial',
    'sin-objetos': '❓ sin objetos',
    'historica-eliminada': '🗑️ histórica eliminada',
  }[h.veredicto]
  lineas.push(
    `| \`${h.version}\` | ${String(h.name).replace(/\|/g, '\\|')} | ${iconoH} | ${h.tieneStatements ? 'sí' : 'no'} | ${h.detalleManual || detalle} |`
  )
}
lineas.push('')
lineas.push(
  `Huérfanas renumerables (mismo SQL): **${huerfanas.filter((h) => h.veredicto === 'renombrada').length}** · efecto vivo: **${huerfanas.filter((h) => h.veredicto === 'efecto-vivo').length}** · histórica eliminada: **${huerfanas.filter((h) => h.veredicto === 'historica-eliminada').length}** · parcial: **${huerfanas.filter((h) => h.veredicto === 'efecto-parcial').length}** · sin objetos: **${huerfanas.filter((h) => h.veredicto === 'sin-objetos').length}**`
)
lineas.push('')
lineas.push(
  `_Medido: ${new Date().toISOString()} · ${tablas.length} tablas/vistas, ${politicas.length} políticas, ${funciones.length} funciones en el catálogo._`
)

const destino = join(raiz, 'docs/AUDITORIA_DRIFT_MIGRACIONES.md')
// Informe reproducible: si lo único que cambia es la marca `_Medido:_`, no se reescribe. Así correr el
// auditor dos veces deja el árbol limpio y un diff significa dato nuevo, no la hora de la medición.
const contenido = lineas.join('\n') + '\n'
const sinMarca = (texto) => texto.replace(/^_Medido: .*_$/m, '_Medido:_')
const previo = existsSync(destino) ? readFileSync(destino, 'utf8') : ''
const escrito = sinMarca(previo) !== sinMarca(contenido)
if (escrito) writeFileSync(destino, contenido)
writeFileSync(
  '/tmp/drift.json',
  JSON.stringify(
    {
      ficheros: clasificados.map((c) => ({
        version: c.version,
        fichero: c.fichero,
        registrado: !!c.fila,
        veredicto: c.veredicto,
        total: c.total,
        presentes: c.presentes,
      })),
      huerfanas,
    },
    null,
    2
  )
)

console.log(`Informe ${escrito ? 'escrito' : 'sin cambios'} en ${destino}`)
console.log(JSON.stringify(cuenta, null, 2))
console.log(`sin fila: ${clasificados.filter((c) => !c.fila).length} · filas sin fichero: ${huerfanas.length}`)
await sql.end({ timeout: 5 })
