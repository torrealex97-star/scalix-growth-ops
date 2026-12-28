// EMBUDO DE SETTING (puro): del primer contacto a la agenda y la venta, día a día y por origen.
//
// Responde a «¿cuánta gente entra por mensajes directos, de dónde viene, cuántos siguen la conversación, a cuántos
// se les manda el enlace de agenda, cuántos agendan y cuántos compran?». No toca dinero: las ventas se cuentan con
// los MISMOS predicados canónicos que `calcularAgregados` (estado que cuenta y reserva abierta fuera, MONEY.md D8) y
// solo se cuentan, no se suman (los importes viven en Finanzas). Un hueco no es un cero: sin enlace de agenda
// configurado, «enlace enviado» es `null`, no 0.
//
// Dos vistas del mismo dato:
//   · SERIE DIARIA  → actividad por el día en que ocurrió (hora de Madrid).
//   · EMBUDO        → cohorte: las personas cuya conversación EMPEZÓ en el periodo y hasta dónde han llegado hoy.
// La unidad de la cohorte es la PERSONA (`contact_id`, o la propia conversación si no hay contacto vinculado): una
// persona con dos conversaciones no cuenta dos veces.

import { isCancelled, isRescheduled } from '@/lib/appointments/status'
import { businessEndOfDay, businessStartOfDay } from '@/lib/dates/business'
import { esReservaAbierta, VENTAS_QUE_CUENTAN } from '@/lib/metrics/agregados'
import { normalizarOrigen, normalizarPublicacion, ORIGENES, type Origen } from './origen'

export const ZONA_EMBUDO = 'Europe/Madrid'

export { ETIQUETA_ORIGEN, normalizarOrigen, ORIGENES, type Origen } from './origen'

export type FilaConversacionE = {
  id: string
  contact_id: string | null
  created_at: string
  /** Instagram, TikTok, chat de la web… */
  channel?: string | null
  /** Etiquetas de la conversación; «cualificada» (puesta en GHL o en la bandeja) marca ese paso. */
  labels?: string[] | null
  /** Persona asignada a la conversación en la bandeja (si existe). */
  assignee_id?: string | null
  assignee_name?: string | null
}
export type FilaMensajeE = { conversation_id: string; direction: string; author: string; sent_at: string }
/** Mensaje SALIENTE que contiene el enlace de agenda (lo filtra la consulta; aquí solo se cuenta). */
export type FilaEnlaceE = { conversation_id: string; sent_at: string }
export type FilaOrigenE = { conversation_id: string; tipo: unknown; publicacion?: unknown }
export type FilaCitaE = {
  contact_id: string | null
  created_at: string
  status: string | null
  /** Setter que tiene asignada la cita en el CRM (para el embudo por setter). */
  setter_id?: string | null
}
export type FilaVentaE = {
  contact_id: string | null
  sale_date: string | null
  status: string | null
  reservation_completed_at?: string | null
  payment_plan_method?: string | null
}

export type EntradaEmbudo = {
  conversaciones: readonly FilaConversacionE[]
  mensajes: readonly FilaMensajeE[]
  /** `null` = no hay enlace de agenda configurado: no se puede medir. */
  enlaces: readonly FilaEnlaceE[] | null
  origenes: readonly FilaOrigenE[]
  /** `null` = no se pudo leer: «sin datos», nunca 0. */
  citas: readonly FilaCitaE[] | null
  ventas: readonly FilaVentaE[] | null
  /** Periodo en días, contando hasta `ahora`. */
  dias: number
  ahora: Date
  /** Nombres legibles de setter por id (opcional; si falta se usa el id). */
  nombresSetter?: Record<string, string>
}

export type DiaEmbudo = {
  fecha: string
  iniciadas: number
  porOrigen: Record<Origen, number>
  /** Mensajes que escribieron los leads ese día. */
  mensajesLead: number
  /** Respuestas (IA y equipo) a mensajes de un lead; NO incluye aperturas nuestras. */
  respondidosIA: number
  respondidosEquipo: number
  /** Conversaciones distintas a las que se les mandó el enlace de agenda por PRIMERA vez ese día. `null` sin enlace. */
  enlaces: number | null
  /** Personas cuya primera cita (no cancelada) se creó ese día, después de su primer mensaje. `null` sin dato. */
  agendados: number | null
  /** Personas con su primera venta que cuenta ese día, después de su primer mensaje. `null` sin dato. */
  ventas: number | null
}

export type PasosEmbudo = {
  /** Personas cuya primera conversación empezó en el periodo. */
  iniciadas: number
  /** El lead escribió al menos un mensaje (en las aperturas nuestras: contestó). */
  leadEscribio: number
  /** Nosotros respondimos tras un mensaje suyo. */
  atendidas: number
  /** El lead escribió 2 o más mensajes: la conversación continúa. */
  continuaron: number
  /** Marcadas como cualificadas (etiqueta «cualificada»). */
  cualificadas: number
  conEnlace: number | null
  agendadas: number | null
  ventas: number | null
}

export type FilaOrigenEmbudo = { origen: Origen } & PasosEmbudo

export type FilaSetterEmbudo = {
  setterId: string | null
  nombre: string
  iniciadas: number
  conEnlace: number | null
  agendadas: number
  ventas: number
}

export type ResultadoEmbudo = {
  dias: DiaEmbudo[]
  embudo: PasosEmbudo
  porOrigen: FilaOrigenEmbudo[]
  porSetter: FilaSetterEmbudo[]
}

// ─── Utilidades ──────────────────────────────────────────────────────────────────────────────────────────────────

const formato = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA_EMBUDO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Día natural (AAAA-MM-DD) en hora de Madrid. `null` si la fecha no es válida. */
export function diaMadrid(iso: string | Date): string | null {
  const t = iso instanceof Date ? iso.getTime() : Date.parse(iso)
  return Number.isFinite(t) ? formato.format(new Date(t)) : null
}

const origenVacio = (): Record<Origen, number> => ({ privado: 0, comentario: 0, seguidor: 0, apertura: 0 })

function pasosVacios(conEnlace: boolean, conCitas: boolean, conVentas: boolean): PasosEmbudo {
  return {
    iniciadas: 0,
    leadEscribio: 0,
    atendidas: 0,
    continuaron: 0,
    cualificadas: 0,
    conEnlace: conEnlace ? 0 : null,
    agendadas: conCitas ? 0 : null,
    ventas: conVentas ? 0 : null,
  }
}

const esRespuesta = (m: FilaMensajeE) => m.direction === 'saliente' && (m.author === 'ia' || m.author === 'humano')

// ─── Cálculo ─────────────────────────────────────────────────────────────────────────────────────────────────────

export function calcularEmbudo(e: EntradaEmbudo): ResultadoEmbudo {
  const conEnlace = e.enlaces !== null
  const conCitas = e.citas !== null
  const conVentas = e.ventas !== null

  // Días del periodo (relleno con ceros: un día sin actividad es 0 real, no un hueco).
  const dias = new Map<string, DiaEmbudo>()
  for (let i = e.dias - 1; i >= 0; i--) {
    const f = diaMadrid(new Date(e.ahora.getTime() - i * 86_400_000))
    if (f && !dias.has(f))
      dias.set(f, {
        fecha: f,
        iniciadas: 0,
        porOrigen: origenVacio(),
        mensajesLead: 0,
        respondidosIA: 0,
        respondidosEquipo: 0,
        enlaces: conEnlace ? 0 : null,
        agendados: conCitas ? 0 : null,
        ventas: conVentas ? 0 : null,
      })
  }
  const primerDia = [...dias.keys()][0]
  const ultimoDia = [...dias.keys()].at(-1)

  const porConv = new Map<string, FilaMensajeE[]>()
  for (const m of e.mensajes) {
    const l = porConv.get(m.conversation_id)
    if (l) l.push(m)
    else porConv.set(m.conversation_id, [m])
  }
  for (const l of porConv.values()) l.sort((a, b) => a.sent_at.localeCompare(b.sent_at))
  const origenDeclarado = new Map<string, Origen>()
  for (const o of e.origenes) {
    const n = normalizarOrigen(o.tipo)
    if (n && !origenDeclarado.has(o.conversation_id)) origenDeclarado.set(o.conversation_id, n)
  }
  const enlacesPorConv = new Map<string, string>() // conversación → primer envío del enlace
  for (const x of e.enlaces ?? []) {
    const previo = enlacesPorConv.get(x.conversation_id)
    if (!previo || x.sent_at < previo) enlacesPorConv.set(x.conversation_id, x.sent_at)
  }

  // ── Serie diaria: actividad por el día en que ocurrió ──
  for (const m of e.mensajes) {
    const f = diaMadrid(m.sent_at)
    const d = f ? dias.get(f) : undefined
    if (!d) continue
    if (m.direction === 'entrante') d.mensajesLead++
  }
  for (const [, ms] of porConv) {
    let hayEntrante = false
    for (const m of ms) {
      if (m.direction === 'entrante') hayEntrante = true
      else if (hayEntrante && esRespuesta(m)) {
        const f = diaMadrid(m.sent_at)
        const d = f ? dias.get(f) : undefined
        if (d) m.author === 'ia' ? d.respondidosIA++ : d.respondidosEquipo++
      }
    }
  }
  if (conEnlace) {
    for (const t of enlacesPorConv.values()) {
      const f = diaMadrid(t)
      const d = f ? dias.get(f) : undefined
      if (d && d.enlaces !== null) d.enlaces++
    }
  }

  // ── Personas y cohorte ──
  type Persona = {
    clave: string
    contacto: string | null
    inicio: string // primer mensaje de cualquiera de sus conversaciones
    conversaciones: string[]
    origen: Origen
    setterId: string | null
    setterNombre: string | null
  }
  const personas = new Map<string, Persona>()
  const cualificadas = new Set(e.conversaciones.filter((c) => c.labels?.includes('cualificada')).map((c) => c.id))
  for (const c of e.conversaciones) {
    const ms = porConv.get(c.id) ?? []
    const primero = ms[0]
    // Una conversación anterior al periodo no «empieza» en su primer mensaje de la ventana: manda su nacimiento.
    const inicio = primero && Date.parse(primero.sent_at) < Date.parse(c.created_at) ? primero.sent_at : c.created_at
    const diaInicio = diaMadrid(inicio)
    // Solo cuentan como «iniciadas» las nacidas en el periodo; las demás solo aportan actividad a la serie diaria.
    if (!diaInicio || !primerDia || !ultimoDia || diaInicio < primerDia || diaInicio > ultimoDia) continue
    const origen: Origen = origenDeclarado.get(c.id) ?? (primero?.direction === 'saliente' ? 'apertura' : 'privado')
    const clave = c.contact_id ?? `conv:${c.id}`
    const previa = personas.get(clave)
    const setterId = c.assignee_id ?? null
    const setterNombre = c.assignee_name?.trim() || null
    if (!previa)
      personas.set(clave, {
        clave,
        contacto: c.contact_id,
        inicio,
        conversaciones: [c.id],
        origen,
        setterId,
        setterNombre,
      })
    else {
      previa.conversaciones.push(c.id)
      if (!previa.setterId && setterId) {
        previa.setterId = setterId
        previa.setterNombre = setterNombre
      }
      if (inicio < previa.inicio) {
        previa.inicio = inicio
        previa.origen = origen
      }
    }
  }

  // Serie: iniciadas por día y origen (una por persona, el día de su primer mensaje).
  for (const p of personas.values()) {
    const f = diaMadrid(p.inicio)
    const d = f ? dias.get(f) : undefined
    if (d) {
      d.iniciadas++
      d.porOrigen[p.origen]++
    }
  }

  // Primera cita y primera venta de cada contacto, DESPUÉS del primer mensaje de la persona.
  const primeraCita = new Map<string, string>()
  const setterDeCita = new Map<string, string | null>()
  const primeraVenta = new Map<string, string>()
  const inicioDeContacto = new Map<string, string>()
  for (const p of personas.values()) if (p.contacto) inicioDeContacto.set(p.contacto, p.inicio)
  for (const c of e.citas ?? []) {
    const ini = c.contact_id ? inicioDeContacto.get(c.contact_id) : undefined
    if (!ini || !c.contact_id || isCancelled(c.status) || isRescheduled(c.status) || c.created_at < ini) continue
    const previa = primeraCita.get(c.contact_id)
    if (!previa || c.created_at < previa) {
      primeraCita.set(c.contact_id, c.created_at)
      setterDeCita.set(c.contact_id, c.setter_id ?? null)
    }
  }
  for (const v of e.ventas ?? []) {
    const ini = v.contact_id ? inicioDeContacto.get(v.contact_id) : undefined
    if (!ini || !v.contact_id || !v.sale_date) continue
    // Mismo criterio que las métricas canónicas: estado que cuenta y reserva sin completar fuera (MONEY.md D8).
    if (!VENTAS_QUE_CUENTAN.has(v.status ?? '') || esReservaAbierta(v)) continue
    if (v.sale_date.slice(0, 10) < ini.slice(0, 10)) continue
    const previa = primeraVenta.get(v.contact_id)
    if (!previa || v.sale_date < previa) primeraVenta.set(v.contact_id, v.sale_date)
  }
  const sumar = (mapa: Map<string, string>, campo: 'agendados' | 'ventas') => {
    for (const t of mapa.values()) {
      const f = diaMadrid(t)
      const d = f ? dias.get(f) : undefined
      if (d && d[campo] !== null) d[campo] = (d[campo] as number) + 1
    }
  }
  if (conCitas) sumar(primeraCita, 'agendados')
  if (conVentas) sumar(primeraVenta, 'ventas')

  // ── Embudo por origen y total ──
  const filas = new Map<Origen, PasosEmbudo>(ORIGENES.map((o) => [o, pasosVacios(conEnlace, conCitas, conVentas)]))
  const setters = new Map<string, FilaSetterEmbudo>()
  for (const p of personas.values()) {
    const ms = p.conversaciones
      .flatMap((id) => porConv.get(id) ?? [])
      .sort((a, b) => a.sent_at.localeCompare(b.sent_at))
    const entrantes = ms.filter((m) => m.direction === 'entrante')
    const primerEntrante = entrantes[0]
    const atendida = !!primerEntrante && ms.some((m) => esRespuesta(m) && m.sent_at >= primerEntrante.sent_at)
    const f = filas.get(p.origen)!
    const tieneEnlace = p.conversaciones.some((id) => enlacesPorConv.has(id))
    const tieneCita = !!(p.contacto && primeraCita.has(p.contacto))
    const tieneVenta = !!(p.contacto && primeraVenta.has(p.contacto))
    f.iniciadas++
    if (entrantes.length >= 1) f.leadEscribio++
    if (atendida) f.atendidas++
    if (entrantes.length >= 2) f.continuaron++
    if (p.conversaciones.some((id) => cualificadas.has(id))) f.cualificadas++
    if (f.conEnlace !== null && tieneEnlace) f.conEnlace++
    if (f.agendadas !== null && tieneCita) f.agendadas++
    if (f.ventas !== null && tieneVenta) f.ventas++

    const setterCita = p.contacto ? (setterDeCita.get(p.contacto) ?? null) : null
    const setterId = setterCita ?? p.setterId
    const claveSetter = setterId ?? '__sin__'
    const filaSetter =
      setters.get(claveSetter) ??
      ({
        setterId,
        nombre: setterId ? (e.nombresSetter?.[setterId] ?? p.setterNombre ?? setterId) : 'Sin setter',
        iniciadas: 0,
        conEnlace: conEnlace ? 0 : null,
        agendadas: 0,
        ventas: 0,
      } satisfies FilaSetterEmbudo)
    filaSetter.iniciadas++
    if (tieneEnlace && filaSetter.conEnlace !== null) filaSetter.conEnlace++
    if (tieneCita) filaSetter.agendadas++
    if (tieneVenta) filaSetter.ventas++
    setters.set(claveSetter, filaSetter)
  }
  const total = pasosVacios(conEnlace, conCitas, conVentas)
  for (const f of filas.values()) {
    total.iniciadas += f.iniciadas
    total.leadEscribio += f.leadEscribio
    total.atendidas += f.atendidas
    total.continuaron += f.continuaron
    total.cualificadas += f.cualificadas
    if (total.conEnlace !== null && f.conEnlace !== null) total.conEnlace += f.conEnlace
    if (total.agendadas !== null && f.agendadas !== null) total.agendadas += f.agendadas
    if (total.ventas !== null && f.ventas !== null) total.ventas += f.ventas
  }

  return {
    dias: [...dias.values()],
    embudo: total,
    porOrigen: ORIGENES.map((origen) => ({ origen, ...(filas.get(origen) as PasosEmbudo) })),
    porSetter: [...setters.values()].sort(
      (a, b) => b.agendadas - a.agendadas || (b.conEnlace ?? 0) - (a.conEnlace ?? 0) || a.nombre.localeCompare(b.nombre)
    ),
  }
}

export type FilaCanalEmbudo = { canal: string; aperturas: number } & PasosEmbudo

/** El mismo embudo por canal. `aperturas`: conversaciones en las que escribimos nosotros primero. */
export function calcularPorCanal(e: EntradaEmbudo): FilaCanalEmbudo[] {
  const canales = [...new Set(e.conversaciones.map((c) => c.channel || 'otro'))]
  return canales
    .map((canal) => {
      const r = calcularEmbudo({
        ...e,
        conversaciones: e.conversaciones.filter((c) => (c.channel || 'otro') === canal),
      })
      return { canal, aperturas: r.porOrigen.find((o) => o.origen === 'apertura')?.iniciadas ?? 0, ...r.embudo }
    })
    .filter((f) => f.iniciadas > 0)
    .sort((a, b) => b.iniciadas - a.iniciadas || a.canal.localeCompare(b.canal))
}

/** Periodo pedido: los últimos `dias` hasta ahora, o de `desde` a `hasta` (AAAA-MM-DD, Madrid). Como mucho, un año. */
export function periodoEmbudo(
  p: { dias?: string | null; desde?: string | null; hasta?: string | null },
  ahora: Date
): { dias: number; desde: Date; hasta: Date } {
  const DIA = 86_400_000
  const inicio = p.desde ? businessStartOfDay(p.desde) : null
  if (!inicio) {
    const dias = Math.min(Math.max(Number(p.dias) || 7, 1), 90)
    return { dias, desde: new Date(ahora.getTime() - dias * DIA), hasta: ahora }
  }
  const fin = (p.hasta && businessEndOfDay(p.hasta)) || ahora
  const hasta = fin > ahora ? ahora : fin
  const dias = Math.min(Math.max(Math.round((hasta.getTime() - inicio.getTime()) / DIA + 0.5), 1), 366)
  return { dias, desde: new Date(Math.max(inicio.getTime(), hasta.getTime() - 366 * DIA)), hasta }
}

/** % de `parte` sobre `base`; `null` si la base es 0 o falta (un hueco no es un 0 %). */
export function proporcion(parte: number | null, base: number | null): number | null {
  if (parte === null || base === null || base <= 0) return null
  return (parte / base) * 100
}

// ─── Rendimiento por publicación ─────────────────────────────────────────────────────────────────────────────────

export const MAX_PUBLICACIONES = 15

export type FilaPublicacion = { publicacion: string } & PasosEmbudo

export type ResultadoPublicaciones = {
  /** Las que más conversaciones iniciaron (hasta `MAX_PUBLICACIONES`). */
  filas: FilaPublicacion[]
  /** Publicaciones distintas con conversaciones en el periodo (puede ser mayor que `filas.length`). */
  total: number
  /** Personas iniciadas en el periodo cuya conversación no declaró publicación. */
  sinPublicacion: number
}

/**
 * Embudo por publicación: la misma cohorte y los mismos predicados que `calcularEmbudo`, repartidos según la
 * publicación que declaró el workflow de GHL al nacer la conversación. Una persona cuenta en la publicación de su
 * conversación (si tuviera dos publicaciones distintas, cuenta en cada una: es la forma honesta de atribuir).
 */
export function calcularPorPublicacion(e: EntradaEmbudo): ResultadoPublicaciones {
  const publicacionDe = new Map<string, string>()
  for (const o of e.origenes) {
    const p = normalizarPublicacion(o.publicacion)
    if (p && !publicacionDe.has(o.conversation_id)) publicacionDe.set(o.conversation_id, p)
  }
  const grupos = new Map<string, Set<string>>()
  for (const [conv, pub] of publicacionDe) {
    const g = grupos.get(pub)
    if (g) g.add(conv)
    else grupos.set(pub, new Set([conv]))
  }
  const contactoDe = new Map(e.conversaciones.map((c) => [c.id, c.contact_id]))

  const filas: FilaPublicacion[] = []
  for (const [publicacion, convs] of grupos) {
    const contactos = new Set<string>()
    for (const id of convs) {
      const c = contactoDe.get(id)
      if (c) contactos.add(c)
    }
    const r = calcularEmbudo({
      ...e,
      conversaciones: e.conversaciones.filter((c) => convs.has(c.id)),
      mensajes: e.mensajes.filter((m) => convs.has(m.conversation_id)),
      enlaces: e.enlaces ? e.enlaces.filter((x) => convs.has(x.conversation_id)) : null,
      origenes: e.origenes.filter((o) => convs.has(o.conversation_id)),
      citas: e.citas ? e.citas.filter((c) => !!c.contact_id && contactos.has(c.contact_id)) : null,
      ventas: e.ventas ? e.ventas.filter((v) => !!v.contact_id && contactos.has(v.contact_id)) : null,
    })
    if (r.embudo.iniciadas > 0) filas.push({ publicacion, ...r.embudo })
  }
  filas.sort((a, b) => b.iniciadas - a.iniciadas || a.publicacion.localeCompare(b.publicacion))

  // Personas iniciadas en el periodo sin publicación declarada = total del embudo − las atribuidas.
  const global = calcularEmbudo(e).embudo.iniciadas
  const atribuidas = calcularEmbudo({
    ...e,
    conversaciones: e.conversaciones.filter((c) => publicacionDe.has(c.id)),
  }).embudo.iniciadas
  return {
    filas: filas.slice(0, MAX_PUBLICACIONES),
    total: filas.length,
    sinPublicacion: Math.max(0, global - atribuidas),
  }
}
