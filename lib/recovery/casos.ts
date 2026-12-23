// RECOBRO DE DEUDA — lógica PURA (sin BD ni Next), portable y probada.
//
// Núcleo común para cualquier empresa de recobro. Aquí viven las reglas que no se pueden inventar:
//   · qué cuota es deuda vencida real (no cuotas futuras ni monitorización de SeQura por defecto);
//   · qué estados existen y qué transiciones son válidas;
//   · cómo se exporta el CSV y cómo se lee el CSV que devuelve la agencia (una fila dudosa se marca
//     con error y NO se aplica: ante la duda, no se decide).

export type EstadoCaso = 'borrador' | 'revisado' | 'enviado' | 'en_recobro' | 'recuperado' | 'cerrado' | 'devuelto'

export const ESTADOS_CASO: readonly EstadoCaso[] = [
  'borrador',
  'revisado',
  'enviado',
  'en_recobro',
  'recuperado',
  'cerrado',
  'devuelto',
]

export const ETIQUETA_ESTADO: Record<EstadoCaso, string> = {
  borrador: 'Borrador',
  revisado: 'Revisado',
  enviado: 'Enviado',
  en_recobro: 'En recobro',
  recuperado: 'Recuperado',
  cerrado: 'Cerrado',
  devuelto: 'Devuelto',
}

/** Estados finales: un caso cerrado ya no cambia. */
const FINALES: ReadonlySet<EstadoCaso> = new Set(['recuperado', 'cerrado', 'devuelto'])

const TRANSICIONES: Record<EstadoCaso, readonly EstadoCaso[]> = {
  borrador: ['revisado', 'cerrado'],
  revisado: ['borrador', 'enviado', 'cerrado'],
  enviado: ['en_recobro', 'recuperado', 'cerrado', 'devuelto'],
  en_recobro: ['recuperado', 'cerrado', 'devuelto'],
  recuperado: [],
  cerrado: [],
  devuelto: [],
}

export function esEstadoCaso(valor: unknown): valor is EstadoCaso {
  return typeof valor === 'string' && (ESTADOS_CASO as readonly string[]).includes(valor)
}

export function esEstadoFinal(estado: EstadoCaso): boolean {
  return FINALES.has(estado)
}

export function esEstadoAbierto(estado: EstadoCaso): boolean {
  return !FINALES.has(estado)
}

export function puedeTransitar(desde: EstadoCaso, hasta: EstadoCaso): boolean {
  return TRANSICIONES[desde].includes(hasta)
}

/** Qué estados del CSV de la agencia se aceptan y con qué nombres alternativos. */
const ALIAS_IMPORTACION: Record<string, EstadoCaso> = {
  en_recobro: 'en_recobro',
  'en recobro': 'en_recobro',
  gestionando: 'en_recobro',
  'en gestion': 'en_recobro',
  recuperado: 'recuperado',
  recuperada: 'recuperado',
  cobrado: 'recuperado',
  pagado: 'recuperado',
  cerrado: 'cerrado',
  finalizado: 'cerrado',
  devuelto: 'devuelto',
  devuelta: 'devuelto',
  'sin exito': 'devuelto',
}

const sinAcentos = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

export function estadoDesdeAgencia(raw: string | null | undefined): EstadoCaso | null {
  if (!raw) return null
  const clave = sinAcentos(raw).replace(/_/g, ' ')
  return ALIAS_IMPORTACION[clave] ?? ALIAS_IMPORTACION[clave.replace(/ /g, '_')] ?? null
}

export type CuotaDeuda = {
  id: string
  sale_id: string
  due_date: string | null
  expected_gross_amount: number | string
  status: string
  is_monitoring?: boolean | null
  installment_number?: number | null
}

export type ResumenDeVenta = {
  saleId: string
  vencida: number
  futura: number
  vencimientoMasAntiguo: string | null
  cuotasVencidas: string[]
}

const cents = (n: number) => Math.round(n * 100)
const aEuros = (n: number) => Math.round(n * 100) / 100

/**
 * ¿Esta cuota es deuda vencida real? Vencida = marcada `overdue`, o `pending` con fecha anterior a
 * hoy. Una cuota futura normal NO es deuda vencida. La monitorización de SeQura (`is_monitoring`) la
 * gestiona la financiera: por defecto no entra al recobro propio.
 */
export function esCuotaVencida(c: CuotaDeuda, hoy: string): boolean {
  if (c.status === 'cancelled' || c.status === 'collected') return false
  if (c.status === 'overdue') return true
  return c.status === 'pending' && !!c.due_date && c.due_date < hoy
}

/**
 * Agrupa la deuda vencida y futura por venta. Solo devuelve ventas con deuda vencida > 0.
 * `hoy` es fecha de día (YYYY-MM-DD) en la zona de negocio.
 */
export function agruparDeudaPorVenta(
  cuotas: readonly CuotaDeuda[],
  hoy: string,
  opts: { incluirSeQuraMonitoreo?: boolean } = {}
): ResumenDeVenta[] {
  const porVenta = new Map<string, ResumenDeVenta>()
  for (const c of cuotas) {
    if (c.status === 'cancelled' || c.status === 'collected') continue
    if (c.is_monitoring && !opts.incluirSeQuraMonitoreo) continue
    const importe = Number(c.expected_gross_amount ?? 0)
    if (!Number.isFinite(importe) || importe <= 0) continue
    const acc = porVenta.get(c.sale_id) ?? {
      saleId: c.sale_id,
      vencida: 0,
      futura: 0,
      vencimientoMasAntiguo: null,
      cuotasVencidas: [],
    }
    if (esCuotaVencida(c, hoy)) {
      acc.vencida += importe
      acc.cuotasVencidas.push(c.id)
      if (c.due_date && (!acc.vencimientoMasAntiguo || c.due_date < acc.vencimientoMasAntiguo)) {
        acc.vencimientoMasAntiguo = c.due_date
      }
    } else if (c.status === 'pending') {
      acc.futura += importe
    }
    porVenta.set(c.sale_id, acc)
  }
  return [...porVenta.values()]
    .filter((v) => cents(v.vencida) > 0)
    .map((v) => ({ ...v, vencida: aEuros(v.vencida), futura: aEuros(v.futura) }))
    .sort((a, b) => b.vencida - a.vencida)
}

// ── CSV de salida (casos revisados → agencia) ────────────────────────────────────────────────────

export const COLUMNAS_CSV_RECOBRO = [
  'id_caso',
  'referencia',
  'contacto',
  'email',
  'telefono',
  'producto',
  'deuda_vencida',
  'deuda_futura',
  'moneda',
  'vencimiento_mas_antiguo',
  'notas',
] as const

export type FilaExportacion = {
  idCaso: string
  referencia: string
  contacto: string
  email: string
  telefono: string
  producto: string
  deudaVencida: number
  deudaFutura: number
  moneda: string
  vencimientoMasAntiguo: string
  notas: string
}

function celdaCsv(valor: string): string {
  // Neutraliza fórmulas de hoja de cálculo al abrir el CSV (un nombre que empieza por = + - @).
  const seguro = /^[=+\-@]/.test(valor) ? `'${valor}` : valor
  return /[",\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro
}

export function generarCsvRecobro(filas: readonly FilaExportacion[]): string {
  const lineas = [COLUMNAS_CSV_RECOBRO.join(',')]
  for (const f of filas) {
    lineas.push(
      [
        f.idCaso,
        f.referencia,
        f.contacto,
        f.email,
        f.telefono,
        f.producto,
        f.deudaVencida.toFixed(2),
        f.deudaFutura.toFixed(2),
        f.moneda,
        f.vencimientoMasAntiguo,
        f.notas,
      ]
        .map((v) => celdaCsv(String(v ?? '')))
        .join(',')
    )
  }
  return lineas.join('\r\n') + '\r\n'
}

// ── CSV de entrada (resultado que devuelve la agencia) ───────────────────────────────────────────

export const COLUMNAS_CSV_IMPORTACION = ['id_caso', 'estado', 'importe_recuperado', 'fecha', 'nota'] as const

export type FilaImportacion = {
  linea: number
  idCaso: string
  estado: string
  estadoNuevo: EstadoCaso | null
  importeRecuperado: number | null
  fecha: string | null
  nota: string | null
  error: string | null
}

/** Parser CSV pequeño con comillas y separador coma o punto y coma (Excel en España usa ;). */
export function parsearCsv(texto: string): string[][] {
  const limpio = texto.replace(/^\uFEFF/, '')
  const primera = limpio.split(/\r?\n/, 1)[0] ?? ''
  const sep = primera.split(';').length > primera.split(',').length ? ';' : ','
  const filas: string[][] = []
  let fila: string[] = []
  let campo = ''
  let entreComillas = false
  for (let i = 0; i < limpio.length; i++) {
    const ch = limpio[i]
    if (entreComillas) {
      if (ch === '"') {
        if (limpio[i + 1] === '"') {
          campo += '"'
          i++
        } else entreComillas = false
      } else campo += ch
      continue
    }
    if (ch === '"') entreComillas = true
    else if (ch === sep) {
      fila.push(campo)
      campo = ''
    } else if (ch === '\n') {
      fila.push(campo)
      campo = ''
      if (fila.some((c) => c.trim() !== '')) filas.push(fila)
      fila = []
    } else if (ch !== '\r') campo += ch
  }
  fila.push(campo)
  if (fila.some((c) => c.trim() !== '')) filas.push(fila)
  return filas
}

/**
 * Lee el CSV que devuelve la agencia. Cabeceras admitidas (sin importar el orden):
 * `id_caso` (obligatoria), `estado` (obligatoria), `importe_recuperado`, `fecha`, `nota`.
 * Un estado desconocido, un id vacío, un importe que no es número o una fila duplicada quedan con
 * `error` y NO se aplican.
 */
export function parsearResultadoAgencia(texto: string): { filas: FilaImportacion[]; errorCabecera: string | null } {
  const crudas = parsearCsv(texto)
  if (crudas.length === 0) return { filas: [], errorCabecera: 'El CSV está vacío.' }
  const cabecera = crudas[0].map((c) => sinAcentos(c).replace(/\s+/g, '_'))
  const idx = (nombre: string) => cabecera.indexOf(nombre)
  const iId = idx('id_caso')
  const iEstado = idx('estado')
  if (iId < 0 || iEstado < 0) {
    return { filas: [], errorCabecera: 'Falta la columna id_caso o estado en la cabecera del CSV.' }
  }
  const iImporte = idx('importe_recuperado')
  const iFecha = idx('fecha')
  const iNota = idx('nota')
  const VISTOS = new Map<string, number>()
  const filas: FilaImportacion[] = crudas.slice(1).map((cols, n) => {
    const linea = n + 2
    const idCaso = (cols[iId] ?? '').trim()
    const estadoRaw = (cols[iEstado] ?? '').trim()
    const estadoNuevo = estadoDesdeAgencia(estadoRaw)
    const importeRaw = iImporte >= 0 ? (cols[iImporte] ?? '').trim() : ''
    const fecha = iFecha >= 0 ? (cols[iFecha] ?? '').trim() || null : null
    const nota = iNota >= 0 ? (cols[iNota] ?? '').trim() || null : null
    let error: string | null = null
    let importe: number | null = null
    if (!idCaso) error = 'Falta id_caso.'
    else if (!estadoNuevo) error = `Estado desconocido: «${estadoRaw}».`
    if (importeRaw) {
      const num = Number(importeRaw.replace(',', '.'))
      if (!Number.isFinite(num) || num < 0) error = error ?? `Importe no válido: «${importeRaw}».`
      else importe = Math.round(num * 100) / 100
    }
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) error = error ?? `Fecha no válida (YYYY-MM-DD): «${fecha}».`
    if (idCaso) {
      const previa = VISTOS.get(idCaso)
      if (previa !== undefined) error = error ?? `Caso repetido en el CSV (ya aparecía en la línea ${previa}).`
      else VISTOS.set(idCaso, linea)
    }
    return {
      linea,
      idCaso,
      estado: estadoRaw,
      estadoNuevo,
      importeRecuperado: importe,
      fecha,
      nota,
      error,
    }
  })
  // Un id repetido invalida también la primera aparición: es ambiguo cuál manda.
  const repetidos = new Set(filas.filter((f) => f.error?.startsWith('Caso repetido')).map((f) => f.idCaso))
  for (const f of filas) {
    if (repetidos.has(f.idCaso) && !f.error?.startsWith('Caso repetido')) {
      f.error = 'Caso repetido en el CSV: no se aplica ninguna de sus filas.'
    }
  }
  return { filas, errorCabecera: null }
}

// ── RC-5: cobro recuperado, comisión de agencia y pausa de acceso ─────────────────────────────────

/** Interruptor por subcuenta para pausar/restaurar el acceso automáticamente. Apagado por defecto. */
export function pausaAccesoActiva(cfg: Record<string, string | undefined>): boolean {
  return /^(1|true)$/i.test((cfg.RECOBROS_PAUSA_ACCESO ?? '').trim())
}

/** Valida la comisión de la agencia (0–100 %, opcional; vacío = 0). */
export function validarPorcentajeComision(raw: unknown): { ok: true; valor: number } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, valor: 0 }
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    return { ok: false, error: 'La comisión de la agencia debe ser un número entre 0 y 100.' }
  }
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    return { ok: false, error: 'La comisión de la agencia debe ser un número entre 0 y 100.' }
  }
  return { ok: true, valor: Math.round(n * 100) / 100 }
}

/** Lee la comisión guardada en `recovery_agencies.config`; un valor corrupto cuenta como 0. */
export function porcentajeComisionAgencia(raw: unknown): number {
  const v = validarPorcentajeComision(raw)
  return v.ok ? v.valor : 0
}

/** Importe de la comisión de la agencia sobre lo recuperado, redondeado a céntimos. */
export function importeComisionAgencia(importeRecuperado: number, porcentaje: number): number {
  if (!Number.isFinite(importeRecuperado) || importeRecuperado <= 0) return 0
  if (!Number.isFinite(porcentaje) || porcentaje <= 0) return 0
  return Math.round(importeRecuperado * (porcentaje / 100) * 100) / 100
}

/** Referencia única del cobro recuperado (idempotencia en `collections.payment_reference`). */
export function referenciaCobroRecobro(caseId: string): string {
  return `recobro:${caseId}`
}

/**
 * Clave de idempotencia del gasto de comisión. El único de `expenses` (auto_source, period) es
 * global: por eso la clave lleva la subcuenta y el caso.
 */
export function autoSourceComisionRecobro(tenantId: string, caseId: string): string {
  return `recobro:${tenantId}:${caseId}`
}
