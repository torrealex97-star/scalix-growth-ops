// CONFIGURACIÓN DEL AGENTE DE SETTING POR SUBCUENTA (pura). Se guarda como JSON en `integration_settings`
// (clave `conversaciones_agente`, sin secretos) y se LEE siempre a través de `leerConfigAgente`, que nunca
// confía en lo guardado: un campo roto cae al valor seguro (apagado, sin enlace, topes bajos).

import { CONFIG_POR_DEFECTO, MAX_RETARDO_SEG, type ConfigAgente, type ModoIA } from './agente'
import {
  FASES_EJEMPLO,
  CANALES_GUION,
  MAX_EJEMPLO_AGENTE,
  MAX_EJEMPLO_LEAD,
  MAX_EJEMPLOS_POR_FASE,
  MAX_INFO_EMPRESA,
  MAX_INSTRUCCIONES_CANAL,
  motivoEjemploEnGuion,
  ORIGENES_GUION,
  type AjusteOrigen,
  type OrigenGuion,
  type AjusteCanal,
  type CanalGuion,
  type EjemploFase,
  type FaseEjemplo,
  MAX_INSTRUCCIONES,
  MAX_TEMA_PROHIBIDO,
  MAX_TEMAS_PROHIBIDOS,
  type GuionAgente,
  type Objecion,
  type PasoGuion,
} from './redactor'

export const CLAVE_CONFIG_AGENTE = 'conversaciones_agente'

export type ConfigCompleta = { config: ConfigAgente; guion: GuionAgente }

export const GUION_POR_DEFECTO: GuionAgente = {
  negocio: 'tu negocio',
  tono: 'cercano y profesional',
  pasos: [],
  objeciones: [],
  enlaceAgenda: null,
  hechosPermitidos: [],
  instrucciones: '',
  infoEmpresa: '',
  temasProhibidos: [],
  ejemplos: [],
  canales: {},
  origenes: {},
}

type Json = Record<string, unknown>
const esObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const cadena = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
const entero = (v: unknown, min: number, max: number, defecto: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : defecto

/** Solo https y sin credenciales: es lo único que el agente puede enviar como enlace. */
export function enlaceSeguro(v: unknown): string | null {
  const t = cadena(v, 500)
  if (!t) return null
  try {
    const u = new URL(t)
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null
  } catch {
    return null
  }
}

/** Retardo en segundos, entero y dentro del tope; el máximo nunca queda por debajo del mínimo. */
function leerRetardo(min: unknown, max: unknown): { retardoMinSeg: number; retardoMaxSeg: number } {
  const retardoMinSeg = entero(min, 0, MAX_RETARDO_SEG, 0)
  const retardoMaxSeg = Math.max(retardoMinSeg, entero(max, 0, MAX_RETARDO_SEG, 0))
  return { retardoMinSeg, retardoMaxSeg }
}

function leerHorario(v: unknown): ConfigAgente['horario'] {
  if (!esObjeto(v)) return null
  const desde = typeof v.desde === 'number' ? v.desde : NaN
  const hasta = typeof v.hasta === 'number' ? v.hasta : NaN
  const zona = cadena(v.zona, 60)
  if (!zona || !(desde >= 0 && desde <= 24) || !(hasta >= 0 && hasta <= 24) || desde === hasta) return null
  return { desde, hasta, zona }
}

function leerPasos(v: unknown): PasoGuion[] {
  if (!Array.isArray(v)) return []
  return v
    .slice(0, 12)
    .map((p): PasoGuion | null => {
      if (!esObjeto(p)) return null
      const clave = cadena(p.clave, 40)
      const objetivo = cadena(p.objetivo, 200)
      if (!clave || !objetivo || !/^[a-z0-9_]+$/.test(clave)) return null
      const pregunta = cadena(p.pregunta, 300)
      return { clave, objetivo, ...(pregunta ? { pregunta } : {}) }
    })
    .filter((p): p is PasoGuion => p !== null)
}

function leerObjeciones(v: unknown): Objecion[] {
  if (!Array.isArray(v)) return []
  return v
    .slice(0, 20)
    .map((o): Objecion | null => {
      if (!esObjeto(o)) return null
      const disparador = cadena(o.disparador, 120)
      const respuesta = cadena(o.respuesta, 400)
      return disparador && respuesta ? { disparador, respuesta } : null
    })
    .filter((o): o is Objecion => o !== null)
}

/** Temas prohibidos: recortados, sin vacíos ni repetidos (sin importar mayúsculas), con tope de cantidad y de largo. */
function leerTemasProhibidos(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const vistos = new Set<string>()
  const salida: string[] = []
  for (const x of v) {
    const t = cadena(x, MAX_TEMA_PROHIBIDO)
    if (!t || vistos.has(t.toLowerCase())) continue
    vistos.add(t.toLowerCase())
    salida.push(t)
    if (salida.length >= MAX_TEMAS_PROHIBIDOS) break
  }
  return salida
}

/** Ajustes por canal: solo canales conocidos, textos recortados, enlace https y sin entradas vacías. */
function leerCanales(v: unknown): Partial<Record<CanalGuion, AjusteCanal>> {
  if (!esObjeto(v)) return {}
  const salida: Partial<Record<CanalGuion, AjusteCanal>> = {}
  for (const canal of CANALES_GUION) {
    const x = v[canal]
    if (!esObjeto(x)) continue
    const negocio = cadena(x.negocio, 120)
    const enlaceAgenda = enlaceSeguro(x.enlaceAgenda)
    const tono = cadena(x.tono, 200)
    const instrucciones = cadena(x.instrucciones, MAX_INSTRUCCIONES_CANAL)
    if (negocio || enlaceAgenda || tono || instrucciones)
      salida[canal] = {
        ...(negocio ? { negocio } : {}),
        ...(enlaceAgenda ? { enlaceAgenda } : {}),
        ...(tono ? { tono } : {}),
        ...(instrucciones ? { instrucciones } : {}),
      }
  }
  return salida
}

/** Ajustes por origen (comentario / seguidor / privado): solo orígenes conocidos y sin entradas vacías. */
function leerOrigenes(v: unknown): Partial<Record<OrigenGuion, AjusteOrigen>> {
  if (!esObjeto(v)) return {}
  const salida: Partial<Record<OrigenGuion, AjusteOrigen>> = {}
  for (const origen of ORIGENES_GUION) {
    const x = v[origen]
    if (!esObjeto(x)) continue
    const tono = cadena(x.tono, 200)
    const instrucciones = cadena(x.instrucciones, MAX_INSTRUCCIONES_CANAL)
    if (tono || instrucciones)
      salida[origen] = { ...(tono ? { tono } : {}), ...(instrucciones ? { instrucciones } : {}) }
  }
  return salida
}

/**
 * Ejemplos por fase: fase conocida, textos recortados, hasta 3 por fase y SOLO los que no rompen una regla dura (un
 * ejemplo con precio o con un enlace ajeno enseñaría al modelo justo lo prohibido).
 */
function leerEjemplos(v: unknown, guion: GuionAgente): EjemploFase[] {
  if (!Array.isArray(v)) return []
  const porFase = new Map<FaseEjemplo, number>()
  const salida: EjemploFase[] = []
  for (const x of v) {
    if (!esObjeto(x)) continue
    const fase = FASES_EJEMPLO.find((f) => f === x.fase)
    const lead = cadena(x.lead, MAX_EJEMPLO_LEAD)
    const agente = cadena(x.agente, MAX_EJEMPLO_AGENTE)
    if (!fase || !lead || !agente) continue
    if ((porFase.get(fase) ?? 0) >= MAX_EJEMPLOS_POR_FASE) continue
    if (motivoEjemploEnGuion({ agente }, guion)) continue
    porFase.set(fase, (porFase.get(fase) ?? 0) + 1)
    salida.push({ fase, lead, agente })
  }
  // Orden estable por fase (el del embudo), para que el prompt y la pantalla coincidan.
  return salida.sort((a, b) => FASES_EJEMPLO.indexOf(a.fase) - FASES_EJEMPLO.indexOf(b.fase))
}

export function leerConfigAgente(guardado: unknown): ConfigCompleta {
  let j: unknown = guardado
  if (typeof guardado === 'string') {
    try {
      j = JSON.parse(guardado)
    } catch {
      j = null
    }
  }
  if (!esObjeto(j)) return { config: { ...CONFIG_POR_DEFECTO }, guion: { ...GUION_POR_DEFECTO } }
  const config: ConfigAgente = {
    // Solo un `true` explícito lo activa.
    activo: j.activo === true,
    permitirAutonomo: j.permitirAutonomo === true,
    maxSeguidosSinRespuesta: entero(j.maxSeguidosSinRespuesta, 1, 5, CONFIG_POR_DEFECTO.maxSeguidosSinRespuesta),
    maxEnviosDia: entero(j.maxEnviosDia, 1, 2000, CONFIG_POR_DEFECTO.maxEnviosDia),
    horario: leerHorario(j.horario),
    repartoAutomatico: j.repartoAutomatico === true,
    // Solo un valor conocido; cualquier otra cosa cae a `off` (nunca se enciende la IA por un dato roto).
    ...leerRetardo(j.retardoMinSeg, j.retardoMaxSeg),
    modoNuevas: j.modoNuevas === 'borrador' || j.modoNuevas === 'autonomo' ? j.modoNuevas : 'off',
  }
  const oferta = cadena(j.oferta, 300)
  const avatar = cadena(j.avatar, 300)
  const llamada = cadena(j.llamada, 200)
  const guion: GuionAgente = {
    negocio: cadena(j.negocio, 120) ?? GUION_POR_DEFECTO.negocio,
    tono: cadena(j.tono, 200) ?? GUION_POR_DEFECTO.tono,
    ...(oferta ? { oferta } : {}),
    ...(avatar ? { avatar } : {}),
    ...(llamada ? { llamada } : {}),
    pasos: leerPasos(j.pasos),
    objeciones: leerObjeciones(j.objeciones),
    enlaceAgenda: enlaceSeguro(j.enlaceAgenda),
    hechosPermitidos: Array.isArray(j.hechosPermitidos)
      ? j.hechosPermitidos
          .map((h) => cadena(h, 240))
          .filter((h): h is string => !!h)
          .slice(0, 20)
      : [],
    instrucciones: cadena(j.instrucciones, MAX_INSTRUCCIONES) ?? '',
    infoEmpresa: cadena(j.infoEmpresa, MAX_INFO_EMPRESA) ?? '',
    temasProhibidos: leerTemasProhibidos(j.temasProhibidos),
    ejemplos: [],
    canales: leerCanales(j.canales),
    origenes: leerOrigenes(j.origenes),
  }
  // Los ejemplos se leen al final: se validan contra el enlace y los temas prohibidos de ESTA misma configuración.
  guion.ejemplos = leerEjemplos(j.ejemplos, guion)
  return { config, guion }
}

/** Lo que se GUARDA a partir de lo que envía el panel: pasa por la misma lectura segura y se re-serializa. */
export function aGuardable(entrada: unknown): string {
  const { config, guion } = leerConfigAgente(entrada)
  return JSON.stringify({ ...config, ...guion })
}

// ─── Los 3 modos que ve la persona ───────────────────────────────────────────────────────────────────────────────
// Detrás hay tres interruptores (activo, permitirAutonomo, modoNuevas); la pantalla enseña UN selector con tres
// posiciones. Estas funciones son el único puente entre ambos: así ninguna combinación rara se puede guardar.

export type ModoAgente = ModoIA

/**
 * Modo que representa la configuración guardada. Lo que decide si la IA puede hablar sola es `permitirAutonomo`
 * (aunque `modoNuevas` sea otro, hay conversaciones ya puestas en autónomo): la pantalla nunca debe enseñar
 * «borrador» mientras la IA puede enviar sola, así que manda el permiso.
 */
export function modoDeConfig(c: ConfigAgente): ModoAgente {
  if (!c.activo) return 'off'
  return c.permitirAutonomo ? 'autonomo' : 'borrador'
}

/** Aplica un modo a la configuración sin tocar topes, horario ni reparto. */
export function configConModo(c: ConfigAgente, modo: ModoAgente): ConfigAgente {
  if (modo === 'off') return { ...c, activo: false, permitirAutonomo: false, modoNuevas: 'off' }
  if (modo === 'borrador') return { ...c, activo: true, permitirAutonomo: false, modoNuevas: 'borrador' }
  return { ...c, activo: true, permitirAutonomo: true, modoNuevas: 'autonomo' }
}

/** Modo con el que debe nacer una conversación nueva: solo cuenta si el agente está encendido. */
export function modoParaNuevas(c: ConfigAgente): ModoAgente {
  return c.activo ? c.modoNuevas : 'off'
}
