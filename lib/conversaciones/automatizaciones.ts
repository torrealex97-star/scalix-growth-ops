// AUTOMATIZACIONES DE CONVERSACIONES (puro): reglas deterministas que se ejecutan al llegar un mensaje.
//
// La IA solo redacta; estas reglas deciden POR CÓDIGO qué responder o qué hacer. No hay llamadas a red ni base de
// datos aquí: se validan las reglas, se elige la que casa y se describe qué hacer. El envío lo hace el adaptador
// del canal (hoy GHL; el mismo motor sirve para el envío directo de Meta si se conecta más adelante).
//
// Reglas de seguridad:
//   · Nunca se escribe en frío: toda acción se comprueba contra la ventana de 24 h y la etiqueta `no-contactar`.
//   · Una espera dura entre 1 y 23 h y el seguimiento cae siempre dentro de la ventana de 24 h del último entrante.
//   · Los mensajes son texto plano del equipo, no generados por el modelo; no tocan ventas, cobros ni comisiones.

import { normalizarPublicacion } from './origen'
import { MAX_SEGUIMIENTO_MIN, MIN_SEGUIMIENTO_MIN } from './seguimientos'

export const MAX_NOMBRE = 120
export const MAX_PALABRAS = 30
export const MAX_PALABRA = 60
export const MAX_ACCIONES = 12
export const MAX_TEXTO_MENSAJE = 1000
export const MAX_ETIQUETAS_ACCION = 5
export const MAX_AUTOMATIZACIONES_POR_TENANT = 50

export const CANALES_AUTOMATIZACION = ['instagram', 'facebook', 'whatsapp', 'tiktok', 'sms', 'email', 'chat'] as const
export type CanalAutomatizacion = (typeof CANALES_AUTOMATIZACION)[number]

export const ESTADOS_ACCION = ['abierta', 'pendiente', 'resuelta'] as const
export type EstadoAccion = (typeof ESTADOS_ACCION)[number]

export type ModoCoincidencia = 'contiene' | 'exacta'

export type DisparadorAutomatizacion =
  | { tipo: 'palabra_clave'; palabras: string[]; coincidencia: ModoCoincidencia; canales: string[] }
  | { tipo: 'origen'; origen: 'comentario' | 'seguidor' | 'privado'; publicacion: string | null; canales: string[] }
  | { tipo: 'primer_mensaje'; canales: string[] }

export type AccionAutomatizacion =
  | { tipo: 'enviar_mensaje'; texto: string }
  | { tipo: 'etiquetar'; etiquetas: string[] }
  | { tipo: 'pasar_a_ia'; modo: 'borrador' | 'autonomo' }
  | { tipo: 'pausar_ia'; asignar: boolean }
  | { tipo: 'cambiar_estado'; estado: EstadoAccion }
  | { tipo: 'esperar'; horas: number; minutos: number; solo_si_sin_respuesta: boolean }

export type AutomatizacionEntrada = {
  nombre: string
  activa: boolean
  prioridad: number
  disparador: DisparadorAutomatizacion
  acciones: AccionAutomatizacion[]
}

export type AutomatizacionGuardada = AutomatizacionEntrada & {
  id: string
  creadoEn?: string
}

export type ResultadoLectura = { ok: true; valor: AutomatizacionEntrada } | { ok: false; error: string }

type Json = Record<string, unknown>
const esObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** Normaliza para comparar: minúsculas, sin tildes, espacios simples. */
export function normalizarTexto(valor: string): string {
  return valor
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function leerCanales(v: unknown): { ok: true; canales: string[] } | { ok: false; error: string } {
  if (v === undefined || v === null) return { ok: true, canales: [] }
  if (!Array.isArray(v)) return { ok: false, error: 'Los canales deben ser una lista' }
  const salida: string[] = []
  for (const c of v) {
    const t = texto(c).toLowerCase()
    if (!(CANALES_AUTOMATIZACION as readonly string[]).includes(t))
      return { ok: false, error: `Canal no válido: ${t || '(vacío)'}` }
    if (!salida.includes(t)) salida.push(t)
  }
  return { ok: true, canales: salida }
}

function leerPalabras(v: unknown): { ok: true; palabras: string[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length === 0) return { ok: false, error: 'Añade al menos una palabra clave' }
  if (v.length > MAX_PALABRAS) return { ok: false, error: `Máximo ${MAX_PALABRAS} palabras clave` }
  const salida: string[] = []
  const vistas = new Set<string>()
  for (const p of v) {
    const t = texto(p)
    if (!t) return { ok: false, error: 'Hay una palabra clave vacía' }
    if (t.length > MAX_PALABRA) return { ok: false, error: `Cada palabra clave admite hasta ${MAX_PALABRA} caracteres` }
    const clave = normalizarTexto(t)
    if (vistas.has(clave)) continue
    vistas.add(clave)
    salida.push(t)
  }
  return { ok: true, palabras: salida }
}

function leerDisparador(v: unknown): { ok: true; disparador: DisparadorAutomatizacion } | { ok: false; error: string } {
  if (!esObjeto(v)) return { ok: false, error: 'Falta el disparador' }
  const tipo = texto(v.tipo)
  const canales = leerCanales(v.canales)
  if (!canales.ok) return canales
  switch (tipo) {
    case 'palabra_clave': {
      const palabras = leerPalabras(v.palabras)
      if (!palabras.ok) return palabras
      const coincidencia: ModoCoincidencia = v.coincidencia === 'exacta' ? 'exacta' : 'contiene'
      return {
        ok: true,
        disparador: { tipo: 'palabra_clave', palabras: palabras.palabras, coincidencia, canales: canales.canales },
      }
    }
    case 'origen': {
      const origen = texto(v.origen).toLowerCase()
      if (origen !== 'comentario' && origen !== 'seguidor' && origen !== 'privado')
        return { ok: false, error: 'Origen no válido (comentario, seguidor o privado)' }
      const publicacion =
        v.publicacion == null || texto(v.publicacion) === '' ? null : normalizarPublicacion(v.publicacion)
      if (v.publicacion != null && texto(v.publicacion) !== '' && !publicacion)
        return { ok: false, error: 'La publicación no es un enlace https ni un texto válido' }
      return { ok: true, disparador: { tipo: 'origen', origen, publicacion, canales: canales.canales } }
    }
    case 'primer_mensaje':
      return { ok: true, disparador: { tipo: 'primer_mensaje', canales: canales.canales } }
    default:
      return { ok: false, error: 'Tipo de disparador no válido' }
  }
}

function leerEntero(v: unknown, min: number, max: number, porDefecto: number): number | null {
  if (v === undefined || v === null) return porDefecto
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) return null
  return v
}

function leerEtiquetas(v: unknown): { ok: true; etiquetas: string[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length === 0) return { ok: false, error: 'Añade al menos una etiqueta' }
  if (v.length > MAX_ETIQUETAS_ACCION)
    return { ok: false, error: `Máximo ${MAX_ETIQUETAS_ACCION} etiquetas por acción` }
  const salida: string[] = []
  for (const e of v) {
    if (typeof e !== 'string') return { ok: false, error: 'Etiqueta no válida' }
    const t = e.trim().toLowerCase()
    if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,29}$/u.test(t))
      return { ok: false, error: `Etiqueta no válida: ${t || '(vacía)'}` }
    if (!salida.includes(t)) salida.push(t)
  }
  return { ok: true, etiquetas: salida }
}

function leerAccion(v: unknown): { ok: true; accion: AccionAutomatizacion } | { ok: false; error: string } {
  if (!esObjeto(v)) return { ok: false, error: 'Acción no válida' }
  const tipo = texto(v.tipo)
  switch (tipo) {
    case 'enviar_mensaje': {
      const mensaje = texto(v.texto)
      if (!mensaje) return { ok: false, error: 'El mensaje está vacío' }
      if (mensaje.length > MAX_TEXTO_MENSAJE)
        return { ok: false, error: `El mensaje admite hasta ${MAX_TEXTO_MENSAJE} caracteres` }
      return { ok: true, accion: { tipo: 'enviar_mensaje', texto: mensaje } }
    }
    case 'etiquetar': {
      const etiquetas = leerEtiquetas(v.etiquetas)
      if (!etiquetas.ok) return etiquetas
      return { ok: true, accion: { tipo: 'etiquetar', etiquetas: etiquetas.etiquetas } }
    }
    case 'pasar_a_ia': {
      if (v.modo !== 'borrador' && v.modo !== 'autonomo')
        return { ok: false, error: 'Modo de IA no válido (borrador o autónomo)' }
      return { ok: true, accion: { tipo: 'pasar_a_ia', modo: v.modo } }
    }
    case 'pausar_ia':
      return { ok: true, accion: { tipo: 'pausar_ia', asignar: v.asignar === true } }
    case 'cambiar_estado': {
      const estado = texto(v.estado)
      if (!(ESTADOS_ACCION as readonly string[]).includes(estado))
        return { ok: false, error: 'Estado no válido (abierta, pendiente o resuelta)' }
      return { ok: true, accion: { tipo: 'cambiar_estado', estado: estado as EstadoAccion } }
    }
    case 'esperar': {
      const horas = leerEntero(v.horas, 0, 23, 0)
      const minutos = leerEntero(v.minutos, 0, 59, 0)
      if (horas === null || minutos === null)
        return { ok: false, error: 'La espera admite horas (0-23) y minutos (0-59) enteros' }
      const total = horas * 60 + minutos
      if (total < MIN_SEGUIMIENTO_MIN)
        return { ok: false, error: 'La espera debe ser de al menos 1 hora (el seguimiento se programa entre 1 y 23 h)' }
      if (total > MAX_SEGUIMIENTO_MIN)
        return { ok: false, error: 'La espera no puede superar 23 horas (la ventana de Meta se cierra a las 24 h)' }
      return {
        ok: true,
        accion: { tipo: 'esperar', horas, minutos, solo_si_sin_respuesta: v.solo_si_sin_respuesta !== false },
      }
    }
    default:
      return { ok: false, error: 'Tipo de acción no válido' }
  }
}

/** Valida y normaliza una automatización tal y como llega del panel o de la BD. */
export function leerAutomatizacion(entrada: unknown): ResultadoLectura {
  if (!esObjeto(entrada)) return { ok: false, error: 'Automatización no válida' }
  const nombre = texto(entrada.nombre)
  if (!nombre) return { ok: false, error: 'Falta el nombre' }
  if (nombre.length > MAX_NOMBRE) return { ok: false, error: `El nombre admite hasta ${MAX_NOMBRE} caracteres` }
  const prioridad = leerEntero(entrada.prioridad, 0, 1000, 100)
  if (prioridad === null) return { ok: false, error: 'La prioridad debe ser un entero entre 0 y 1000' }
  const disparador = leerDisparador(entrada.disparador)
  if (!disparador.ok) return disparador
  if (!Array.isArray(entrada.acciones) || entrada.acciones.length === 0)
    return { ok: false, error: 'Añade al menos una acción' }
  if (entrada.acciones.length > MAX_ACCIONES)
    return { ok: false, error: `Máximo ${MAX_ACCIONES} acciones por automatización` }
  const acciones: AccionAutomatizacion[] = []
  let esperas = 0
  for (const a of entrada.acciones) {
    const leida = leerAccion(a)
    if (!leida.ok) return leida
    if (leida.accion.tipo === 'esperar') {
      esperas++
      if (esperas > 1) return { ok: false, error: 'Solo se permite una espera por automatización' }
    }
    acciones.push(leida.accion)
  }
  return {
    ok: true,
    valor: {
      nombre,
      activa: entrada.activa !== false,
      prioridad,
      disparador: disparador.disparador,
      acciones,
    },
  }
}

/** ¿Esta regla responde o toma el control del mensaje? Si solo etiqueta o cambia el modo, la IA puede seguir. */
export function automatizacionManejaMensaje(aut: Pick<AutomatizacionEntrada, 'acciones'>): boolean {
  return aut.acciones.some((a) => a.tipo === 'enviar_mensaje' || a.tipo === 'pausar_ia')
}

export type ContextoDisparador = {
  texto: string
  canal: string
  origen: string | null
  publicacion: string | null
  esPrimerMensaje: boolean
}

export function palabraCoincide(
  textoLead: string,
  palabras: readonly string[],
  coincidencia: ModoCoincidencia
): boolean {
  const t = normalizarTexto(textoLead)
  if (!t) return false
  for (const p of palabras) {
    const k = normalizarTexto(p)
    if (!k) continue
    if (coincidencia === 'exacta' ? t === k : t.includes(k)) return true
  }
  return false
}

function canalPermitido(canales: readonly string[], canal: string): boolean {
  return canales.length === 0 || canales.includes(canal.trim().toLowerCase())
}

export function disparadorCoincide(d: DisparadorAutomatizacion, ctx: ContextoDisparador): boolean {
  if (!canalPermitido(d.canales, ctx.canal)) return false
  switch (d.tipo) {
    case 'palabra_clave':
      return palabraCoincide(ctx.texto, d.palabras, d.coincidencia)
    case 'origen': {
      const origen = (ctx.origen ?? '').trim().toLowerCase()
      if (!origen || origen !== d.origen) return false
      if (!d.publicacion) return true
      return normalizarTexto(ctx.publicacion ?? '') === normalizarTexto(d.publicacion)
    }
    case 'primer_mensaje':
      return ctx.esPrimerMensaje
    default:
      return false
  }
}

/**
 * Elige la primera regla que casa. `automatizaciones` debe venir ordenada por prioridad (mayor primero) y, a
 * igualdad, por antigüedad; una sola regla actúa para no mandar dos mensajes por el mismo disparo.
 */
export function elegirAutomatizacion(
  automatizaciones: readonly AutomatizacionGuardada[],
  ctx: ContextoDisparador
): AutomatizacionGuardada | null {
  // Se ordena aquí también (sort estable) para que el resultado no dependa de cómo llegue la lista.
  const ordenadas = [...automatizaciones].sort((a, b) => b.prioridad - a.prioridad)
  for (const a of ordenadas) {
    if (!a.activa) continue
    if (disparadorCoincide(a.disparador, ctx)) return a
  }
  return null
}

export type VariablesMensaje = { nombre?: string | null; negocio?: string | null; enlaceAgenda?: string | null }

/** Nombre de pila a partir del nombre completo del contacto (sin inventar nada si no hay). */
export function nombreDePila(nombre: string | null | undefined): string {
  const t = (nombre ?? '').trim()
  if (!t) return ''
  return t.split(/\s+/)[0] ?? ''
}

/**
 * Sustituye `{{nombre}}`, `{{negocio}}` y `{{enlace_agenda}}`. Un dato ausente queda vacío y se limpia el espaciado:
 * nunca se escribe una etiqueta cruda al lead. Si el texto depende solo de un dato ausente, devuelve ''.
 */
export function renderizarMensaje(texto: string, vars: VariablesMensaje): string {
  const valor = (clave: string): string => {
    switch (clave.toLowerCase()) {
      case 'nombre':
        return (vars.nombre ?? '').trim()
      case 'negocio':
        return (vars.negocio ?? '').trim()
      case 'enlace_agenda': {
        const e = (vars.enlaceAgenda ?? '').trim()
        return /^https:\/\//i.test(e) ? e : ''
      }
      default:
        return ''
    }
  }
  return texto
    .replace(/\{\{\s*(nombre|negocio|enlace_agenda)\s*\}\}/gi, (_m, k: string) => valor(k))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Minutos totales de una acción de espera. */
export function minutosDeEspera(accion: Extract<AccionAutomatizacion, { tipo: 'esperar' }>): number {
  return accion.horas * 60 + accion.minutos
}
