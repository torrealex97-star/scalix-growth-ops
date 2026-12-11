#!/usr/bin/env node
// Watchdog de producción: UNA petición a la home pública por pasada. Sin sesión, sin cookies y sin
// leer el cuerpo de la respuesta (puede llevar datos de subcuenta y el repo es público).
//
// El 10-dic-2026 Vercel bloqueó el equipo por fair use (Fluid CPU) y producción sirvió 402
// `DEPLOYMENT_DISABLED` durante ~12 h sin que nadie se enterara. Este script es la sonda que lo
// detecta; lo dispara GitHub Actions, nunca un cron de Vercel, para no gastar la CPU que falta.
//
// Uso: node scripts/watchdog-produccion.mjs [--url https://…] [--salida /ruta/sonda.json]
// Salida: JSON con { ok, motivo, estado, vercelError, intentos, url }. Exit 0 si responde 200.
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

export const URL_POR_DEFECTO = 'https://app.scalixsystems.com/'
export const TIMEOUT_MS = 10_000
export const INTENTOS = 3
export const ESPERA_MS = 5_000

/**
 * Decide si una respuesta significa «producción viva». Solo 200 cuenta: un 3xx, un 401 o un 5xx
 * son estados que el operador tiene que mirar, y un 402 con `x-vercel-error` es el bloqueo de Vercel.
 */
export function evaluarRespuesta({ status, vercelError = null }) {
  if (status === 200) return { ok: true, motivo: 'Producción responde 200' }
  if (status === 402)
    return {
      ok: false,
      motivo: `HTTP 402 · Vercel bloqueó el despliegue (${vercelError || 'DEPLOYMENT_DISABLED'})`,
    }
  if (status === 503)
    return {
      ok: false,
      motivo: `HTTP 503 · despliegue pausado en Vercel (${vercelError || 'DEPLOYMENT_PAUSED'})`,
    }
  if (status >= 500) return { ok: false, motivo: `HTTP ${status} · error del servidor` }
  if (status >= 300 && status < 400) return { ok: false, motivo: `HTTP ${status} · redirección inesperada` }
  return { ok: false, motivo: `HTTP ${status} · respuesta inesperada` }
}

/** Sonda con reintentos: un fallo de red puntual no debe abrir una incidencia. */
export async function comprobar({
  url = URL_POR_DEFECTO,
  intentos = INTENTOS,
  esperaMs = ESPERA_MS,
  timeoutMs = TIMEOUT_MS,
  fetchImpl = fetch,
} = {}) {
  let ultimo = { ok: false, motivo: 'Sin intentos', estado: null, vercelError: null, intentos: 0, url }
  for (let i = 1; i <= intentos; i++) {
    try {
      // `redirect: 'manual'`: un redirect silencioso a una página rota no puede pasar por 200.
      const res = await fetchImpl(url, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'user-agent': 'growthops-watchdog',
          'cache-control': 'no-cache',
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
      const vercelError = res.headers?.get?.('x-vercel-error') ?? null
      const veredicto = evaluarRespuesta({ status: res.status, vercelError })
      ultimo = { ...veredicto, estado: res.status, vercelError, intentos: i, url }
      if (veredicto.ok) return ultimo
    } catch (error) {
      const agotado = error?.name === 'TimeoutError' || error?.name === 'AbortError'
      ultimo = {
        ok: false,
        motivo: agotado ? `Sin respuesta: tiempo agotado (${timeoutMs / 1000} s)` : 'Sin respuesta: fallo de red',
        estado: null,
        vercelError: null,
        intentos: i,
        url,
      }
    }
    if (i < intentos) await new Promise((r) => setTimeout(r, esperaMs))
  }
  return ultimo
}

async function main() {
  const { values } = parseArgs({
    options: {
      url: { type: 'string', default: URL_POR_DEFECTO },
      salida: { type: 'string' },
      intentos: { type: 'string', default: String(INTENTOS) },
      'espera-ms': { type: 'string', default: String(ESPERA_MS) },
    },
  })

  // Cache-buster: la sonda no puede leer un 200 viejo de la caché de CDN.
  const url = new URL(values.url)
  url.searchParams.set('watchdog', Date.now().toString(36))

  const resultado = await comprobar({
    url: url.toString(),
    intentos: Math.max(1, Number(values.intentos) || INTENTOS),
    esperaMs: Math.max(0, Number(values['espera-ms']) || 0),
  })

  const json = JSON.stringify(resultado, null, 2)
  console.log(json)
  if (values.salida) writeFileSync(values.salida, json)
  process.exitCode = resultado.ok ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
