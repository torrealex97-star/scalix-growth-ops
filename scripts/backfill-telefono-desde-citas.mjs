// RELLENO DEL TELÉFONO QUE YA ESTÁ CONTESTADO EN LAS CITAS IMPORTADAS.
//
// El pull de Calendly ya lee la respuesta del formulario (misma rama), pero solo en las citas que
// vuelva a leer. Las citas viejas conservan la respuesta en `raw_payload`: en producción hay
// contactos con el número contestado y la ficha sin teléfono.
//
// DRY-RUN POR DEFECTO: no escribe nada. Cuenta, clasifica y enseña ids de contacto; NUNCA imprime
// nombres, emails ni teléfonos. Para escribir hace falta `--escribir`.
//
// Reglas (no inventa y no pisa):
//   · Solo rellena fichas SIN teléfono. El UPDATE lleva guard `.is('phone', null)`: si alguien lo
//     rellena entre el dry-run y la escritura, esa ficha no se toca.
//   · Si el contacto ya tiene otro número, no se toca (se cuenta aparte).
//   · Si sus citas traen números distintos, no se elige uno: queda para revisión humana.
//
// Uso:
//   node --import ./tests/register.mjs scripts/backfill-telefono-desde-citas.mjs [slug]
//   node --import ./tests/register.mjs scripts/backfill-telefono-desde-citas.mjs [slug] --escribir
//   (sin slug: todas las subcuentas activas; `--limite=N` acota cuántas fichas se escriben;
//    `--desde=AAAA-MM-DD` limita a las citas de esa fecha en adelante)

import { register } from 'node:module'

// Mismo loader de alias '@/' que la suite, para importar la función canónica del teléfono.
register('./alias-loader.mjs', new URL('../tests/register.mjs', import.meta.url))

const { createClient } = await import('@supabase/supabase-js')
const { leerEnvLocal } = await import('./env-local.mjs')
const { telefonoDeRespuestas } = await import('@/lib/qualification')

const argumentos = process.argv.slice(2)
const escribir = argumentos.includes('--escribir')
const limiteArg = argumentos.find((a) => a.startsWith('--limite='))
const limite = limiteArg ? Number(limiteArg.split('=')[1]) : Infinity
const desdeArg = argumentos.find((a) => a.startsWith('--desde='))?.split('=')[1] ?? null
const slugFiltro = argumentos.filter((a) => !a.startsWith('--'))[0] ?? null

if (limiteArg && (!Number.isSafeInteger(limite) || limite <= 0)) {
  console.error('--limite debe ser un entero mayor que 0')
  process.exit(1)
}

// Se valida ANTES de convertir: `new Date(valor).toISOString()` lanza RangeError si la fecha no vale.
let desde = null
if (desdeArg) {
  const fecha = new Date(`${desdeArg}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desdeArg) || Number.isNaN(fecha.getTime())) {
    console.error('--desde debe ser una fecha AAAA-MM-DD')
    process.exit(1)
  }
  desde = fecha.toISOString()
}

const env = leerEnvLocal()
const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '')
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local')
  process.exit(1)
}
const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })

/** Citas Calendly con contacto, paginadas de 1000 en 1000 (el tope de PostgREST). */
async function leerCitas(tenantId) {
  const filas = []
  for (let desdeFila = 0; ; desdeFila += 1000) {
    let consulta = sb
      .from('appointments')
      .select('id, contact_id, raw_payload')
      .eq('tenant_id', tenantId)
      .eq('external_source', 'calendly')
      .not('contact_id', 'is', null)
    if (desde) consulta = consulta.gte('appointment_datetime', desde)
    const { data, error } = await consulta.order('id', { ascending: true }).range(desdeFila, desdeFila + 999)
    if (error) throw new Error(`appointments: ${error.message}`)
    filas.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return filas
}

/** Teléfonos contestados por contacto, sacados del payload de sus citas. */
function telefonoPorContacto(citas) {
  const porContacto = new Map()
  let conRespuesta = 0
  for (const cita of citas) {
    const numero = telefonoDeRespuestas(cita.raw_payload?.invitee?.questions_and_answers)
    if (!numero) continue
    conRespuesta++
    if (!porContacto.has(cita.contact_id)) porContacto.set(cita.contact_id, new Set())
    porContacto.get(cita.contact_id).add(numero)
  }
  return { porContacto, conRespuesta }
}

/** Fichas de esos contactos, en lotes de 200. */
async function leerContactos(tenantId, ids) {
  const fichas = new Map()
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb
      .from('contacts')
      .select('id, phone')
      .eq('tenant_id', tenantId)
      .in('id', ids.slice(i, i + 200))
    if (error) throw new Error(`contacts: ${error.message}`)
    for (const f of data ?? []) fichas.set(String(f.id), f.phone ?? null)
  }
  return fichas
}

const mismoNumero = (a, b) => a.replace(/[^\d]/g, '') === b.replace(/[^\d]/g, '')

const q = sb.from('tenants').select('id, slug, name').eq('status', 'active').order('name')
const { data: tenants, error: tErr } = slugFiltro ? await q.eq('slug', slugFiltro) : await q
if (tErr) throw new Error(`tenants: ${tErr.message}`)

console.log(`Subcuentas activas: ${tenants.length}${slugFiltro ? ` (filtro slug=${slugFiltro})` : ''}`)
console.log(
  `MODALIDAD: ${escribir ? 'ESCRITURA (solo fichas sin teléfono y con un único número contestado)' : 'DRY-RUN (no escribe nada)'}`
)
if (desde) console.log(`Ventana: citas desde ${desdeArg}`)

for (const t of tenants) {
  console.log(`\n[${t.slug}]`)
  const citas = await leerCitas(t.id)
  const { porContacto, conRespuesta } = telefonoPorContacto(citas)
  const ids = [...porContacto.keys()]
  const fichas = await leerContactos(t.id, ids)

  const rellenar = []
  const yaIgual = []
  const otroNumero = []
  const conflicto = []
  let sinFicha = 0

  for (const id of ids) {
    const numeros = [...porContacto.get(id)]
    if (!fichas.has(id)) {
      sinFicha++
      continue
    }
    if (numeros.length > 1) {
      conflicto.push(id)
      continue
    }
    const actual = fichas.get(id)
    if (!actual) {
      rellenar.push({ id, phone: numeros[0] })
      continue
    }
    if (mismoNumero(actual, numeros[0])) yaIgual.push(id)
    else otroNumero.push(id)
  }

  console.log(`  Citas Calendly leídas: ${citas.length} (con respuesta de teléfono: ${conRespuesta})`)
  console.log(`  Contactos distintos con respuesta: ${ids.length}`)
  console.log(`  A rellenar (ficha sin teléfono y un solo número): ${rellenar.length}`)
  console.log(`  Ya con ese teléfono: ${yaIgual.length}`)
  console.log(`  Con OTRO teléfono (no se toca): ${otroNumero.length}`)
  console.log(`  Con números distintos entre sus citas (revisión): ${conflicto.length}`)
  if (sinFicha > 0) console.log(`  Sin ficha de contacto (contact_id huérfano): ${sinFicha}`)

  if (!escribir) {
    if (rellenar.length > 0) {
      console.log(
        `  Ejemplos (id de contacto): ${rellenar
          .slice(0, 5)
          .map((r) => r.id)
          .join(', ')}`
      )
    }
    continue
  }

  let escritos = 0
  const errores = []
  for (const fila of rellenar.slice(0, limite)) {
    const { data, error } = await sb
      .from('contacts')
      .update({ phone: fila.phone })
      .eq('tenant_id', t.id)
      .eq('id', fila.id)
      .is('phone', null)
      .select('id')
    if (error) {
      errores.push(`${fila.id}: ${error.message}`)
      continue
    }
    if ((data ?? []).length > 0) escritos++
  }
  for (const e of errores) console.log(`    ERROR: ${e}`)

  // Verificación: de los que se iban a rellenar, cuántos siguen sin teléfono.
  const despues = await leerContactos(
    t.id,
    rellenar.map((r) => r.id)
  )
  const siguenVacios = [...despues.values()].filter((phone) => !phone).length
  console.log(
    `  Escritos: ${escritos} de ${rellenar.length} propuestos` +
      (limite < rellenar.length ? ` (tope --limite=${limite})` : '')
  )
  console.log(`  Siguen sin teléfono: ${siguenVacios}`)
}

console.log(
  escribir
    ? '\nBackfill terminado (escrito).'
    : '\nDry-run terminado: no se escribió nada. Repite con --escribir para aplicar.'
)
