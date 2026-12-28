import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'

// SMOKE E2E — LO QUE SE GUARDA, SE QUEDA (fichas C-01 a C-09, C-15 y C-18)
//
// Estas siete altas no decían a qué subcuenta pertenecían y la base de datos las rechazaba. Cada test
// guarda por la pantalla, RECARGA y comprueba que el dato sigue ahí, y que está en la subcuenta abierta.
// C-08 y C-09: si el guardado falla, la pantalla lo dice (la respuesta de error se simula en el navegador).

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const fixtures = JSON.parse(readFileSync(join(root, 'test-results', 'e2e-fixtures.json'), 'utf8'))
const tenant = fixtures.slug

const db = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })

let subcuenta
test.beforeAll(async () => {
  const { data, error } = await db().from('tenants').select('id').eq('slug', tenant).single()
  expect(error).toBeNull()
  subcuenta = data.id
})

// En la tabla de Contenido el título es un campo editable: se busca por su valor, no por su texto.
const piezaEnTabla = (page, titulo) => page.locator(`input[value="${titulo}"]`).first()

const nombre = (que) => `E2E alta ${que} ${Date.now()}`

// Lo que responde la base de datos cuando el rol no puede escribir.
const RECHAZO = {
  status: 403,
  contentType: 'application/json',
  body: JSON.stringify({ code: '42501', message: 'new row violates row-level security policy' }),
}

async function guardadoEnSuSubcuenta(tabla, columna, valor) {
  const { data, error } = await db().from(tabla).select('tenant_id').eq(columna, valor)
  expect(error).toBeNull()
  expect(data).toEqual([{ tenant_id: subcuenta }])
}

test.describe('Altas: se guardan en la subcuenta abierta', () => {
  test('C-01 · nueva pieza de contenido', async ({ page }) => {
    const titulo = nombre('pieza')
    await page.goto(`/${tenant}/marketing/contenido`)
    await page.getByRole('button', { name: 'Nueva pieza' }).click()
    const modal = page.getByRole('dialog')
    await modal.getByPlaceholder('Título').fill(titulo)
    await modal.getByRole('button', { name: 'Crear' }).click()
    await expect(page.getByText('Pieza creada')).toBeVisible()

    await page.reload()
    await expect(piezaEnTabla(page, titulo)).toBeVisible()
    await guardadoEnSuSubcuenta('content_items', 'title', titulo)
  })

  test('C-02 · guion revisado que se guarda como idea', async ({ page }) => {
    // El guion ya generado se deja en la cola local: se prueba el guardado, no la IA.
    const titulo = nombre('guion')
    const trabajo = {
      cmId: 'e2e-guion',
      label: 'E2E guion',
      permalink: 'https://example.com/reel',
      transcript: 'transcripción de prueba',
      save: false,
      status: 'done',
      draft: { title: titulo, hook: 'gancho', script: 'cuerpo', caption: 'pie', notes: 'notas' },
    }
    await page.addInitScript(
      ([clave, valor]) => {
        if (!localStorage.getItem(clave)) localStorage.setItem(clave, valor)
      },
      [`tenant:${tenant}:iaw_script_jobs`, JSON.stringify([trabajo])]
    )
    await page.goto(`/${tenant}/marketing/contenido`)
    await page.getByRole('button', { name: 'Abrir', exact: true }).click()
    await page.getByRole('button', { name: 'Añadir a Contenido como IDEA' }).click()
    await expect(page.getByText('Añadido a Ideas').first()).toBeVisible()

    await page.reload()
    await expect(piezaEnTabla(page, titulo)).toBeVisible()
    await guardadoEnSuSubcuenta('content_items', 'title', titulo)
  })

  test('C-03 · contrato de alumno', async ({ page }) => {
    const titulo = nombre('contrato')
    await page.goto(`/${tenant}/contratos`)
    await page.getByRole('button', { name: 'Añadir contrato' }).click()
    const modal = page.getByRole('dialog')
    await modal.getByPlaceholder('Título del contrato').fill(titulo)
    await modal.getByRole('button', { name: 'Crear' }).click()
    await expect(page.getByText('Contrato creado')).toBeVisible()

    await page.reload()
    await expect(page.getByText(titulo).first()).toBeVisible()
    await guardadoEnSuSubcuenta('contracts', 'title', titulo)
  })

  test('C-05 · nota rápida en un contacto', async ({ page }) => {
    const nota = nombre('nota')
    await page.goto(`/${tenant}/crm/contactos`)
    const fila = page.locator('tr', { has: page.locator(`a[href$="/crm/contactos/${fixtures.contactId}"]`) }).first()
    await fila.getByTitle('Nota').click()
    await page.getByPlaceholder('Escribe una nota…').fill(nota)
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(page.getByText('Nota añadida')).toBeVisible()

    await guardadoEnSuSubcuenta('contact_notes', 'note', nota)
  })

  test('C-06 · objetivo del mes', async ({ page }) => {
    const abrir = async () => {
      await page.goto(`/${tenant}/kpi/templates?tab=objetivos`)
    }
    await abrir()
    await page.getByRole('button', { name: 'Nuevo objetivo' }).click()
    await page.getByRole('dialog').getByPlaceholder('p. ej. 30000').fill('43210')
    await page.getByRole('dialog').getByRole('button', { name: 'Crear objetivo' }).click()
    await expect(page.getByText('Objetivo creado')).toBeVisible()

    await abrir()
    await expect(page.getByText(/43\.?210/).first()).toBeVisible()
    await guardadoEnSuSubcuenta('targets', 'target_value', 43210)
  })

  test('C-07 · vista guardada del dashboard', async ({ page }) => {
    const vista = nombre('vista')
    page.on('dialog', (d) => d.accept(vista))
    await page.goto(`/${tenant}/dashboard`)
    await page.getByRole('button', { name: 'Guardar vista' }).click()
    const opcion = page.locator('option', { hasText: vista })
    await expect(opcion).toHaveCount(1)

    await page.reload()
    await expect(opcion).toHaveCount(1)
    await guardadoEnSuSubcuenta('saved_dashboard_views', 'name', vista)
  })

  test('C-08 · si la vista no se guarda, se avisa', async ({ page }) => {
    page.on('dialog', (d) => d.accept(nombre('vista fallida')))
    await page.route('**/rest/v1/saved_dashboard_views*', (ruta) =>
      ruta.request().method() === 'POST' ? ruta.fulfill(RECHAZO) : ruta.continue()
    )
    await page.goto(`/${tenant}/dashboard`)
    const guardar = page.getByRole('button', { name: 'Guardar vista' })
    await guardar.click()
    await expect(page.getByText('No se pudo guardar la vista. Inténtalo de nuevo.')).toBeVisible()
    await expect(guardar).toBeEnabled()
  })

  test('C-18 · marcar «Venta» abre el alta con esa llamada; si ya hay venta, no', async ({ page }) => {
    const persona = nombre('llamada')
    const alta = async (tabla, fila) => {
      const { data, error } = await db()
        .from(tabla)
        .insert({ tenant_id: subcuenta, ...fila })
        .select('id')
        .single()
      expect(error).toBeNull()
      return data.id
    }
    const contacto = await alta('contacts', { full_name: persona })
    try {
      const cita = await alta('appointments', {
        contact_id: contacto,
        external_source: 'manual',
        appointment_datetime: new Date().toISOString(),
        status: 'show',
      })
      const abrir = async () => {
        await page.goto(`/${tenant}/crm/agendas`)
        await page.getByRole('button', { name: 'Tabla' }).click()
        // Celda de fecha de reserva (la 1.ª es la casilla de selección masiva): el centro de la fila
        // puede caer en el selector de setter, que es editable.
        await page.getByRole('row', { name: persona }).getByRole('cell').nth(1).click()
        await expect(page.getByRole('heading', { name: 'Resultado de la llamada' })).toBeVisible()
      }
      await abrir()
      await page.getByRole('combobox', { name: 'Resultado' }).click()
      await page.getByRole('option', { name: 'Venta', exact: true }).click()
      await page.waitForURL(`**/ventas/registro/nueva?contact=${contacto}&appointment=${cita}`)
      await expect(page.getByText('Producto y Plan de Pago')).toBeVisible()
      await expect(page.getByText(persona).first()).toBeVisible()
      await expect(page.getByText('ya vinculada')).toBeVisible()
      // Marcar no crea la venta: solo abre su alta.
      const { data: ventas, error } = await db().from('sales').select('id').eq('contact_id', contacto)
      expect(error).toBeNull()
      expect(ventas).toEqual([])

      await abrir()
      await expect(page.getByRole('button', { name: 'Registrar venta' })).toBeVisible()

      // Con venta ya registrada, ni aviso ni botón.
      await page.route('**/evergreen/appointments/venta?*', (ruta) => ruta.fulfill({ json: { registrada: true } }))
      const consulta = page.waitForResponse('**/evergreen/appointments/venta?*')
      await abrir()
      await consulta
      await expect(page.getByText('Falta registrar la venta')).toHaveCount(0)
    } finally {
      await db().from('appointments').delete().eq('tenant_id', subcuenta).eq('contact_id', contacto)
      await db().from('contacts').delete().eq('tenant_id', subcuenta).eq('id', contacto)
    }
  })

  test.describe('campañas', () => {
    const creadas = []
    // Campañas y gastos no están en la limpieza general: cada test borra lo suyo, también si falla.
    test.afterAll(async () => {
      if (creadas.length === 0) return
      const conceptos = creadas.map((n) => `Ads - ${n}`)
      const gastos = await db().from('expenses').delete().eq('tenant_id', subcuenta).in('concept', conceptos)
      const campanas = await db().from('campaigns').delete().eq('tenant_id', subcuenta).in('name', creadas)
      expect(gastos.error).toBeNull()
      expect(campanas.error).toBeNull()
    })

    const crear = async (page, campana) => {
      creadas.push(campana)
      // Se entra por atribución, la pestaña inicial: al crear, la pantalla pasa sola a «Campañas» (ficha C-20).
      await page.goto(`/${tenant}/marketing/adquisicion/campanas`)
      await page.getByRole('button', { name: 'Nueva campaña' }).first().click()
      await page.getByPlaceholder('Nombre de la campaña').fill(campana)
      // Las etiquetas de este formulario no están unidas a su campo: se llega por el hermano.
      await page
        .locator('label', { hasText: /^Gasto real \(€\)$/ })
        .locator('xpath=following-sibling::input')
        .fill('100')
      await page.getByRole('button', { name: 'Crear', exact: true }).click()
    }

    test('C-04 · campaña manual con su gasto', async ({ page }) => {
      const campana = nombre('campaña')
      await crear(page, campana)
      await expect(page.getByText('Campaña creada', { exact: true })).toBeVisible()

      await page.reload()
      await expect(page.getByText(campana).first()).toBeVisible()
      await guardadoEnSuSubcuenta('campaigns', 'name', campana)
      await guardadoEnSuSubcuenta('expenses', 'concept', `Ads - ${campana}`)
    })

    test('C-09 · si el gasto se rechaza, se avisa', async ({ page }) => {
      const campana = nombre('campaña sin gasto')
      await page.route('**/evergreen/campanas/gasto', (ruta) => ruta.fulfill(RECHAZO))
      await crear(page, campana)
      await expect(page.getByText('Campaña creada, pero su gasto no está en Finanzas')).toBeVisible()
      await expect(page.getByText('Pide a dirección que pulse «Contabilizar en gastos».')).toBeVisible()
      await guardadoEnSuSubcuenta('campaigns', 'name', campana)
    })

    test('C-15 · al editar el gasto, Finanzas se actualiza sola; si falla, se avisa', async ({ page }) => {
      const campana = nombre('campaña editada')
      await crear(page, campana)
      await expect(page.getByText('Campaña creada', { exact: true })).toBeVisible()
      const editar = async (importe) => {
        await page.getByRole('button', { name: `Acciones de ${campana}`, exact: true }).click()
        await page.getByRole('button', { name: 'Editar gasto y leads', exact: true }).click()
        const modal = page.getByRole('dialog')
        await modal
          .locator('label', { hasText: /^Gasto real acumulado \(€\)$/ })
          .locator('xpath=following-sibling::input')
          .fill(importe)
        await modal.getByRole('button', { name: 'Guardar' }).click()
      }
      await editar('150')
      await expect(page.getByText('Datos actualizados', { exact: true })).toBeVisible()
      const { data, error } = await db().from('expenses').select('amount').eq('concept', `Ads - ${campana}`)
      expect(error).toBeNull()
      expect(data.map((g) => Number(g.amount))).toEqual([150])

      await page.route('**/evergreen/campanas/gasto', (ruta) => ruta.fulfill(RECHAZO))
      await editar('200')
      await expect(page.getByText('Datos actualizados, pero su gasto no está al día en Finanzas')).toBeVisible()
    })
  })
})
