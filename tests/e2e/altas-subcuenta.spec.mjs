import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { expect, test } from '@playwright/test'

// SMOKE E2E — LO QUE SE GUARDA, SE QUEDA (fichas C-01, C-02, C-03, C-05, C-06 y C-07)
//
// Estas seis altas no decían a qué subcuenta pertenecían y la base de datos las rechazaba. Cada test
// guarda por la pantalla, RECARGA y comprueba que el dato sigue ahí, y que está en la subcuenta abierta.
// Campañas (C-04) espera a su aviso (C-09): ver docs/superpowers/cambios/bloque-0.md.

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
})
