import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const { slug } = JSON.parse(readFileSync(join(root, 'test-results', 'e2e-fixtures.json'), 'utf8'))

// El 26-dic-2026 estas dos pantallas se caían al pasar el ratón por la gráfica: solo falla al dibujar el globo.
for (const ruta of ['finanzas/analitica/resumen', 'unit-economics']) {
  test(`${ruta}: pasar el ratón por las gráficas no rompe la pantalla`, async ({ page }) => {
    await page.goto(`/${slug}/${ruta}`)
    const graficas = page.locator('.recharts-wrapper')
    await expect(graficas.first()).toBeVisible()
    for (const grafica of await graficas.all()) {
      await grafica.hover()
      await expect(page.getByText('Algo ha fallado en esta pantalla')).toHaveCount(0)
    }
  })
}
