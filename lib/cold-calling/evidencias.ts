import type { SupabaseClient } from '@supabase/supabase-js'
import {
  BUCKET_EVIDENCIAS,
  nombreArchivoLimpio,
  rutaEvidencia,
  validarEvidenciaEntrada,
  type EstadoEvidencia,
  type EvidenciaLead,
} from './evidencia-reglas'
import { leerAsignacion } from './operaciones'
import { ErrorColdCalling, esUuid } from './policy'

// Capturas de llamada de cold calling (CC-2).
//
// La subida va directa al bucket privado con un enlace firmado que emite el servidor (evita el
// límite de cuerpo de las funciones serverless). La fila nace en `pendiente`; mientras exista una
// pendiente para el lead, `actualizarLead` bloquea el cambio de estado. Al confirmar se comprueba
// que el objeto está en Storage y la fila pasa a `subida`, esperando revisión MANUAL (sin IA).

const COLUMNAS =
  'id, tenant_id, launch_id, assignment_id, caller_id, storage_path, file_name, mime_type, size_bytes, status, uploaded_by, reviewed_by, reviewed_at, created_at, updated_at'

type FilaEvidencia = {
  id: string
  tenant_id: string
  launch_id: string
  assignment_id: string
  caller_id: string
  storage_path: string
  file_name: string
  mime_type: string
  size_bytes: number
  status: EstadoEvidencia
  uploaded_by: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

function aPublica(f: FilaEvidencia): EvidenciaLead {
  return {
    id: f.id,
    assignmentId: f.assignment_id,
    callerId: f.caller_id,
    fileName: f.file_name,
    mimeType: f.mime_type,
    sizeBytes: Number(f.size_bytes),
    status: f.status,
    createdAt: f.created_at,
    reviewedAt: f.reviewed_at ?? null,
  }
}

async function leerEvidencia(sb: SupabaseClient, tenantId: string, id: string): Promise<FilaEvidencia> {
  const { data, error } = await sb
    .from('cold_calling_evidences')
    .select(COLUMNAS)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer la captura: ${error.message}`)
  if (!data) throw new ErrorColdCalling('Captura no encontrada', 404)
  return data as FilaEvidencia
}

/** Capturas de un lanzamiento, opcionalmente las de una sola cold caller. */
export async function leerEvidencias(
  sb: SupabaseClient,
  tenantId: string,
  launchId: string,
  callerId: string | null
): Promise<EvidenciaLead[]> {
  const seleccion = 'id, assignment_id, caller_id, file_name, mime_type, size_bytes, status, created_at, reviewed_at'
  const consulta = () => {
    let q = sb.from('cold_calling_evidences').select(seleccion).eq('tenant_id', tenantId).eq('launch_id', launchId)
    if (callerId) q = q.eq('caller_id', callerId)
    return q
  }
  // Las pendientes se leen SIEMPRE aparte del límite: si hubiera más de 200 capturas y una
  // pendiente antigua quedara fuera, la interfaz no dejaría verla ni quitarla aunque el servidor
  // sí bloquea el cambio de estado.
  const [recientes, pendientes] = await Promise.all([
    consulta().order('created_at', { ascending: false }).order('id', { ascending: false }).limit(200),
    consulta().eq('status', 'pendiente'),
  ])
  if (recientes.error) throw new Error(`No se pudieron leer las capturas de llamada: ${recientes.error.message}`)
  if (pendientes.error) throw new Error(`No se pudieron leer las capturas de llamada: ${pendientes.error.message}`)
  const porId = new Map<string, FilaEvidencia>()
  for (const f of [...((recientes.data ?? []) as FilaEvidencia[]), ...((pendientes.data ?? []) as FilaEvidencia[])]) {
    porId.set(f.id, f)
  }
  return [...porId.values()]
    .sort((a, b) =>
      a.created_at === b.created_at ? b.id.localeCompare(a.id) : b.created_at.localeCompare(a.created_at)
    )
    .map(aPublica)
}

async function leerPendiente(
  sb: SupabaseClient,
  tenantId: string,
  assignmentId: string
): Promise<FilaEvidencia | null> {
  const { data, error } = await sb
    .from('cold_calling_evidences')
    .select(COLUMNAS)
    .eq('tenant_id', tenantId)
    .eq('assignment_id', assignmentId)
    .eq('status', 'pendiente')
    .maybeSingle()
  if (error) throw new Error(`No se pudo comprobar la captura pendiente: ${error.message}`)
  return (data as FilaEvidencia | null) ?? null
}

async function firmarSubida(sb: SupabaseClient, path: string): Promise<{ token: string }> {
  const intento = async () => sb.storage.from(BUCKET_EVIDENCIAS).createSignedUploadUrl(path, { upsert: true })
  let { data, error } = await intento()
  if (error && /bucket/i.test(error.message)) {
    // El bucket lo crea la migración; si faltara en un entorno, se crea privado al vuelo.
    await sb.storage.createBucket(BUCKET_EVIDENCIAS, { public: false })
    ;({ data, error } = await intento())
  }
  if (error || !data?.token) throw new Error(`No se pudo preparar la subida: ${error?.message ?? 'sin token'}`)
  return { token: data.token }
}

/**
 * Prepara la subida de una captura. Idempotente: si el lead ya tiene una captura pendiente (un
 * reintento tras fallar la red, o elegir otra imagen antes de terminar), reutiliza ESA fila y la
 * misma ruta y devuelve un enlace firmado nuevo. Solo la cold caller dueña del lead puede subir.
 */
export async function prepararEvidencia(
  sb: SupabaseClient,
  tenantId: string,
  e: { assignmentId: string; actorId: string; fileName: unknown; mimeType: unknown; sizeBytes: unknown }
): Promise<{ evidencia: EvidenciaLead; subida: { path: string; token: string } }> {
  if (!esUuid(e.assignmentId)) throw new ErrorColdCalling('Falta el lead')
  const { mimeType, sizeBytes } = validarEvidenciaEntrada(e)
  const fileName = nombreArchivoLimpio(e.fileName)
  const asign = await leerAsignacion(sb, tenantId, e.assignmentId)
  if (asign.caller_id !== e.actorId) {
    throw new ErrorColdCalling('Solo la cold caller del lead puede subir capturas', 403)
  }

  const ahora = new Date().toISOString()
  const actualizar = async (previa: FilaEvidencia): Promise<FilaEvidencia> => {
    const path = rutaEvidencia(tenantId, asign.id, previa.id, mimeType)
    const { data, error } = await sb
      .from('cold_calling_evidences')
      .update({
        storage_path: path,
        file_name: fileName,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        uploaded_by: e.actorId,
        updated_at: ahora,
      })
      .eq('tenant_id', tenantId)
      .eq('id', previa.id)
      .eq('status', 'pendiente')
      .select(COLUMNAS)
    if (error) throw new Error(`No se pudo preparar la captura: ${error.message}`)
    const actualizada = (data as FilaEvidencia[] | null)?.[0]
    if (!actualizada) throw new ErrorColdCalling('La captura cambió mientras se preparaba. Vuelve a intentarlo.', 409)
    if (previa.storage_path !== path) {
      // Si se vuelve a elegir otra imagen con otro formato, la ruta anterior deja de usarse.
      await sb.storage.from(BUCKET_EVIDENCIAS).remove([previa.storage_path])
    }
    return actualizada
  }

  let fila: FilaEvidencia
  const pendiente = await leerPendiente(sb, tenantId, asign.id)
  if (pendiente) {
    fila = await actualizar(pendiente)
  } else {
    const id = crypto.randomUUID()
    const path = rutaEvidencia(tenantId, asign.id, id, mimeType)
    const { data, error } = await sb
      .from('cold_calling_evidences')
      .insert({
        id,
        tenant_id: tenantId,
        launch_id: asign.launch_id,
        assignment_id: asign.id,
        caller_id: asign.caller_id,
        storage_path: path,
        file_name: fileName,
        mime_type: mimeType,
        size_bytes: sizeBytes,
        status: 'pendiente',
        uploaded_by: e.actorId,
        created_at: ahora,
        updated_at: ahora,
      })
      .select(COLUMNAS)
    if (error?.code === '23505') {
      // Otra petición creó la captura pendiente a la vez (el índice único lo impide): se reutiliza.
      const concurrente = await leerPendiente(sb, tenantId, asign.id)
      if (!concurrente) throw new Error(`No se pudo preparar la captura: ${error.message}`)
      fila = await actualizar(concurrente)
    } else {
      if (error) throw new Error(`No se pudo preparar la captura: ${error.message}`)
      const creada = (data as FilaEvidencia[] | null)?.[0]
      if (!creada) throw new Error('No se pudo preparar la captura')
      fila = creada
    }
  }

  const { token } = await firmarSubida(sb, fila.storage_path)
  return { evidencia: aPublica(fila), subida: { path: fila.storage_path, token } }
}

/**
 * Confirma que el archivo llegó al bucket. Comprueba el objeto antes de pasar la captura a
 * `subida`; si la red falló antes, la fila sigue en `pendiente` y el cliente puede reintentar.
 * Repetir la confirmación es idempotente.
 */
export async function confirmarEvidencia(
  sb: SupabaseClient,
  tenantId: string,
  e: { id: string; actorId: string }
): Promise<EvidenciaLead> {
  if (!esUuid(e.id)) throw new ErrorColdCalling('Falta la captura')
  const fila = await leerEvidencia(sb, tenantId, e.id)
  const asign = await leerAsignacion(sb, tenantId, fila.assignment_id)
  if (asign.caller_id !== e.actorId) {
    throw new ErrorColdCalling('Solo la cold caller del lead puede confirmar sus capturas', 403)
  }
  if (fila.status !== 'pendiente') return aPublica(fila)

  const corte = fila.storage_path.lastIndexOf('/')
  const carpeta = fila.storage_path.slice(0, corte)
  const nombre = fila.storage_path.slice(corte + 1)
  const { data: objetos, error: errLista } = await sb.storage
    .from(BUCKET_EVIDENCIAS)
    .list(carpeta, { search: nombre, limit: 20 })
  if (errLista) throw new Error(`No se pudo comprobar la captura subida: ${errLista.message}`)
  const listado = (objetos ?? []) as { name: string }[]
  if (!listado.some((x) => x.name === nombre)) {
    throw new ErrorColdCalling('La captura no ha llegado completa. Reinténtala.', 400)
  }

  const ahora = new Date().toISOString()
  const { data: guardada, error } = await sb
    .from('cold_calling_evidences')
    .update({ status: 'subida', updated_at: ahora })
    .eq('tenant_id', tenantId)
    .eq('id', fila.id)
    .eq('status', 'pendiente')
    .select(COLUMNAS)
  if (error) throw new Error(`No se pudo confirmar la captura: ${error.message}`)
  const nueva = (guardada as FilaEvidencia[] | null)?.[0]
  if (nueva) return aPublica(nueva)

  // Carrera con otra petición: si ya no está pendiente se devuelve la versión buena.
  const ultima = await leerEvidencia(sb, tenantId, fila.id)
  if (ultima.status !== 'pendiente') return aPublica(ultima)
  throw new ErrorColdCalling('No se pudo confirmar la captura. Inténtalo de nuevo.', 409)
}

/**
 * Quita una captura pendiente (subida fallida o abandonada) para desbloquear el cambio de estado.
 * Solo se puede con las pendientes: las ya subidas son evidencia y las revisa un gestor.
 */
export async function descartarEvidencia(
  sb: SupabaseClient,
  tenantId: string,
  e: { id: string; actorId: string; esGestor: boolean }
): Promise<{ id: string }> {
  if (!esUuid(e.id)) throw new ErrorColdCalling('Falta la captura')
  const fila = await leerEvidencia(sb, tenantId, e.id)
  const asign = await leerAsignacion(sb, tenantId, fila.assignment_id)
  if (!e.esGestor && asign.caller_id !== e.actorId) throw new ErrorColdCalling('Esa captura no es tuya', 403)
  if (fila.status !== 'pendiente') {
    throw new ErrorColdCalling('Solo se puede quitar una captura que no ha terminado de subirse', 409)
  }
  const { error } = await sb
    .from('cold_calling_evidences')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('id', fila.id)
    .eq('status', 'pendiente')
  if (error) throw new Error(`No se pudo quitar la captura: ${error.message}`)
  // El objeto puede no existir si falló la subida: se limpia sin hacer depender de ello el borrado.
  await sb.storage.from(BUCKET_EVIDENCIAS).remove([fila.storage_path])
  return { id: fila.id }
}

/** Enlace firmado de vida corta para ver una captura ya subida. Dueña del lead o gestor. */
export async function urlEvidencia(
  sb: SupabaseClient,
  tenantId: string,
  e: { id: string; actorId: string; esGestor: boolean }
): Promise<{ url: string }> {
  if (!esUuid(e.id)) throw new ErrorColdCalling('Falta la captura')
  const fila = await leerEvidencia(sb, tenantId, e.id)
  if (!e.esGestor) {
    const asign = await leerAsignacion(sb, tenantId, fila.assignment_id)
    if (asign.caller_id !== e.actorId) throw new ErrorColdCalling('Esa captura no es tuya', 403)
  }
  if (fila.status === 'pendiente') throw new ErrorColdCalling('La captura aún no ha terminado de subirse')
  const { data, error } = await sb.storage.from(BUCKET_EVIDENCIAS).createSignedUrl(fila.storage_path, 60)
  if (error || !data?.signedUrl) throw new Error(`No se pudo abrir la captura: ${error?.message ?? 'sin enlace'}`)
  return { url: data.signedUrl }
}

/** Revisión MANUAL de una captura subida: aprobada o rechazada. Sin IA. */
export async function revisarEvidencia(
  sb: SupabaseClient,
  tenantId: string,
  e: { id: string; actorId: string; decision: unknown }
): Promise<EvidenciaLead> {
  if (!esUuid(e.id)) throw new ErrorColdCalling('Falta la captura')
  if (e.decision !== 'aprobada' && e.decision !== 'rechazada') {
    throw new ErrorColdCalling('Decisión no válida')
  }
  const decision = e.decision
  const fila = await leerEvidencia(sb, tenantId, e.id)
  if (fila.status === decision) return aPublica(fila)
  if (fila.status !== 'subida') throw new ErrorColdCalling('Solo se pueden revisar capturas ya subidas', 409)

  const ahora = new Date().toISOString()
  const { data, error } = await sb
    .from('cold_calling_evidences')
    .update({ status: decision, reviewed_by: e.actorId, reviewed_at: ahora, updated_at: ahora })
    .eq('tenant_id', tenantId)
    .eq('id', fila.id)
    .eq('status', 'subida')
    .select(COLUMNAS)
  if (error) throw new Error(`No se pudo guardar la revisión: ${error.message}`)
  const guardada = (data as FilaEvidencia[] | null)?.[0]
  if (guardada) return aPublica(guardada)

  const ultima = await leerEvidencia(sb, tenantId, fila.id)
  if (ultima.status === decision) return aPublica(ultima)
  throw new ErrorColdCalling('La captura cambió mientras la revisabas. Recarga e inténtalo de nuevo.', 409)
}
