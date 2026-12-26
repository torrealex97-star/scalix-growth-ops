import type { ConnectorManifest } from '@/lib/conectores/contrato'
import { isRetryableCode, redactSecrets, type SyncRunSummary } from '@/lib/integrations/sync-runs'

// SALUD DE DATOS POR CONECTOR.
//
// Lo que pide F2, literal: "Data Health muestra last sync, cursor, error o backoff y estado de
// credenciales sin exponer secretos".
//
// POR QUÉ NO BASTA LO QUE YA HABÍA. La pantalla de Salud de datos deduce el estado de cada fuente de
// las FILAS que hay en las tablas: última fecha vista, cuántos registros. Eso responde "¿hay datos?"
// pero no "¿sigue entrando?". Una integración que lleva cinco días fallando enseña tan campante la
// fecha del último dato bueno, y nadie ve el fallo hasta que alguien echa de menos algo. Aquí el
// estado sale del HISTORIAL DE EJECUCIONES y del manifiesto del conector, que es lo que de verdad
// dice si la tubería sigue abierta.
//
// SIN SECRETOS, POR CONSTRUCCIÓN: de las credenciales solo viajan NOMBRES de claves y un booleano.
// Los mensajes de error se vuelven a redactar aquí aunque ya se guardaran redactados: esta salida va
// a una pantalla, y una segunda pasada es barata comparada con filtrar un token.

/** Estado de credenciales. Nunca lleva valores: solo qué falta, por su nombre. */
export type EstadoCredenciales = {
  completas: boolean
  /** Nombres de las claves que faltan, tal y como se llaman en Integraciones. */
  faltan: string[]
}

export type UltimaEjecucion = {
  job: string
  estado: SyncRunSummary['status']
  /** Cuándo empezó. Es lo único que siempre se sabe. */
  empezoEn: string
  /** Milisegundos que duró, o `null` si no se puede saber (se cortó y la cerró el barrido). */
  duracionMs: number | null
  filasEscritas: number | null
}

export type Incidencia = {
  mensaje: string
  codigo: string | null
  /** `true` = el fallo es del transporte y la próxima pasada puede arreglarlo sola. */
  seReintentaSolo: boolean
  /**
   * De QUÉ pasada viene el fallo. Casi nunca es la última: Meta tiene tres jobs y el que falló
   * puede no ser el que corrió al final. Sin decirlo, la tarjeta se contradecía sola — "última
   * pasada: 31 s" encima de "no se sabe cuánto duró", que hablaban de ejecuciones distintas.
   */
  job: string
  cuando: string
}

export type SaludConector = {
  provider: string
  label: string
  /** Cómo entran los datos, en una frase, derivada del manifiesto. */
  comoEntra: string
  credenciales: EstadoCredenciales
  /**
   * Claves del webhook que faltan. Aparte de las credenciales de lectura porque son dos averías
   * distintas: sin estas la sincronización va igual y lo que se cae es el aviso en tiempo real.
   */
  webhook: { faltan: string[] }
  ultima: UltimaEjecucion | null
  incidencia: Incidencia | null
  /** Qué sabe el conector de dónde se quedó. */
  cursor: { soportado: boolean; motivo: string }
  /**
   * Veredicto para la pantalla. `sin_credenciales` NO es un fallo: es una integración que esta
   * subcuenta no usa, y confundirlas es lo que llenaba el historial de averías falsas (S0.7 §3.5).
   */
  estado: 'al_dia' | 'en_curso' | 'fallando' | 'sin_credenciales' | 'nunca_ejecutada' | 'atrasado' | 'sin_filas'
  /** Qué avisa aunque no sea un fallo: lleva demasiado sin correr o corre sin traer filas. */
  aviso: string | null
}

/** Pasadas estas horas sin ninguna ejecución, Salud de datos lo avisa: un cron mudo no es «al día». */
export const SIN_EJECUCION_MS = 36 * 60 * 60 * 1000

/** Dos días seguidos en «ok» con cero filas escritas es un aviso, no un «al día» silencioso. */
function diasSeguidosEnCero(historial: Record<string, SyncRunSummary[]>): string | null {
  for (const [job, runs] of Object.entries(historial)) {
    const ok = runs.filter((r) => r.status === 'ok').sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    if (ok.length < 2) continue
    const [ultima, previa] = ok
    if (ultima.rowsWritten !== 0 || previa.rowsWritten !== 0) continue
    const d1 = Date.parse(ultima.startedAt)
    const d0 = Date.parse(previa.startedAt)
    if (Number.isNaN(d1) || Number.isNaN(d0)) continue
    const dia = (ms: number) => Math.floor(ms / 86_400_000)
    if (dia(d1) - dia(d0) === 1) return job
  }
  return null
}

const FRASES_ENTRADA: Record<string, string> = {
  webhook: 'el proveedor avisa al ocurrir',
  incremental: 'pasadas incrementales',
  backfill: 'pasadas completas',
  manual: 'a mano desde la pantalla',
}

function comoEntra(m: ConnectorManifest): string {
  const frases = m.syncModes.map((s) => FRASES_ENTRADA[s] ?? s)
  return frases.length ? frases.join(' + ') : 'sin vía de entrada declarada'
}

/** Milisegundos entre inicio y fin. `null` cuando falta el fin: un hueco no es un cero. */
export function duracionDe(run: SyncRunSummary): number | null {
  if (!run.finishedAt) return null
  const ini = Date.parse(run.startedAt)
  const fin = Date.parse(run.finishedAt)
  if (Number.isNaN(ini) || Number.isNaN(fin) || fin < ini) return null
  return fin - ini
}

/**
 * Construye la fila de un conector. PURO: recibe los hechos ya leídos y no toca red ni base, que es
 * lo que permite probar los casos raros (nunca ejecutada, sin credenciales, cortada) sin montar nada.
 */
export function saludDeConector(
  manifest: ConnectorManifest,
  hechos: {
    clavesConfiguradas: Set<string>
    ejecuciones: Record<string, SyncRunSummary | null>
    /** Hasta dos pasadas reales por job: permite ver «ok con cero filas dos días seguidos». */
    historial?: Record<string, SyncRunSummary[]>
    /** Reloj inyectado. Sin él no se juzga antigüedad (tests puros). */
    ahora?: number
  }
): SaludConector {
  const faltan = manifest.requiredKeys.filter((k) => !hechos.clavesConfiguradas.has(k))
  const credenciales: EstadoCredenciales = { completas: faltan.length === 0, faltan }
  // Solo las de LECTURA deciden si la integración está configurada. Mezclarlas daba un veredicto
  // falso: Stripe salía "sin configurar" por el signing secret mientras sincronizaba sin un fallo.
  const webhook = { faltan: (manifest.webhookKeys ?? []).filter((k) => !hechos.clavesConfiguradas.has(k)) }

  // La última ejecución del proveedor, sea cual sea el job: Meta tiene tres pasadas distintas y
  // mirar solo una diría "al día" con las otras dos caídas.
  const suyas = Object.values(hechos.ejecuciones)
    .filter((r): r is SyncRunSummary => !!r && r.provider === manifest.provider)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const ultimaFila = suyas[0] ?? null
  // Un fallo importa aunque después haya corrido otra pasada distinta: son tuberías separadas.
  const fallida = suyas.find((r) => r.status === 'error' || r.status === 'timeout') ?? null

  const ultima: UltimaEjecucion | null = ultimaFila
    ? {
        job: ultimaFila.job,
        estado: ultimaFila.status,
        empezoEn: ultimaFila.startedAt,
        duracionMs: duracionDe(ultimaFila),
        filasEscritas: ultimaFila.rowsWritten,
      }
    : null

  const incidencia: Incidencia | null = fallida
    ? {
        // Segunda redacción a propósito: esto se pinta en una pantalla.
        mensaje: redactSecrets(fallida.errorMessage ?? 'Falló sin dejar mensaje.'),
        codigo: fallida.errorCode,
        seReintentaSolo: isRetryableCode(fallida.errorCode),
        job: fallida.job,
        cuando: fallida.startedAt,
      }
    : null

  const soportaCursor = manifest.syncModes.includes('incremental')
  const cursor = {
    soportado: soportaCursor,
    motivo: soportaCursor
      ? 'Reanuda donde lo dejó.'
      : 'Este proveedor no reanuda por cursor: cada pasada vuelve a pedir la ventana entera.',
  }

  let estado: SaludConector['estado']
  let aviso: string | null = null
  const horasSinCorrer =
    ultimaFila && hechos.ahora !== undefined
      ? Math.floor((hechos.ahora - Date.parse(ultimaFila.startedAt)) / 3_600_000)
      : null
  const jobSinFilas = hechos.historial ? diasSeguidosEnCero(hechos.historial) : null
  if (!credenciales.completas) estado = 'sin_credenciales'
  else if (ultimaFila?.status === 'running') estado = 'en_curso'
  else if (!ultimaFila) estado = 'nunca_ejecutada'
  else if (incidencia) estado = 'fallando'
  else if (horasSinCorrer !== null && hechos.ahora! - Date.parse(ultimaFila.startedAt) > SIN_EJECUCION_MS) {
    estado = 'atrasado'
    aviso = `Sin ejecución desde hace ${horasSinCorrer} h: la última pasada fue el ${ultimaFila.startedAt.slice(0, 10)}.`
  } else if (jobSinFilas) {
    estado = 'sin_filas'
    aviso = `${jobSinFilas} lleva dos días seguidos terminando en «ok» con cero filas escritas: el proveedor no está devolviendo datos nuevos.`
  } else estado = 'al_dia'

  return {
    provider: manifest.provider,
    label: manifest.label,
    comoEntra: comoEntra(manifest),
    credenciales,
    webhook,
    ultima,
    incidencia,
    cursor,
    estado,
    aviso,
  }
}
