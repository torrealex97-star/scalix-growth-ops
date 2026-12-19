// PREPARACIÓN DEL AGENTE (pura): ¿qué falta para que la IA de setting pueda trabajar? Convierte el estado REAL de la
// conexión con GHL y la configuración guardada en una lista corta de pasos, para que la pantalla diga «te falta X»
// en vez de obligar a deducirlo. No lee nada, no escribe nada: solo decide. Un hueco no es un «ok»: lo que no se
// pudo comprobar queda como pendiente, nunca como hecho.

import type { ConfigAgente } from './agente'
import { modoDeConfig } from './config'
import type { GuionAgente } from './redactor'

export type PermisoConversaciones = 'ok' | 'sin_permiso' | 'error' | 'no_comprobado'

/** Lo que el servidor sabe de la conexión (sin ningún valor secreto: solo si existe). */
export type EstadoConexion = {
  tokenConfigurado: boolean
  locationConfigurado: boolean
  secretoConfigurado: boolean
  permisoConversaciones: PermisoConversaciones
  /** Fecha ISO del último mensaje de un lead recibido por el webhook; null = no ha llegado ninguno. */
  ultimoEntranteEn: string | null
}

export const CONEXION_VACIA: EstadoConexion = {
  tokenConfigurado: false,
  locationConfigurado: false,
  secretoConfigurado: false,
  permisoConversaciones: 'no_comprobado',
  ultimoEntranteEn: null,
}

export type IdPaso = 'credenciales' | 'permisos' | 'secreto' | 'webhook' | 'guion' | 'activar'

export type PasoPreparacion = {
  id: IdPaso
  titulo: string
  estado: 'ok' | 'pendiente'
  /** Una frase: qué pasa o qué hacer. Sin jerga. */
  detalle: string
}

export type Preparacion = {
  pasos: PasoPreparacion[]
  /** Todo lo necesario para que el agente pueda ENCENDERSE (el último paso, activar, no cuenta). */
  listo: boolean
  /** Primer paso pendiente en orden; null si todo está hecho. */
  siguiente: PasoPreparacion | null
}

/** Un guion mínimo útil: negocio con nombre propio, algo que averiguar y un enlace para agendar. */
export function faltasDelGuion(guion: GuionAgente): string[] {
  const faltas: string[] = []
  if (!guion.negocio.trim() || guion.negocio === 'tu negocio') faltas.push('el nombre del negocio')
  if (guion.pasos.length === 0) faltas.push('qué quieres averiguar al lead (al menos un paso)')
  if (!guion.enlaceAgenda) faltas.push('el enlace de agenda')
  return faltas
}

export function calcularPreparacion(conexion: EstadoConexion, config: ConfigAgente, guion: GuionAgente): Preparacion {
  const credenciales = conexion.tokenConfigurado && conexion.locationConfigurado
  const faltasGuion = faltasDelGuion(guion)

  const pasos: PasoPreparacion[] = [
    {
      id: 'credenciales',
      titulo: 'Conectar tu cuenta de GoHighLevel',
      estado: credenciales ? 'ok' : 'pendiente',
      detalle: credenciales
        ? 'Token y Location ID guardados.'
        : `Falta ${[!conexion.tokenConfigurado && 'el token', !conexion.locationConfigurado && 'el Location ID'].filter(Boolean).join(' y ')} de GoHighLevel.`,
    },
    {
      id: 'permisos',
      titulo: 'Dar permiso de conversaciones al token',
      estado: conexion.permisoConversaciones === 'ok' ? 'ok' : 'pendiente',
      detalle:
        conexion.permisoConversaciones === 'ok'
          ? 'GHL deja leer las conversaciones.'
          : conexion.permisoConversaciones === 'sin_permiso'
            ? 'Al token le falta el permiso de conversaciones y mensajes (lectura y escritura). Añádelo en GHL y pulsa Comprobar.'
            : credenciales
              ? 'Pulsa Comprobar para verificar los permisos del token.'
              : 'Primero conecta GHL.',
    },
    {
      id: 'secreto',
      titulo: 'Crear la contraseña del webhook',
      estado: conexion.secretoConfigurado ? 'ok' : 'pendiente',
      detalle: conexion.secretoConfigurado
        ? 'Contraseña guardada. Debe ser idéntica en GHL (cabecera x-ghl-secret).'
        : 'La eliges tú: genérala aquí y pégala igual en GHL.',
    },
    {
      id: 'webhook',
      titulo: 'Recibir mensajes desde GHL',
      estado: conexion.ultimoEntranteEn ? 'ok' : 'pendiente',
      detalle: conexion.ultimoEntranteEn
        ? 'Ya llegan mensajes de leads a la bandeja.'
        : 'Aún no ha llegado ningún mensaje. Crea el workflow en GHL y escribe un DM de prueba.',
    },
    {
      id: 'guion',
      titulo: 'Escribir lo básico del guion',
      estado: faltasGuion.length === 0 ? 'ok' : 'pendiente',
      detalle:
        faltasGuion.length === 0 ? 'Negocio, preguntas y enlace de agenda listos.' : `Falta ${faltasGuion.join(', ')}.`,
    },
  ]
  const listo = pasos.every((p) => p.estado === 'ok')
  const modo = modoDeConfig(config)
  pasos.push({
    id: 'activar',
    titulo: 'Encender el agente',
    estado: modo !== 'off' ? 'ok' : 'pendiente',
    detalle:
      modo !== 'off'
        ? modo === 'borrador'
          ? 'Encendido en modo borrador: tú apruebas cada respuesta.'
          : 'Encendido en modo autónomo.'
        : listo
          ? 'Todo listo: empieza en «Borrador» y apruebas tú cada respuesta.'
          : 'Completa los pasos de arriba para poder encenderlo.',
  })
  return { pasos, listo, siguiente: pasos.find((p) => p.estado === 'pendiente') ?? null }
}

// ─── ¿Es buen momento para dejar que la IA envíe sola? ───────────────────────────────────────────────────────────
// Umbrales de TRABAJO (estimación, no regla del negocio): sirven para que la confirmación enseñe datos reales en
// vez de un «¿seguro?» vacío. No bloquean: la decisión es de la persona.

export const MIN_APROBADOS_PARA_AUTONOMO = 10
export const MAX_DESCARTE_PARA_AUTONOMO = 0.3

export type BorradoresResumen = { aprobados: number; descartados: number }

export function evaluarSalidaAutonomo(b: BorradoresResumen | null): { recomendable: boolean; motivo: string } {
  if (!b) return { recomendable: false, motivo: 'Sin datos de borradores todavía: empieza en «Borrador».' }
  const revisados = b.aprobados + b.descartados
  if (b.aprobados < MIN_APROBADOS_PARA_AUTONOMO)
    return {
      recomendable: false,
      motivo: `Solo has aprobado ${b.aprobados} borradores; se aconsejan al menos ${MIN_APROBADOS_PARA_AUTONOMO} antes de dejar que envíe sola.`,
    }
  const descarte = revisados > 0 ? b.descartados / revisados : 0
  if (descarte > MAX_DESCARTE_PARA_AUTONOMO)
    return {
      recomendable: false,
      motivo: `Descartas ${Math.round(descarte * 100)} % de los borradores: afina el guion antes de pasar a autónomo.`,
    }
  return {
    recomendable: true,
    motivo: `${b.aprobados} borradores aprobados y ${Math.round(descarte * 100)} % descartados: buen punto para probar el autónomo.`,
  }
}

/** % de borradores revisados que la persona aprobó. `null` sin ninguno revisado (un hueco no es un 0 %). */
export function tasaAprobacionBorradores(b: BorradoresResumen | null): number | null {
  if (!b) return null
  const revisados = b.aprobados + b.descartados
  return revisados > 0 ? (b.aprobados / revisados) * 100 : null
}
