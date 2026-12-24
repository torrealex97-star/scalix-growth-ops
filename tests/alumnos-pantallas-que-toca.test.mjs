import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { enTuPagina, queTocaResena } from '../lib/students/resenas.ts'
import { rachaCortada } from '../lib/students/gamificacion.ts'
import { haceDias } from '../lib/utils.ts'

const resena = (extra) => ({ status: 'aprobada', rating: 5, use_permission: true, publish_landing: false, ...extra })
const clave = (r, video) => queTocaResena('Nora Campos', r, video).clave

test('qué toca con cada alumno: una nota baja pide hablar antes que aprobar', () => {
  assert.equal(clave(null), 'pedir')
  assert.equal(clave(resena({ status: 'solicitada', rating: null })), 'esperando')
  assert.equal(clave(resena({ status: 'recibida', rating: 4 })), 'revisar')
  assert.equal(clave(resena({ status: 'recibida', rating: null })), 'revisar')
  assert.deepEqual(queTocaResena('Nora Campos', resena({ status: 'recibida', rating: 3 })), {
    clave: 'hablar',
    texto: 'Hablar con Nora',
  })
  assert.equal(clave(resena({})), 'publicar')
  assert.equal(clave(resena({ publish_landing: true })), 'publicada')
  assert.equal(clave(resena({ use_permission: false })), 'sin_permiso')
  assert.equal(clave(resena({ status: 'rechazada' })), 'rechazada')
})

test('un vídeo sin revisar no se esconde detrás de una reseña ya resuelta', () => {
  assert.equal(clave(null, true), 'revisar_video')
  assert.equal(clave(resena({ publish_landing: true }), true), 'revisar_video')
  assert.equal(clave(resena({ status: 'recibida' }), true), 'revisar')
})

test('sin permiso del alumno nunca cuenta como publicada', () => {
  assert.equal(enTuPagina(resena({ publish_landing: true, use_permission: false })), false)
  assert.equal(enTuPagina(resena({ publish_landing: true, status: 'rechazada' })), false)
  assert.equal(enTuPagina(resena({ publish_landing: true })), true)
})

test('racha cortada: hubo varios días seguidos y ya no; un día suelto no era racha', () => {
  assert.equal(rachaCortada({ racha_actual: 0, racha_maxima: 4 }), true)
  assert.equal(rachaCortada({ racha_actual: 0, racha_maxima: 1 }), false)
  assert.equal(rachaCortada({ racha_actual: 0, racha_maxima: 0 }), false)
  assert.equal(rachaCortada({ racha_actual: 2, racha_maxima: 4 }), false)
})

test('haceDias cuenta días de calendario, no bloques de 24 horas', () => {
  const ahora = new Date(2026, 11, 24, 9, 0)
  assert.equal(haceDias(new Date(2026, 11, 24, 0, 5).toISOString(), ahora), 'hoy')
  assert.equal(haceDias(new Date(2026, 11, 23, 23, 0).toISOString(), ahora), 'ayer')
  assert.equal(haceDias(new Date(2026, 11, 20, 23, 0).toISOString(), ahora), 'hace 4 días')
  assert.equal(haceDias(new Date(2026, 11, 25).toISOString(), ahora), 'hoy')
})

test('buscar colaboraciones: «por escribir» junta dos estados y el servidor solo admite los conocidos', async () => {
  const ruta = await readFile(
    new URL('../app/api/[tenant]/evergreen/colaboraciones/buscar/route.ts', import.meta.url),
    'utf8'
  )
  assert.match(ruta, /split\(','\)\.filter\(\(estado\) => esEstadoProspecto\(estado\)\)/)
  assert.match(ruta, /query\.in\('estado', estados\)/)
})
