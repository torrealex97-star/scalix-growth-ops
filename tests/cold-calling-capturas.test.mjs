import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  BUCKET_EVIDENCIAS,
  MAX_BYTES_EVIDENCIA,
  extensionDeMime,
  nombreArchivoLimpio,
  normalizarMime,
  rutaEvidencia,
  validarEvidenciaEntrada,
} from '../lib/cold-calling/evidencia-reglas.ts'
import {
  confirmarEvidencia,
  descartarEvidencia,
  leerEvidencias,
  prepararEvidencia,
  revisarEvidencia,
  urlEvidencia,
} from '../lib/cold-calling/evidencias.ts'
import { actualizarLead, reasignarLead } from '../lib/cold-calling/operaciones.ts'
import { sbMemoria } from './fixtures/sb-memoria.mjs'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const leer = (p) => readFileSync(join(raiz, p), 'utf8')

const T = 'tenant-a'
const OTRO_T = 'tenant-b'
const A1 = '11111111-1111-4111-8111-111111111111'
const A2 = '22222222-2222-4222-8222-222222222222'
const A3 = '33333333-3333-4333-8333-333333333333'
const ANA = 'ana'
const LUIS = 'luis'
const AHORA = '2026-12-01T10:00:00.000Z'

const asignacion = (id, o = {}) => ({
  id,
  tenant_id: T,
  launch_id: 'L1',
  contact_id: `contacto-${id}`,
  caller_id: ANA,
  status: 'pendiente',
  quality: null,
  notes: null,
  recordatorio_at: null,
  intentos: 0,
  assigned_at: AHORA,
  first_called_at: null,
  confirmed_at: null,
  updated_at: AHORA,
  ...o,
})

const evidenciaFila = (o = {}) => ({
  id: 'ev-1',
  tenant_id: T,
  launch_id: 'L1',
  assignment_id: A1,
  caller_id: ANA,
  storage_path: `${T}/${A1}/ev-1.png`,
  file_name: 'captura.png',
  mime_type: 'image/png',
  size_bytes: 1000,
  status: 'subida',
  uploaded_by: ANA,
  reviewed_by: null,
  reviewed_at: null,
  created_at: AHORA,
  updated_at: AHORA,
  ...o,
})

function storageFalsa(objetos = []) {
  const set = new Set(objetos)
  const llamadas = { subidas: 0, firmadas: 0, listas: 0, removes: [], ttl: null }
  const storage = {
    from: (bucket) => ({
      createSignedUploadUrl: async (path) => {
        llamadas.subidas += 1
        return { data: { signedUrl: `https://subida.test/${bucket}/${path}`, token: 'token-1', path }, error: null }
      },
      list: async (folder, o) => {
        llamadas.listas += 1
        const data = [...set]
          .filter((p) => p.startsWith(`${folder}/`))
          .filter((p) => !o?.search || p.split('/').pop().startsWith(o.search))
          .map((p) => ({ name: p.split('/').pop() }))
        return { data, error: null }
      },
      remove: async (paths) => {
        llamadas.removes.push(...paths)
        for (const p of paths) set.delete(p)
        return { data: [], error: null }
      },
      createSignedUrl: async (path, ttl) => {
        llamadas.firmadas += 1
        llamadas.ttl = ttl
        return set.has(path)
          ? { data: { signedUrl: `https://firmada.test/${path}?ttl=${ttl}` }, error: null }
          : { data: null, error: { message: 'not found' } }
      },
    }),
    createBucket: async () => ({ error: null }),
  }
  return { storage, objetos: set, llamadas }
}

function montar({ evidencias = [], objetos = [] } = {}) {
  const st = storageFalsa(objetos)
  const m = sbMemoria(
    {
      cold_calling_assignments: [
        asignacion(A1),
        asignacion(A2, { launch_id: 'L2' }),
        asignacion(A3, { caller_id: LUIS }),
      ],
      cold_calling_events: [],
      cold_calling_evidences: evidencias,
      sales: [],
    },
    { unicos: { cold_calling_evidences: [['tenant_id', 'storage_path']] } }
  )
  m.sb.storage = st.storage
  return { ...m, st }
}

const captura = (assignmentId = A1, actorId = ANA, o = {}) => ({
  assignmentId,
  actorId,
  fileName: 'llamada.png',
  mimeType: 'image/png',
  sizeBytes: 1200,
  ...o,
})

// ── Reglas puras ────────────────────────────────────────────────────────────

test('reglas: MIME permitido, extensión por MIME, nombre limpio y ruta idempotente bajo la subcuenta', () => {
  assert.equal(normalizarMime('IMAGE/PNG'), 'image/png')
  assert.equal(normalizarMime('image/svg+xml'), null)
  assert.equal(extensionDeMime('image/jpeg'), 'jpg')
  assert.equal(extensionDeMime('image/heic'), 'heic')
  assert.equal(rutaEvidencia(T, A1, 'abc', 'image/png'), `${T}/${A1}/abc.png`)
  assert.equal(rutaEvidencia(T, A1, 'abc', 'image/png'), rutaEvidencia(T, A1, 'abc', 'image/png'))
  assert.equal(nombreArchivoLimpio('C:\\fotos\\captura movil.PNG'), 'captura movil.PNG')
  assert.equal(nombreArchivoLimpio('   '), 'captura')
  assert.equal(nombreArchivoLimpio(null), 'captura')
  assert.doesNotThrow(() => validarEvidenciaEntrada({ mimeType: 'image/png', sizeBytes: 1000 }))
  assert.throws(() => validarEvidenciaEntrada({ mimeType: 'image/gif', sizeBytes: 1000 }), /Formato de captura/)
  assert.throws(() => validarEvidenciaEntrada({ mimeType: 'image/png', sizeBytes: 0 }), /vacía/)
  assert.throws(() => validarEvidenciaEntrada({ mimeType: 'image/png', sizeBytes: MAX_BYTES_EVIDENCIA + 1 }), /8 MB/)
})

// ── Preparar y subir ────────────────────────────────────────────────────────

test('preparar: crea la fila pendiente con ruta idempotente; solo la cold caller dueña del lead', async () => {
  const { sb, datos, st, registro } = montar()
  await assert.rejects(
    () => prepararEvidencia(sb, T, captura(A3, ANA)),
    (e) => e.status === 403
  )
  assert.equal(datos.cold_calling_evidences.length, 0)

  const r1 = await prepararEvidencia(sb, T, captura(A1, ANA, { fileName: 'C:\\cap\\llamada.png' }))
  assert.equal(r1.evidencia.status, 'pendiente')
  assert.equal(r1.evidencia.fileName, 'llamada.png')
  assert.equal(r1.evidencia.assignmentId, A1)
  assert.equal(r1.subida.path, `${T}/${A1}/${r1.evidencia.id}.png`)
  assert.equal(r1.subida.token, 'token-1')
  assert.equal(st.llamadas.subidas, 1)
  assert.equal(datos.cold_calling_evidences.length, 1)
  const fila = datos.cold_calling_evidences[0]
  assert.equal(fila.tenant_id, T)
  assert.equal(fila.launch_id, 'L1')
  assert.equal(fila.caller_id, ANA)
  assert.equal(fila.uploaded_by, ANA)
  assert.ok(registro.some((x) => x.tabla === 'cold_calling_evidences' && x.modo === 'insert'))

  // Reintento: misma fila y misma ruta; no se duplica la captura ni la fila.
  const r2 = await prepararEvidencia(sb, T, captura(A1, ANA))
  assert.equal(r2.evidencia.id, r1.evidencia.id)
  assert.equal(r2.subida.path, r1.subida.path)
  assert.equal(datos.cold_calling_evidences.length, 1)
  assert.equal(st.llamadas.subidas, 2)

  // La ruta siempre cuelga de la subcuenta y del lead.
  assert.ok(r1.subida.path.startsWith(`${T}/${A1}/`))
})

test('confirmar: exige el objeto en Storage, pasa a subida y repetir es idempotente', async () => {
  const { sb, datos, st } = montar()
  const r = await prepararEvidencia(sb, T, captura())
  await assert.rejects(
    () => confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: LUIS }),
    (e) => e.status === 403
  )
  await assert.rejects(() => confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA }), /no ha llegado completa/)
  assert.equal(datos.cold_calling_evidences[0].status, 'pendiente')

  st.objetos.add(r.subida.path)
  const c = await confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA })
  assert.equal(c.status, 'subida')
  assert.equal(c.reviewedAt, null)
  assert.equal(datos.cold_calling_evidences[0].status, 'subida')

  const again = await confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA })
  assert.equal(again.status, 'subida')

  // Una captura ya subida no se puede quitar como si fuera un intento fallido.
  await assert.rejects(
    () => descartarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA, esGestor: false }),
    /no ha terminado de subirse/
  )
})

// ── Bloqueo del cambio de estado ────────────────────────────────────────────

test('estado pendiente bloquea el cambio de estado; confirmar la captura lo desbloquea', async () => {
  const { sb, datos, st } = montar()
  const r = await prepararEvidencia(sb, T, captura(A1))

  await assert.rejects(
    () =>
      actualizarLead(sb, T, {
        assignmentId: A1,
        actorId: ANA,
        esGestor: false,
        status: 'llamado',
        esperado: AHORA,
      }),
    (e) => e.status === 409 && /captura de llamada pendiente/.test(e.message)
  )
  const lead = datos.cold_calling_assignments.find((a) => a.id === A1)
  assert.equal(lead.status, 'pendiente')
  assert.equal(lead.intentos, 0)
  assert.equal(datos.cold_calling_events.length, 0)

  // Una nota sin cambio de estado no se bloquea.
  const conNota = await actualizarLead(sb, T, {
    assignmentId: A1,
    actorId: ANA,
    esGestor: false,
    notes: 'pidió que la llame el jueves',
  })
  assert.equal(conNota.notes, 'pidió que la llame el jueves')

  // Repetir el estado actual es idempotente y no se bloquea.
  const mismo = await actualizarLead(sb, T, {
    assignmentId: A1,
    actorId: ANA,
    esGestor: false,
    status: 'pendiente',
  })
  assert.equal(mismo.status, 'pendiente')

  st.objetos.add(r.subida.path)
  await confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA })
  const cambio = await actualizarLead(sb, T, {
    assignmentId: A1,
    actorId: ANA,
    esGestor: false,
    status: 'llamado',
  })
  assert.equal(cambio.status, 'llamado')
  assert.equal(cambio.intentos, 1)
  assert.equal(datos.cold_calling_events.filter((e) => e.tipo === 'estado').length, 1)
})

test('descartar una captura pendiente la borra (fila y objeto) y desbloquea el estado', async () => {
  const { sb, datos, st } = montar()
  const r = await prepararEvidencia(sb, T, captura(A1))
  st.objetos.add(r.subida.path)

  await assert.rejects(
    () => descartarEvidencia(sb, T, { id: r.evidencia.id, actorId: LUIS, esGestor: false }),
    (e) => e.status === 403
  )
  const d = await descartarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA, esGestor: false })
  assert.equal(d.id, r.evidencia.id)
  assert.equal(datos.cold_calling_evidences.length, 0)
  assert.equal(st.objetos.has(r.subida.path), false)
  assert.ok(st.llamadas.removes.includes(r.subida.path))

  const cambio = await actualizarLead(sb, T, {
    assignmentId: A1,
    actorId: ANA,
    esGestor: false,
    status: 'whatsapp',
  })
  assert.equal(cambio.status, 'whatsapp')
})

test('reasignar un lead descarta su captura pendiente y el objeto a medias', async () => {
  const { sb, datos, st } = montar()
  const r = await prepararEvidencia(sb, T, captura(A1))
  st.objetos.add(r.subida.path)
  await reasignarLead(sb, T, {
    assignmentId: A1,
    nuevoCallerId: LUIS,
    actorId: 'manager-1',
    motivo: 'la anterior está de baja',
    callersValidos: new Set([LUIS]),
  })
  assert.equal(datos.cold_calling_evidences.length, 0)
  assert.equal(datos.cold_calling_assignments.find((a) => a.id === A1).caller_id, LUIS)
  assert.equal(st.objetos.has(r.subida.path), false)
  assert.ok(st.llamadas.removes.includes(r.subida.path))
})

test('un gestor puede quitar una captura pendiente atascada de otra cold caller', async () => {
  const { sb, datos } = montar()
  const r = await prepararEvidencia(sb, T, captura(A3, LUIS))
  await descartarEvidencia(sb, T, { id: r.evidencia.id, actorId: 'gestor-1', esGestor: true })
  assert.equal(datos.cold_calling_evidences.length, 0)
})

test('actualizarLead: si la BD bloquea por captura pendiente (carrera), responde 409 legible', async () => {
  const m = sbMemoria(
    {
      cold_calling_assignments: [asignacion(A1)],
      cold_calling_evidences: [],
      cold_calling_events: [],
    },
    {
      errores: {
        cold_calling_assignments: {
          update: {
            message: 'Hay una captura de llamada pendiente de subir. Complétala o quítala antes de cambiar el estado.',
          },
        },
      },
    }
  )
  await assert.rejects(
    () => actualizarLead(m.sb, T, { assignmentId: A1, actorId: ANA, esGestor: false, status: 'llamado' }),
    (e) => e.status === 409 && /captura de llamada pendiente/.test(e.message)
  )
})

// ── Revisión manual ─────────────────────────────────────────────────────────

test('revisión manual: solo desde subida, guarda quién y cuándo, y no hay IA en el flujo', async () => {
  const { sb, datos, st } = montar()
  const r = await prepararEvidencia(sb, T, captura())

  await assert.rejects(
    () => revisarEvidencia(sb, T, { id: r.evidencia.id, actorId: 'gestor-1', decision: 'aprobada' }),
    (e) => e.status === 409
  )
  await assert.rejects(
    () => revisarEvidencia(sb, T, { id: r.evidencia.id, actorId: 'gestor-1', decision: 'otra' }),
    /Decisión no válida/
  )
  st.objetos.add(r.subida.path)
  await confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA })

  const ap = await revisarEvidencia(sb, T, {
    id: r.evidencia.id,
    actorId: 'gestor-1',
    decision: 'aprobada',
  })
  assert.equal(ap.status, 'aprobada')
  assert.ok(ap.reviewedAt)
  const fila = datos.cold_calling_evidences.find((e) => e.id === r.evidencia.id)
  assert.equal(fila.reviewed_by, 'gestor-1')

  // Repetir la misma decisión es idempotente; cambiarla ya revisada es un 409.
  const rep = await revisarEvidencia(sb, T, {
    id: r.evidencia.id,
    actorId: 'gestor-1',
    decision: 'aprobada',
  })
  assert.equal(rep.status, 'aprobada')
  await assert.rejects(
    () => revisarEvidencia(sb, T, { id: r.evidencia.id, actorId: 'gestor-2', decision: 'rechazada' }),
    (e) => e.status === 409
  )

  const fuentes = [
    'lib/cold-calling/evidencias.ts',
    'lib/cold-calling/evidencia-reglas.ts',
    'app/api/[tenant]/evergreen/cold-calling/route.ts',
    'app/api/[tenant]/evergreen/cold-calling/manager/route.ts',
  ]
    .map(leer)
    .join('\n')
  assert.doesNotMatch(fuentes, /from\s+['"](openai|@ai-sdk|ai)['"]/)
})

test('rechazar una captura subida no bloquea el estado y queda registrado a mano', async () => {
  const { sb, datos, st } = montar()
  const r = await prepararEvidencia(sb, T, captura())
  st.objetos.add(r.subida.path)
  await confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA })
  const rec = await revisarEvidencia(sb, T, {
    id: r.evidencia.id,
    actorId: 'gestor-1',
    decision: 'rechazada',
  })
  assert.equal(rec.status, 'rechazada')
  assert.equal(datos.cold_calling_evidences[0].reviewed_by, 'gestor-1')
  const cambio = await actualizarLead(sb, T, {
    assignmentId: A1,
    actorId: ANA,
    esGestor: false,
    status: 'llamado',
  })
  assert.equal(cambio.status, 'llamado')
})

// ── Enlace firmado y lectura ────────────────────────────────────────────────

test('ver captura: enlace firmado de 60 s solo para la dueña o un gestor, nunca de una pendiente', async () => {
  const { sb, st } = montar()
  const r = await prepararEvidencia(sb, T, captura())
  await assert.rejects(
    () => urlEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA, esGestor: false }),
    /aún no ha terminado de subirse/
  )
  st.objetos.add(r.subida.path)
  await confirmarEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA })

  await assert.rejects(
    () => urlEvidencia(sb, T, { id: r.evidencia.id, actorId: LUIS, esGestor: false }),
    (e) => e.status === 403
  )
  const u = await urlEvidencia(sb, T, { id: r.evidencia.id, actorId: ANA, esGestor: false })
  assert.match(u.url, /firmada\.test/)
  assert.equal(st.llamadas.ttl, 60)

  const g = await urlEvidencia(sb, T, { id: r.evidencia.id, actorId: 'gestor-1', esGestor: true })
  assert.match(g.url, /firmada\.test/)
})

test('leerEvidencias: filtra por subcuenta y lanzamiento, por caller, y ordena de más nueva a más vieja', async () => {
  const { sb } = montar({
    evidencias: [
      evidenciaFila({ id: 'e1', created_at: '2026-12-20T10:00:00Z' }),
      evidenciaFila({
        id: 'e2',
        launch_id: 'L1',
        caller_id: LUIS,
        assignment_id: A3,
        created_at: '2026-12-21T10:00:00Z',
      }),
      evidenciaFila({ id: 'e3', tenant_id: OTRO_T, created_at: '2026-12-22T10:00:00Z' }),
      evidenciaFila({ id: 'e4', launch_id: 'L2', assignment_id: A2, created_at: '2026-12-22T11:00:00Z' }),
    ],
  })
  const todas = await leerEvidencias(sb, T, 'L1', null)
  assert.deepEqual(
    todas.map((x) => x.id),
    ['e2', 'e1']
  )
  const deAna = await leerEvidencias(sb, T, 'L1', ANA)
  assert.deepEqual(
    deAna.map((x) => x.id),
    ['e1']
  )
  assert.equal(deAna[0].assignmentId, A1)
  assert.equal(deAna[0].fileName, 'captura.png')
  assert.equal(deAna[0].sizeBytes, 1000)
})

test('leerEvidencias: las pendientes salen siempre, aunque haya más de 200 capturas recientes', async () => {
  const filas = []
  for (let i = 0; i < 205; i++) {
    filas.push(
      evidenciaFila({
        id: `reciente-${String(i).padStart(3, '0')}`,
        assignment_id: A1,
        storage_path: `${T}/${A1}/reciente-${i}.png`,
        created_at: `2026-12-21T10:${String(i % 60).padStart(2, '0')}:00.${String(i).padStart(3, '0')}Z`,
      })
    )
  }
  filas.push(
    evidenciaFila({
      id: 'pendiente-vieja',
      assignment_id: A2,
      status: 'pendiente',
      storage_path: `${T}/${A2}/pendiente-vieja.png`,
      created_at: '2026-12-01T10:00:00Z',
    })
  )
  const { sb } = montar({ evidencias: filas })
  const todas = await leerEvidencias(sb, T, 'L1', null)
  assert.equal(todas.length, 201)
  assert.ok(todas.some((x) => x.id === 'pendiente-vieja'))
})

// ── Migración y pantallas ───────────────────────────────────────────────────

test('migración: tabla con tenant_id, ruta idempotente, bucket privado, RLS restrictiva y sin grants', () => {
  const sql = leer('supabase/migrations/20261222120000_cold_calling_evidencias.sql')
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.cold_calling_evidences/)
  for (const col of [
    'tenant_id',
    'launch_id',
    'assignment_id',
    'caller_id',
    'storage_path',
    'file_name',
    'mime_type',
    'size_bytes',
    'status',
    'uploaded_by',
    'reviewed_by',
    'reviewed_at',
  ]) {
    assert.ok(new RegExp(`^\\s+${col}\\s`, 'm').test(sql), `falta la columna ${col}`)
  }
  assert.match(sql, /status IN \('pendiente', 'subida', 'aprobada', 'rechazada'\)/)
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS cold_calling_evidences_pendiente_por_lead/)
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS cold_calling_evidences_ruta_key/)
  assert.match(sql, /VALUES \('capturas-llamadas', 'capturas-llamadas', false\)/)
  assert.match(
    sql,
    /CREATE POLICY cold_calling_evidences_tenant_isolation ON public\.cold_calling_evidences\s+AS RESTRICTIVE FOR ALL/
  )
  assert.match(sql, /REVOKE ALL ON public\.cold_calling_evidences FROM anon, authenticated/)
  assert.match(sql, /storage_path LIKE tenant_id::text \|\| '\/%'/)
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM/i)

  const registro = JSON.parse(leer('tests/fixtures/tablas-con-subcuenta.json')).tablas
  assert.ok(registro.includes('cold_calling_evidences'))
  assert.equal(BUCKET_EVIDENCIAS, 'capturas-llamadas')
})

test('endurecimiento: bucket con límites, sin políticas de authenticated y trigger de bloqueo en BD', () => {
  const sql = leer('supabase/migrations/20261222130000_cold_calling_evidencias_endurecimiento.sql')
  assert.match(sql, /file_size_limit = 8388608/)
  assert.match(sql, /allowed_mime_types = ARRAY\['image\/png', 'image\/jpeg', 'image\/webp', 'image\/heic'\]/)
  assert.match(sql, /DROP POLICY IF EXISTS "capturas-llamadas_tenant_select" ON storage\.objects/)
  assert.match(sql, /DROP POLICY IF EXISTS "capturas-llamadas_tenant_insert" ON storage\.objects/)
  assert.match(sql, /DROP POLICY IF EXISTS "capturas-llamadas_tenant_delete" ON storage\.objects/)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.cold_calling_evidencia_pendiente_bloquea\(\)/)
  assert.match(sql, /CREATE TRIGGER cold_calling_assignments_evidencia_pendiente/)
  assert.match(sql, /WHEN \(NEW\.status IS DISTINCT FROM OLD\.status AND NEW\.caller_id = OLD\.caller_id\)/)
  assert.doesNotMatch(sql, /CREATE POLICY|DROP TABLE|TRUNCATE|DELETE FROM/i)
})

test('pantallas: subida con enlace firmado, reintento, bloqueo de estado y revisión manual visibles', () => {
  const llamadas = leer('app/[tenant]/llamadas/page.tsx')
  assert.match(llamadas, /uploadToSignedUrl/)
  assert.match(llamadas, /captura_preparar/)
  assert.match(llamadas, /captura_confirmar/)
  assert.match(llamadas, /captura_descartar/)
  assert.match(llamadas, /captura_url/)
  assert.match(llamadas, /Reintentar/)
  assert.match(llamadas, /bloqueaEstado/)
  assert.match(llamadas, /validarEvidenciaEntrada/)
  assert.match(llamadas, /MAX_BYTES_EVIDENCIA/)

  const panel = leer('app/[tenant]/cold-calling/page.tsx')
  assert.match(panel, /Capturas de llamada/)
  assert.match(panel, /captura_revisar/)
  assert.match(panel, /captura_descartar/)
  assert.match(panel, /captura_url/)
  assert.match(panel, /Aprobar/)
  assert.match(panel, /Rechazar/)
  assert.match(panel, /Quitar/)
  assert.match(panel, /Se revisan a mano/)
})
