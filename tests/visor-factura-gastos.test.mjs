import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Regresión del visor de facturas de Gastos: `invoice_url` guarda la RUTA del objeto en el bucket
// privado `facturas`, no una URL. Usarla como `src` la resolvía contra la app y el hueco de la
// factura acababa pintando el login de subcuentas en vez del PDF.
const leer = (p) => readFileSync(p, 'utf8')
const pantalla = 'app/[tenant]/finanzas/gastos-facturas/gastos/page.tsx'

test('gastos: la fila pinta el visor con la ruta del bucket, nunca invoice_url como src', () => {
  const s = leer(pantalla)
  assert.match(s, /import \{ InvoicePreview \} from '@\/components\/finance\/InvoicePreview'/)
  assert.match(s, /<InvoicePreview\s+path=\{extractStoragePath\(e\.invoice_url\) \?\? e\.invoice_url\}/)
  assert.doesNotMatch(s, /(?:src|href)=\{[^}]*\binvoice_url\b/)
})

test('el visor firma la ruta con vida corta y pinta la URL firmada', () => {
  const visor = leer('components/finance/InvoicePreview.tsx')
  assert.match(visor, /getSignedStorageUrl\('facturas', path, TTL_VISOR_SEGUNDOS\)/)
  assert.match(visor, /const TTL_VISOR_SEGUNDOS = 300/)
  assert.match(visor, /<iframe src=\{state\.url\}/)
  assert.doesNotMatch(visor, /src=\{path\}/)
})

test('si la firma falla, el visor avisa en vez de dejar el hueco vacío', () => {
  const visor = leer('components/finance/InvoicePreview.tsx')
  assert.match(visor, /No se pudo abrir la factura/)
  assert.match(visor, /Abrir en pestaña nueva/)
})
