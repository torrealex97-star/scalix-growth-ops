import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { consultarMetricas } from '../lib/metrics/consulta.ts'
import { lastRunsByJob } from '../lib/integrations/sync-runs.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const periodo = { desde: '2026-01-01', hasta: '2026-01-31' }

// W6 · ANALÍTICA. Tres huecos que se pintaban como cero:
//   · el KPI automático devolvía 0 agendas/ventas/cash si fallaba una lectura y el panel del
//     closer guardaba ese informe encima del real;
//   · la cobertura de atribución del brief decía «0 de 0» cuando fallaban sus counts;
//   · el historial de syncs se convertía en «nunca ejecutada» ante cualquier error.

function clienteConFalloDeCount(tablaRota) {
  return {
    from(tabla) {
      const q = {
        select() {
          return q
        },
        eq() {
          return q
        },
        gte() {
          return q
        },
        lte() {
          return q
        },
        or() {
          return q
        },
        in() {
          return q
        },
        order() {
          return q
        },
        range: async () => ({ data: [], error: null }),
        then(resolve) {
          return Promise.resolve({
            count: tablaRota === tabla ? null : tabla === 'contacts' ? 7 : 2,
            error: tablaRota === tabla ? { message: 'timeout del count' } : null,
          }).then(resolve)
        },
      }
      return q
    },
  }
}

test('atribución: un count ilegible es null y se declara como fuente con error', async () => {
  const r = await consultarMetricas(clienteConFalloDeCount('contacts'), 't1', periodo)
  assert.equal(r.atribucion.contactos, null)
  assert.equal(r.atribucion.conAtribucion, 2)
  assert.ok(r.fuentesConError.some((f) => f.fuente === 'totalContactos'))
  assert.equal(r.fuentesConError.find((f) => f.fuente === 'totalContactos').error, 'timeout del count')
})

test('el brief no compara coberturas cuando falta uno de los counts', () => {
  const ruta = leer('app/api/[tenant]/evergreen/metricas/brief/route.ts')
  assert.match(ruta, /contactos !== null && conAtribucion !== null/)
  assert.match(ruta, /la cobertura es desconocida/)
})

test('kpi/auto: fallo de lectura → 500, nunca métricas en cero', () => {
  const ruta = leer('app/api/[tenant]/evergreen/kpi/auto/route.ts')
  assert.match(ruta, /\[setterAll, closerAll, salesRes, collRes\]\.find\(\(r\) => r\.error\)/)
  assert.match(ruta, /No se pudieron leer los KPI/)
  assert.match(ruta, /parseYmd\(date\)/)
  assert.ok(!ruta.includes('new Date(`${date}T00:00:00Z`)'), 'no debe volver a inventar un día UTC')
})

test('plantillas KPI: un error de lectura corta el esqueleto y ofrece Reintentar', () => {
  const pagina = leer('app/[tenant]/kpi/templates/page.tsx')
  assert.match(pagina, /setLoadError\(error\.message \|\| 'No se pudieron leer las plantillas'\)/)
  assert.match(pagina, /setLoading\(false\)/)
  assert.match(pagina, /loadError \? \(/)
  assert.match(pagina, /Reintentar/)
})

test('el panel KPI no guarda un informe automático con auto vacío', () => {
  const panel = leer('components/kpi/KPIReportPanel.tsx')
  assert.match(panel, /primerError\(templatesRes, sinInforme \? null : reportRes, recentRes, membersRes\)/)
  assert.match(panel, /No se pudo cargar el KPI/)
  assert.match(panel, /No se pudieron calcular los KPI automáticos/)
  assert.match(panel, /if \(isFullyAuto\) \{\s*setLoading\(false\)\s*return/)
  assert.match(panel, /\(!fullyAuto \|\| !autoError\) &&/)
  assert.match(panel, /Reintentar/)
})

test('lastRunsByJob: la tabla ausente no rompe, pero un error real lanza', async () => {
  const sb = {
    from() {
      return {
        update: () => ({ eq: () => ({ lt: async () => ({ error: null }) }) }),
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: async () => ({ data: null, error: { message: 'permission denied' } }),
            }),
          }),
        }),
      }
    },
  }
  await assert.rejects(() => lastRunsByJob(sb, 't1'), /No se pudo leer el historial de sincronizaciones/)
})

test('data-health no convierte el fallo del historial en «nunca ejecutada»', () => {
  const ruta = leer('app/api/[tenant]/evergreen/settings/data-health/route.ts')
  assert.ok(!/lastRunsByJob\([^)]*\)\.catch/.test(ruta))
  assert.match(ruta, /const ejecuciones = await lastRunsByJob/)
})
