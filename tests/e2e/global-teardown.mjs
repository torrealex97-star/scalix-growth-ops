// Global teardown de Playwright: limpia la actividad transaccional del tenant del CI para que
// las métricas de su tenant no crezcan indefinidamente corrida tras corrida (ventas, cobros,
// comisiones, contratos, cuotas, auditoría de negocio…). Los fixtures (contactos, productos,
// planes, usuario) NO se tocan: el setup los reutiliza tal cual.
//
// Corre SIEMPRE (pase o falle la suite — Playwright ejecuta globalTeardown aunque los tests
// fallen) y es idempotente: sobre un tenant ya limpio borra 0 filas sin error.
//
// Es el único sitio del repo (junto al setup) que usa SUPABASE_SERVICE_ROLE_KEY para escribir:
// solo corre en local y en CI, nunca en el runtime de la app.
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { limpiarActividadTenant } from '../../lib/e2e/limpieza.ts'
import { resolverTenantE2E } from '../../lib/e2e/tenant.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
// dotenv plano NO lee .env.local (eso lo hace Next): cargar ambos, .env.local con prioridad.
dotenv.config({ path: join(root, '.env.local') })
dotenv.config()

export default async function globalTeardown() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) {
    console.warn('[e2e-teardown] Sin credenciales de Supabase: no se limpia el tenant QA')
    return
  }

  // Tenant propio del CI (por defecto 'qa-e2e-ci'): el resolvedor rechaza los de QA manual.
  // Las credenciales van por env, nunca en el repo.
  const { slug } = resolverTenantE2E(process.env)
  const sb = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data: tenant } = await sb.from('tenants').select('id').eq('slug', slug).single()
  if (!tenant) {
    console.warn(`[e2e-teardown] El tenant ${slug} no existe (fixtures no corrieron): nada que limpiar`)
    return
  }

  const { ok, total, resultados } = await limpiarActividadTenant(sb, tenant.id)

  const detalle = resultados
    .filter((r) => (r.filas ?? 0) > 0)
    .map((r) => `${r.tabla}=${r.filas}`)
    .join(', ')
  if (ok) console.log(`[e2e-teardown] Tenant ${slug} limpio (${total} filas borradas${detalle ? `: ${detalle}` : ''})`)
  else
    console.error(
      `[e2e-teardown] Limpieza con errores: ${resultados
        .filter((r) => r.error)
        .map((r) => r.error)
        .join(' · ')}`
    )
}
