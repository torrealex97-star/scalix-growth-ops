// Ficha del alumno (formación) y hub privado de recursos (Producto P1).
//
// Módulo puro: lo usan las rutas de servidor, la pantalla de gestión, el hub público y los tests.
// Las fechas "solo día" se validan con los helpers UTC canónicos (`parseFechaDia` / `aFechaDia`).

import { aFechaDia, parseFechaDia } from '@/lib/sales/plan-cuotas'

export const PLATAFORMAS = ['ghl', 'hotmart', 'hubspot', 'skool', 'whop', 'propia', 'otra'] as const
export type Plataforma = (typeof PLATAFORMAS)[number]

export const TIPOS_RECURSO = ['plataforma', 'grabacion', 'documento', 'plantilla', 'biblioteca', 'enlace'] as const
export type TipoRecursoHub = (typeof TIPOS_RECURSO)[number]

export const ETIQUETAS_PLATAFORMA: Record<Plataforma, string> = {
  ghl: 'GoHighLevel (GHL)',
  hotmart: 'Hotmart',
  hubspot: 'HubSpot',
  skool: 'Skool',
  whop: 'Whop',
  propia: 'Plataforma propia',
  otra: 'Otra',
}

export const ETIQUETAS_RECURSO: Record<TipoRecursoHub, string> = {
  plataforma: 'Plataforma',
  grabacion: 'Grabación',
  documento: 'Documento',
  plantilla: 'Plantilla',
  biblioteca: 'Biblioteca',
  enlace: 'Enlace',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const FECHA_DIA = /^\d{4}-\d{2}-\d{2}$/

export type FormacionValidada = {
  saleId: string
  programName: string
  edition: string | null
  cohort: string | null
  startDate: string | null
  sourcePlatform: Plataforma
  accessUrl: string | null
  accessActive: boolean
}

export type RecursoValidado = {
  kind: TipoRecursoHub
  title: string
  description: string | null
  url: string
  stepId: string | null
  position: number
}

export type Resultado<T> = { ok: true; data: T } | { ok: false; error: string }

export function esUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && UUID.test(valor)
}

export function esEmailValido(valor: string): boolean {
  return EMAIL.test(valor.trim())
}

/** Fecha civil AAAA-MM-DD real; devuelve la fecha normalizada o null. */
export function fechaDiaValida(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const fecha = valor.trim()
  if (!FECHA_DIA.test(fecha)) return null
  const d = parseFechaDia(fecha)
  if (Number.isNaN(d.getTime()) || aFechaDia(d) !== fecha) return null
  return fecha
}

/** Muestra una fecha solo-día sin desfase horario. */
export function formatearFechaDia(fecha: string | null | undefined): string {
  if (!fecha) return '—'
  const valida = fechaDiaValida(fecha)
  if (!valida) return '—'
  const d = parseFechaDia(valida)
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    d
  )
}

export function urlHttpsValida(valor: unknown): { ok: true; url: string } | { ok: false } {
  if (typeof valor !== 'string') return { ok: false }
  const texto = valor.trim()
  if (!texto || texto.length > 600) return { ok: false }
  let u: URL
  try {
    u = new URL(texto)
  } catch {
    return { ok: false }
  }
  if (u.protocol !== 'https:' || u.username || u.password) return { ok: false }
  const href = u.toString()
  if (href.length > 600) return { ok: false }
  return { ok: true, url: href }
}

function textoOpcional(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const t = valor.trim()
  return t ? t : null
}

function normalizarPlataforma(valor: unknown): Plataforma | null {
  if (valor === undefined || valor === null) return 'otra'
  if (typeof valor !== 'string') return null
  const t = valor
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  if (!t) return 'otra'
  if (t === 'ghl' || t === 'gohighlevel' || t === 'go high level' || t === 'gohighlevel') return 'ghl'
  if (t === 'hotmart') return 'hotmart'
  if (t === 'hubspot' || t === 'hub spot') return 'hubspot'
  if (t === 'skool' || t === 'school') return 'skool'
  if (t === 'whop') return 'whop'
  if (t === 'propia' || t === 'plataforma propia' || t === 'own') return 'propia'
  if (t === 'otra' || t === 'other') return 'otra'
  return null
}

/** Valida la ficha de formación que llega de la UI/API. El alumno debe ser una venta existente. */
export function validarFormacion(input: unknown): Resultado<FormacionValidada> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos de formación no válidos' }
  const raw = input as Record<string, unknown>
  if (!esUuid(raw.saleId)) return { ok: false, error: 'Elige un cliente válido' }
  const programName = textoOpcional(raw.programName)
  if (!programName) return { ok: false, error: 'El nombre de la formación es obligatorio' }
  if (programName.length > 160) return { ok: false, error: 'La formación no puede superar 160 caracteres' }
  const edition = textoOpcional(raw.edition)
  if (edition && edition.length > 120) return { ok: false, error: 'La edición no puede superar 120 caracteres' }
  const cohort = textoOpcional(raw.cohort)
  if (cohort && cohort.length > 120) return { ok: false, error: 'La cohorte no puede superar 120 caracteres' }
  const startRaw = textoOpcional(raw.startDate)
  let startDate: string | null = null
  if (startRaw) {
    startDate = fechaDiaValida(startRaw)
    if (!startDate) return { ok: false, error: 'La fecha de inicio no es válida (AAAA-MM-DD)' }
  }
  const sourcePlatform = normalizarPlataforma(raw.sourcePlatform)
  if (!sourcePlatform) return { ok: false, error: 'La plataforma de origen no es válida' }
  const urlRaw = textoOpcional(raw.accessUrl)
  let accessUrl: string | null = null
  if (urlRaw) {
    const u = urlHttpsValida(urlRaw)
    if (!u.ok) return { ok: false, error: 'El enlace de acceso debe ser una URL https válida' }
    accessUrl = u.url
  }
  if (raw.accessActive !== undefined && typeof raw.accessActive !== 'boolean') {
    return { ok: false, error: 'El estado de acceso no es válido' }
  }
  const accessActive = raw.accessActive === undefined ? true : (raw.accessActive as boolean)
  return {
    ok: true,
    data: {
      saleId: raw.saleId,
      programName,
      edition,
      cohort,
      startDate,
      sourcePlatform,
      accessUrl,
      accessActive,
    },
  }
}

/** Valida un recurso del hub (enlace https; etapa opcional del journey de la subcuenta). */
export function validarRecurso(input: unknown): Resultado<RecursoValidado> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos del recurso no válidos' }
  const raw = input as Record<string, unknown>
  if (typeof raw.kind !== 'string' || !TIPOS_RECURSO.includes(raw.kind as TipoRecursoHub)) {
    return { ok: false, error: 'El tipo de recurso no es válido' }
  }
  const title = textoOpcional(raw.title)
  if (!title) return { ok: false, error: 'El título del recurso es obligatorio' }
  if (title.length > 160) return { ok: false, error: 'El título no puede superar 160 caracteres' }
  const description = textoOpcional(raw.description)
  if (description && description.length > 500) {
    return { ok: false, error: 'La descripción no puede superar 500 caracteres' }
  }
  const u = urlHttpsValida(raw.url)
  if (!u.ok) return { ok: false, error: 'El recurso debe ser una URL https válida' }
  let stepId: string | null = null
  if (raw.stepId !== undefined && raw.stepId !== null && raw.stepId !== '') {
    if (!esUuid(raw.stepId)) return { ok: false, error: 'La etapa del journey no es válida' }
    stepId = raw.stepId
  }
  let position = 0
  if (raw.position !== undefined && raw.position !== null && raw.position !== '') {
    const n = Number(raw.position)
    if (!Number.isInteger(n) || n < 0 || n > 10_000) return { ok: false, error: 'La posición no es válida' }
    position = n
  }
  return {
    ok: true,
    data: { kind: raw.kind as TipoRecursoHub, title, description, url: u.url, stepId, position },
  }
}

// ── CSV ─────────────────────────────────────────────────────────────────────────────────────────

export const PLANTILLA_CSV_FORMACIONES =
  'email;sale_id;formacion;edicion;cohorte;fecha_inicio;plataforma;enlace_acceso;acceso_activo\n'

export const MAX_FILAS_CSV = 200

export type FilaFormacionCsv = {
  fila: number
  email: string | null
  saleId: string | null
  programName: string
  edition: string | null
  cohort: string | null
  startDate: string | null
  /** `null` si la columna venía vacía: al actualizar se conserva la plataforma que ya tenía. */
  sourcePlatform: Plataforma | null
  accessUrl: string | null
  accessActive: boolean | undefined
}

export type ErrorFilaCsv = { fila: number; error: string }
export type ResultadoCsv =
  { ok: true; filas: FilaFormacionCsv[]; errores: ErrorFilaCsv[] } | { ok: false; error: string }

/** Lee una matriz CSV (comillas, separadores y saltos CRLF). Devuelve filas con su número de línea. */
function parsearCsv(texto: string, delimitador: string): { celdas: string[]; fila: number }[] {
  const filas: { celdas: string[]; fila: number }[] = []
  let celdas: string[] = []
  let actual = ''
  let entreComillas = false
  let fila = 1
  let empezada = false
  const push = (numFila: number) => {
    celdas.push(actual)
    filas.push({ celdas, fila: numFila })
    celdas = []
    actual = ''
  }
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (entreComillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          actual += '"'
          i++
        } else {
          entreComillas = false
        }
      } else {
        actual += c
      }
      continue
    }
    if (c === '"' && actual === '') {
      entreComillas = true
      empezada = true
    } else if (c === delimitador) {
      celdas.push(actual)
      actual = ''
      empezada = true
    } else if (c === '\n') {
      if (empezada || actual !== '' || celdas.length > 0) push(fila)
      fila++
      empezada = false
    } else if (c === '\r') {
      // Se ignora; el salto real llega con \n.
    } else {
      actual += c
      empezada = true
    }
  }
  if (empezada || actual !== '' || celdas.length > 0) push(fila)
  return filas
}

function normalizarCabecera(valor: string): string {
  return valor
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_')
}

const CABECERAS: Record<string, keyof Omit<FilaFormacionCsv, 'fila'>> = {
  email: 'email',
  correo: 'email',
  e_mail: 'email',
  mail: 'email',
  sale_id: 'saleId',
  venta_id: 'saleId',
  id_venta: 'saleId',
  formacion: 'programName',
  programa: 'programName',
  curso: 'programName',
  formation: 'programName',
  edicion: 'edition',
  cohorte: 'cohort',
  cohort: 'cohort',
  fecha_inicio: 'startDate',
  inicio: 'startDate',
  start_date: 'startDate',
  plataforma: 'sourcePlatform',
  platform: 'sourcePlatform',
  origen: 'sourcePlatform',
  enlace_acceso: 'accessUrl',
  enlace: 'accessUrl',
  url_acceso: 'accessUrl',
  access_url: 'accessUrl',
  acceso_activo: 'accessActive',
  activo: 'accessActive',
  access_active: 'accessActive',
}

function parseBooleanoCsv(valor: string): boolean | undefined | 'invalido' {
  const t = valor
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  if (!t) return undefined
  if (['si', 'true', '1', 'activo', 'activa'].includes(t)) return true
  if (['no', 'false', '0', 'inactivo', 'inactiva'].includes(t)) return false
  return 'invalido'
}

/**
 * Parsea y valida un CSV de alumnos/formaciones. No toca la base: cada fila buena se importa y cada
 * fila mala vuelve en `errores` con su número de fila. Acepta `,` o `;` como separador.
 */
export function parsearCsvFormaciones(csv: unknown): ResultadoCsv {
  if (typeof csv !== 'string') return { ok: false, error: 'El CSV no es válido' }
  const limpio = csv.replace(/^\uFEFF/, '')
  if (!limpio.trim()) return { ok: false, error: 'El CSV está vacío' }
  const primeraLinea = limpio.split(/\r?\n/, 1)[0] ?? ''
  const delimitador = (primeraLinea.match(/;/g)?.length ?? 0) > (primeraLinea.match(/,/g)?.length ?? 0) ? ';' : ','
  const matriz = parsearCsv(limpio, delimitador)
  if (matriz.length < 2) return { ok: false, error: 'El CSV debe tener cabecera y al menos una fila' }
  const cabeceras = matriz[0].celdas.map(normalizarCabecera)
  const indices = new Map<string, number>()
  cabeceras.forEach((h, i) => {
    const campo = CABECERAS[h]
    if (campo && !indices.has(campo)) indices.set(campo, i)
  })
  if (!indices.has('programName')) {
    return { ok: false, error: 'La cabecera debe incluir la columna formacion (o programa)' }
  }
  if (!indices.has('email') && !indices.has('saleId')) {
    return { ok: false, error: 'La cabecera debe incluir email o sale_id' }
  }
  if (matriz.length - 1 > MAX_FILAS_CSV) {
    return { ok: false, error: `Máximo ${MAX_FILAS_CSV} filas por importación` }
  }
  const filas: FilaFormacionCsv[] = []
  const errores: ErrorFilaCsv[] = []
  for (const { celdas, fila } of matriz.slice(1)) {
    if (celdas.every((c) => !c.trim())) continue
    const val = (campo: string) => {
      const idx = indices.get(campo)
      return idx === undefined ? '' : (celdas[idx] ?? '').trim()
    }
    const emailRaw = val('email').toLowerCase()
    const saleIdRaw = val('saleId')
    const programName = val('programName')
    const edition = val('edition') || null
    const cohort = val('cohort') || null
    const startRaw = val('startDate')
    const plataformaRaw = val('sourcePlatform')
    const urlRaw = val('accessUrl')
    const activoRaw = val('accessActive')
    if (!emailRaw && !saleIdRaw) {
      errores.push({ fila, error: 'Falta email o sale_id' })
      continue
    }
    if (emailRaw && !esEmailValido(emailRaw)) {
      errores.push({ fila, error: 'Email no válido' })
      continue
    }
    if (saleIdRaw && !esUuid(saleIdRaw)) {
      errores.push({ fila, error: 'sale_id no es un UUID válido' })
      continue
    }
    if (!programName) {
      errores.push({ fila, error: 'Falta la formación' })
      continue
    }
    if (programName.length > 160) {
      errores.push({ fila, error: 'La formación supera 160 caracteres' })
      continue
    }
    if ((edition && edition.length > 120) || (cohort && cohort.length > 120)) {
      errores.push({ fila, error: 'Edición o cohorte supera 120 caracteres' })
      continue
    }
    let startDate: string | null = null
    if (startRaw) {
      startDate = fechaDiaValida(startRaw)
      if (!startDate) {
        errores.push({ fila, error: 'Fecha de inicio no válida (AAAA-MM-DD)' })
        continue
      }
    }
    const sourcePlatform = plataformaRaw ? normalizarPlataforma(plataformaRaw) : null
    if (plataformaRaw && !sourcePlatform) {
      errores.push({ fila, error: `Plataforma no válida (${PLATAFORMAS.join(', ')})` })
      continue
    }
    let accessUrl: string | null = null
    if (urlRaw) {
      const u = urlHttpsValida(urlRaw)
      if (!u.ok) {
        errores.push({ fila, error: 'El enlace de acceso debe ser una URL https válida' })
        continue
      }
      accessUrl = u.url
    }
    const accessActive = parseBooleanoCsv(activoRaw)
    if (accessActive === 'invalido') {
      errores.push({ fila, error: 'acceso_activo no válido (si/no)' })
      continue
    }
    filas.push({
      fila,
      email: emailRaw || null,
      saleId: saleIdRaw || null,
      programName,
      edition,
      cohort,
      startDate,
      sourcePlatform,
      accessUrl,
      accessActive,
    })
  }
  return { ok: true, filas, errores }
}

// ── Hub público ─────────────────────────────────────────────────────────────────────────────────

export type RecursoHub = {
  id: string
  kind: TipoRecursoHub
  title: string
  description: string | null
  url: string
  stepId: string | null
  position: number
}

export type EtapaJourneyHub = {
  id: string
  name: string
  category: string
  position: number
}

export type GrupoRecursosHub = {
  id: string | null
  nombre: string
  categoria: string | null
  recursos: RecursoHub[]
}

/**
 * Ordena los recursos del hub por etapa del journey (mismo orden que el pipeline) y, dentro de cada
 * etapa, por posición y título. Los recursos sin etapa van al final en «Recursos generales».
 */
export function agruparRecursosPorEtapa(
  recursos: readonly RecursoHub[],
  pasos: readonly EtapaJourneyHub[]
): GrupoRecursosHub[] {
  const pasosOrdenados = [...pasos].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'es'))
  const porId = new Map(pasosOrdenados.map((p) => [p.id, p]))
  const ordenados = [...recursos].sort(
    (a, b) =>
      a.position - b.position ||
      a.title.localeCompare(b.title, 'es') ||
      a.id.localeCompare(b.id) ||
      a.url.localeCompare(b.url)
  )
  const grupos = new Map<string, GrupoRecursosHub>()
  for (const paso of pasosOrdenados)
    grupos.set(paso.id, { id: paso.id, nombre: paso.name, categoria: paso.category, recursos: [] })
  const general: GrupoRecursosHub = { id: null, nombre: 'Recursos generales', categoria: null, recursos: [] }
  for (const recurso of ordenados) {
    const paso = recurso.stepId ? porId.get(recurso.stepId) : null
    const grupo = paso ? grupos.get(paso.id) : general
    ;(grupo ?? general).recursos.push(recurso)
  }
  const resultado: GrupoRecursosHub[] = []
  for (const paso of pasosOrdenados) {
    const g = grupos.get(paso.id)
    if (g && g.recursos.length > 0) resultado.push(g)
  }
  if (general.recursos.length > 0) resultado.push(general)
  return resultado
}

/**
 * El hub solo es visible si el acceso está activo y la venta no está cancelada ni con el acceso
 * revocado después de la última concesión (mismo criterio que `lib/recovery/acceso.ts`).
 */
export function hubVisible(
  formacion: { accessActive: boolean },
  venta: { status: string | null; courseAccessGrantedAt: string | null; courseAccessRevokedAt: string | null }
): boolean {
  if (!formacion.accessActive) return false
  if (venta.status === 'cancelled') return false
  const revocado =
    !!venta.courseAccessRevokedAt &&
    (!venta.courseAccessGrantedAt || venta.courseAccessRevokedAt >= venta.courseAccessGrantedAt)
  return !revocado
}
