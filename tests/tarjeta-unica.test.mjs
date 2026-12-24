import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'

// M-06: una sola tarjeta de cifra. Una copia local vuelve a pintar la misma métrica de otra manera.
test('ninguna pantalla define su propia tarjeta de cifra', () => {
  const copias = globSync('{app,components}/**/*.tsx').filter((f) =>
    /(function|const) (Kpi|KPICard\w*|MetricCard|CompactMetric)\b/.test(readFileSync(f, 'utf8'))
  )
  assert.deepEqual(copias, ['components/os/DashboardKPICard.tsx'])
})

test('ningún botón de color sólido lleva el texto del tema: en claro saldría negro sobre verde o rojo', () => {
  const malos = execFileSync('git', ['ls-files', 'app', 'components'], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => f.endsWith('.tsx'))
    .filter((f) =>
      /(?<![:\w-])bg-(emerald|red|green|amber)-600(?![\w/])[^"'`]*(?<![:\w-])text-foreground\b/.test(
        readFileSync(f, 'utf8')
      )
    )
  assert.deepEqual(malos, [])
})
