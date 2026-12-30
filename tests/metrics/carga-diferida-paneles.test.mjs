// FASE 9 (CB-8): Campañas y Embudo cargan al abrirse sus gráficas y paneles pesados en vez de
// meterlos en el JavaScript inicial. Cada carga diferida reserva alto con un esqueleto para que
// no haya salto de diseño.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const leer = (ruta) => readFileSync(ruta, 'utf8')

test('Campañas carga sus paneles y gráficas con next/dynamic y esqueleto de alto reservado', () => {
  const page = leer('app/[tenant]/marketing/adquisicion/campanas/page.tsx')
  assert.match(page, /import dynamic from 'next\/dynamic'/)
  for (const nombre of ['AdsFunnelPanel', 'DailyMetricsPanel', 'AdsTable', 'MetaAdsView', 'RevenueAttributionView']) {
    assert.match(page, new RegExp(`const ${nombre} = dynamic\\(`), `${nombre} debe cargarse con dynamic en Campañas`)
    // El panel no se importa de forma estática (si no, entraría en el JS inicial).
    assert.ok(
      !new RegExp(`import \\{[^}]*\\b${nombre}\\b[^}]*\\} from`).test(page),
      `${nombre} no debe importarse estáticamente`
    )
  }
  assert.ok(!/import \{[^}]*\bAdsFunnelPanel\b[^}]*\} from/.test(page))
  assert.match(page, /loading: \(\) => <Skeleton className="h-\[\d+px\] w-full" \/>/)
  assert.match(page, /ssr: false/)
})

test('Embudo carga la gráfica de evolución y el panel de cualificación al abrirse', () => {
  const page = leer('app/[tenant]/analitica/embudo/page.tsx')
  assert.match(page, /import dynamic from 'next\/dynamic'/)
  for (const nombre of ['TrendChart', 'QualificationInsights']) {
    assert.match(page, new RegExp(`const ${nombre} = dynamic\\(`))
    assert.ok(
      !new RegExp(`import \\{[^}]*\\b${nombre}\\b[^}]*\\} from`).test(page),
      `${nombre} no debe importarse estáticamente`
    )
  }
  assert.match(page, /loading: \(\) => <Skeleton className="h-\d+ w-full" \/>/)
})
