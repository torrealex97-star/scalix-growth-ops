import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

// SMOKE E2E — PANEL DE KPIs POR COHORTE (P6): conectores y exportación CSV
//
// Fija el comportamiento corregido en la revisión de P6:
//   · el aviso «Webhook entrante: pendiente» se pinta UNA vez por conector pendiente, sin
//     duplicarlo ni mezclarlo con «configurado»;
//   · reordenar conectores guarda la prioridad con PUT /connectors y actualiza la lista SIN
//     volver a pedir el panel (no hay GET de /students/kpis tras el clic), y el orden se restaura;
//   · el CSV de todas las cohortes y el de la cohorte descargan con su nombre, BOM de Excel y el
//     NPS negativo como número (-100), sin el apóstrofo de neutralización de fórmulas.
//
// Fixtures (scripts/e2e/setup-tenant.mjs): la cohorte 'E2E Mentoría · E2E Cohort' con una venta
// real y NPS 2 (detractor) deja el NPS de la cohorte en -100; el tenant queda sin secretos de
// webhook entrante guardados. El teardown borra formaciones y ventas al terminar la suite.

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const fixtures = JSON.parse(readFileSync(join(root, 'test-results', 'e2e-fixtures.json'), 'utf8'))
const tenant = fixtures.slug
const panelUrl = `/api/${tenant}/evergreen/students/kpis`
const connectorsUrl = `${panelUrl}/connectors`
const seccionConectores = '#conectores-origen'
const seccionTabla = 'section[aria-labelledby="tabla-cohortes"]'

/** Espera el CSV que dispara un botón (el panel lo descarga como blob con un enlace temporal). */
async function descargarCsv(page, boton) {
  const [descarga] = await Promise.all([page.waitForEvent('download'), boton.click()])
  const csv = readFileSync(await descarga.path(), 'utf8')
  return { nombre: descarga.suggestedFilename(), csv }
}

test.describe('KPIs por cohorte — conectores y exportación CSV', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/${tenant}/students/kpis`)
    await expect(page.getByRole('heading', { name: 'KPIs por cohorte', exact: true })).toBeVisible()
    // Empieza plegado: es ajuste, no lectura diaria.
    await page.getByRole('heading', { name: 'De dónde llegan las formaciones', exact: true }).click()
  })

  test('el aviso de webhook pendiente aparece una sola vez en cada conector', async ({ page }) => {
    const res = await page.request.get(panelUrl)
    expect(res.ok()).toBe(true)
    const panel = await res.json()
    expect(panel.ok).toBe(true)

    const pendientes = panel.conectores.filter((c) => c.webhook_listo === false)
    expect(pendientes.length, 'el fixture debe dejar al menos un webhook pendiente').toBeGreaterThan(0)

    const lista = page.locator(`${seccionConectores} li`)
    for (const conector of pendientes) {
      const tarjeta = lista.filter({ has: page.getByRole('heading', { name: conector.etiqueta, exact: true }) })
      await expect(tarjeta).toHaveCount(1)
      // Exactamente una vez: el aviso no se repite en la descripción ni en otra línea.
      await expect(tarjeta.getByText(/Webhook entrante:\s*pendiente/)).toHaveCount(1)
      await expect(tarjeta.getByText(/Webhook entrante:\s*configurado/)).toHaveCount(0)
    }
    // Un conector con el webhook ya configurado no puede enseñar el aviso de pendiente.
    for (const conector of panel.conectores.filter((c) => c.webhook_listo === true)) {
      const tarjeta = lista.filter({ has: page.getByRole('heading', { name: conector.etiqueta, exact: true }) })
      await expect(tarjeta.getByText(/Webhook entrante:\s*pendiente/)).toHaveCount(0)
    }
  })

  test('reordenar conectores guarda la prioridad y actualiza la lista sin recargar el panel', async ({ page }) => {
    const tarjetas = page.locator(`${seccionConectores} li`)
    await expect(tarjetas.first()).toBeVisible()
    const etiquetas = tarjetas.locator('h3')
    const ordenInicial = await etiquetas.allInnerTexts()
    expect(ordenInicial).toHaveLength(5)

    // Cuenta solo los GET del panel: recargar datos tras reordenar sería una regresión.
    let panelGets = 0
    const estadosPut = []
    page.on('request', (req) => {
      if (req.method() !== 'GET') return
      if (new URL(req.url()).pathname === panelUrl) panelGets += 1
    })
    page.on('response', (res) => {
      if (res.request().method() === 'PUT' && new URL(res.url()).pathname === connectorsUrl)
        estadosPut.push(res.status())
    })

    // Bajar el primer conector un puesto: [A, B, …] → [B, A, …].
    const primero = ordenInicial[0]
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === connectorsUrl),
      page.getByRole('button', { name: `Bajar ${primero}`, exact: true }).click(),
    ])
    expect(resp.status()).toBe(200)
    await expect(page.getByText('Prioridad de conectores guardada').first()).toBeVisible()
    await expect(etiquetas).toHaveText([ordenInicial[1], ordenInicial[0], ...ordenInicial.slice(2)])
    expect(panelGets, 'reordenar no debe volver a pedir el panel').toBe(0)

    // Restaurar el orden inicial para no dejar el tenant QA con la prioridad cambiada.
    const [respRestore] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === connectorsUrl),
      page.getByRole('button', { name: `Subir ${primero}`, exact: true }).click(),
    ])
    expect(respRestore.status()).toBe(200)
    await expect(etiquetas).toHaveText(ordenInicial)
    expect(panelGets).toBe(0)
    expect(estadosPut).toEqual([200, 200])
  })

  test('exporta el CSV de todas y el de la cohorte, con el NPS negativo como número', async ({ page }) => {
    const tabla = page.locator(seccionTabla)
    await expect(tabla.getByText(fixtures.kpiCohorte, { exact: true }).first()).toBeVisible()
    await expect(tabla.getByRole('row', { name: new RegExp(fixtures.kpiCohorte) })).toContainText('-100')

    // CSV de todas las cohortes.
    const { nombre: nombreTodo, csv: csvTodo } = await descargarCsv(
      page,
      page.getByRole('button', { name: 'Exportar todo (CSV)', exact: true })
    )
    expect(nombreTodo).toMatch(/^kpis-cohortes-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(csvTodo.charCodeAt(0)).toBe(0xfeff) // BOM para Excel
    const lineasTodo = csvTodo.replace(/^\uFEFF/, '').split('\n')
    const cabecera = lineasTodo[0].split(';')
    expect(cabecera[0]).toBe('programa')
    const idxNps = cabecera.indexOf('nps')
    expect(idxNps).toBeGreaterThan(-1)
    const fila = lineasTodo
      .slice(1)
      .map((linea) => linea.split(';'))
      .find((celdas) => celdas[0] === fixtures.kpiPrograma && celdas[1] === fixtures.kpiCohorte)
    expect(fila, `debe existir la fila ${fixtures.kpiPrograma} · ${fixtures.kpiCohorte}`).toBeTruthy()
    expect(fila).toHaveLength(cabecera.length)
    expect(fila[idxNps]).toBe('-100') // número negativo, sin apóstrofo de fórmula
    expect(fila[idxNps]).not.toBe("'-100")
    await expect(page.getByText('CSV descargado').first()).toBeVisible()

    // CSV de la cohorte seleccionada (la única del fixture, seleccionada por defecto).
    const botonCohorte = page.getByRole('button', { name: 'CSV de esta cohorte', exact: true })
    await expect(botonCohorte).toBeVisible()
    const { nombre: nombreCohorte, csv: csvCohorte } = await descargarCsv(page, botonCohorte)
    expect(nombreCohorte).toMatch(/^kpis-e2e-mentoria-e2e-cohort-\d{4}-\d{2}-\d{2}\.csv$/)
    const lineasCohorte = csvCohorte.replace(/^\uFEFF/, '').split('\n')
    expect(lineasCohorte).toHaveLength(2)
    expect(lineasCohorte[1].split(';')[idxNps]).toBe('-100')
  })
})
