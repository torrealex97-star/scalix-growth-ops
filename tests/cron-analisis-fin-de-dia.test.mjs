import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const crons = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).crons
const horas = (ruta) =>
  crons
    .filter((c) => c.path.endsWith(`/cron/${ruta}`))
    .map((c) => {
      const [min, hora] = c.schedule.split(' ')
      return { min: Number(min), hora: Number(hora), schedule: c.schedule }
    })

test('el análisis de llamadas corre una vez al día, a última hora', () => {
  const a = horas('analyze-calls')
  assert.equal(a.length, 1, 'una sola entrada: Hobby solo admite una ejecución diaria por expresión')
  assert.ok(a[0].hora >= 20, `debe correr al final del día (UTC ≥ 20:00), tiene ${a[0].schedule}`)
})

test('el análisis corre DESPUÉS de la última ingesta de Fathom del día, con margen para el desfase de Hobby', () => {
  const ingesta = Math.max(...horas('fathom-closers').map((h) => h.hora))
  const analisis = horas('analyze-calls')[0].hora
  // Hobby ejecuta cada cron dentro de una ventana de ±59 min: con al menos una hora entera de diferencia
  // la ingesta ya terminó cuando empieza el análisis.
  assert.ok(analisis >= ingesta + 1, `analyze-calls (${analisis}h) debe ir después de fathom-closers (${ingesta}h)`)
})
