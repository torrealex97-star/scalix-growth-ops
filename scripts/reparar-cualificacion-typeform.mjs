// REPARA LA CUALIFICACIÓN QUE CALENDLY PISÓ A TYPEFORM.
//
// El webhook de Calendly reemplazaba `contacts.qualification` y `appointments.qualification` con su
// propio formulario (a veces solo el teléfono), así que leads que ya habían contestado ingresos o
// compromiso en Typeform se quedaban en «sin datos». El webhook ya fusiona (no reemplaza); este
// script recupera el histórico desde `raw_events` de Typeform, que conserva la respuesta completa.
//
// Solo AÑADE/RESTAURA respuestas: usa la misma `fusionarCualificacion` (lo nuevo por pregunta gana,
// lo que no preguntó se conserva). No borra nada, no toca citas canceladas y no imprime datos
// personales. DRY-RUN POR DEFECTO: para escribir hace falta `--escribir`.
//
// Uso:
//   node --import ./tests/register.mjs scripts/reparar-cualificacion-typeform.mjs [slug]
//   node --import ./tests/register.mjs scripts/reparar-cualificacion-typeform.mjs [slug] --escribir

import { register } from 'node:module'

register('./alias-loader.mjs', new URL('../tests/register.mjs', import.meta.url))

const { createClient } = await import('@supabase/supabase-js')
const { leerEnvLocal } = await import('./env-local.mjs')
const { normalizarRespuestaTypeform } = await import('@/lib/typeform/respuesta')
const { fusionarCualificacion } = await import('@/lib/contacts/cualificacion')

const argumentos = process.argv.slice(2)
const escribir = argumentos.includes('--escribir')
const slugFiltro = argumentos.filter((a) => !a.startsWith('--'))[0] ?? null
const limiteArg = argumentos.find((a) => a.startsWith('--limite='))
const limite = limiteArg ? Number(limiteArg.split('=')[1]) : Infinity
if (limiteArg && (!Number.isSafeInteger(limite) || limite <= 0)) {
  console.error('--limite debe ser un entero mayor que 0')
  process.exit(1)
}

const env = leerEnvLocal()
const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '')
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local')
  process.exit(1)
}
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

// Solo respuestas que aportan a la cualificación (evita mezclar encuestas de feedback).
const PREGUNTA_CUALIFICA =
  /ingres|generando al mes|facturas|cuanto ganas|invertir|invirtiendo|inversion|compromiso|comprometid|escala del 1 al 10|capacidad economica/i

// Postgres jsonb devuelve las claves ordenadas (`{a,q}`) y JS las conserva en el orden de inserción
// (`{q,a}`). Se comparan los valores con las claves ordenadas para no reescribir lo que no cambió.
const ordenarClaves = (v) =>
  Array.isArray(v)
    ? v.map(ordenarClaves)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, ordenarClaves(v[k])])
        )
      : v
const igualdadDeValor = (a, b) => JSON.stringify(ordenarClaves(a)) === JSON.stringify(ordenarClaves(b))

const stats = {
  eventos: 0,
  sinContacto: 0,
  contactosActualizados: 0,
  citasActualizadas: 0,
  sinCambios: 0,
}

const tenantsQuery = sb.from('tenants').select('id, slug').eq('status', 'active')
const { data: tenants, error: tenantsErr } = slugFiltro ? await tenantsQuery.eq('slug', slugFiltro) : await tenantsQuery
if (tenantsErr) {
  console.error('No se pudieron leer las subcuentas:', tenantsErr.message)
  process.exit(1)
}

// `raw_events` puede tener miles de filas: se pagina con orden determinista y sin `select('*')`.
let procesados = 0
for (const tenant of tenants ?? []) {
  for (let from = 0; ; from += 500) {
    if (procesados >= limite) break
    const { data: eventos, error } = await sb
      .from('raw_events')
      .select('id, payload, received_at')
      .eq('tenant_id', tenant.id)
      .eq('source', 'typeform')
      .eq('processing_status', 'normalized')
      .order('received_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + 499)
    if (error) {
      console.error('No se pudieron leer los eventos de Typeform:', error.message)
      process.exit(1)
    }
    const lote = eventos ?? []
    for (const evento of lote) {
      if (procesados >= limite) break
      procesados++
      stats.eventos++
      const r = normalizarRespuestaTypeform(evento.payload, [])
      if (!r || r.proposito !== 'lead' || !r.email || !r.respuestas.some((x) => PREGUNTA_CUALIFICA.test(x.q))) {
        continue
      }
      const { data: contactos, error: cErr } = await sb
        .from('contacts')
        .select('id, qualification')
        .eq('tenant_id', tenant.id)
        .is('merged_into', null)
        .eq('email_normalized', r.email)
        .limit(2)
      if (cErr) {
        console.error('No se pudo buscar el contacto:', cErr.message)
        continue
      }
      if (!contactos || contactos.length !== 1) {
        stats.sinContacto++
        continue
      }
      const contacto = contactos[0]
      const actual = contacto.qualification ?? null
      // El historial se procesa de antiguo a reciente: lo que ya está guardado puede ser de un
      // evento posterior y manda. El evento solo rellena lo que falta (así re-ejecutar no retrocede).
      const fusionada = fusionarCualificacion(r.cualificacion, actual ?? {})
      let cambio = false
      if (!igualdadDeValor(fusionada, actual)) {
        cambio = true
        stats.contactosActualizados++
        if (escribir) {
          const { error: uErr } = await sb
            .from('contacts')
            .update({ qualification: fusionada, qualification_updated_at: new Date().toISOString() })
            .eq('id', contacto.id)
            .eq('tenant_id', tenant.id)
          if (uErr) console.warn('No se pudo actualizar el contacto', contacto.id.slice(0, 8), uErr.message)
        }
      }

      const { data: citas, error: aErr } = await sb
        .from('appointments')
        .select('id, status, qualification')
        .eq('tenant_id', tenant.id)
        .eq('contact_id', contacto.id)
      if (aErr) {
        console.warn('No se pudieron leer las citas:', aErr.message)
        continue
      }
      for (const cita of citas ?? []) {
        if (/cancel/i.test(cita.status ?? '')) continue
        const propia = cita.qualification ?? null
        const fusionCita = fusionarCualificacion(r.cualificacion, propia ?? {})
        if (igualdadDeValor(fusionCita, propia)) continue
        cambio = true
        stats.citasActualizadas++
        if (escribir) {
          const { error: aUpdErr } = await sb
            .from('appointments')
            .update({ qualification: fusionCita })
            .eq('id', cita.id)
            .eq('tenant_id', tenant.id)
          if (aUpdErr) console.warn('No se pudo actualizar la cita', cita.id.slice(0, 8), aUpdErr.message)
        }
      }
      if (!cambio) stats.sinCambios++
    }
    if (lote.length < 500) break
  }
}

console.log(
  `${escribir ? 'APLICADO' : 'DRY-RUN (sin escribir; añade --escribir para aplicar)'} · eventos=${stats.eventos} · contactos=${stats.contactosActualizados} · citas=${stats.citasActualizadas} · sinContacto=${stats.sinContacto} · sinCambios=${stats.sinCambios}`
)
