import type { SupabaseClient } from '@supabase/supabase-js'
import { ACTIVE_SALE_STATUSES, leadDate } from '@/lib/analytics'
import { MONEDA_BASE } from '@/lib/finance/fx'
import { getTenantConfig } from '@/lib/config'
import { EVENTOS_INTERNOS_LISTA, idEventoConversion, type EventoInterno, type Plataforma } from './catalogo'
import { emisorActivo, pasosApagados, soloCualificados } from './config'
import { resolverIdentidadContacto, type IdentidadContacto } from './contacto'
import { leerLeads } from './leads'
import { decidirAviso, leerVeredictos } from './perfil'
import { clicsDelDueno, resolverDuenos } from './propietario'
import { SIN_REGLAS, leerReglas, type ReglasEncaje } from './reglas'
import { despacharConversion, type ResultadoDespacho } from './despacho'
import type { EntradaConversion, ResultadoDestino, ValorConversion } from './tipos'
import { leerTodas } from '@/lib/supabase/paginate'

// BARRIDO DE CONVERSIONES: busca los hechos del negocio que aún no se han enviado y los manda por el despachador.
//
// POR QUÉ UN BARRIDO y no un disparo dentro de cada flujo: los flujos de cobro, citas y formularios son
// código de dinero y de ingesta con muchas rutas de entrada (webhooks, importaciones, altas manuales). Engancharse
// a cada una multiplica el riesgo de duplicar o de romper un cobro. El barrido lee el estado ya confirmado y es
// idempotente (`conversion_envios`), así que se puede repetir sin consecuencias. Coste: los eventos salen con
// hasta un día de retraso (Meta y TikTok admiten 7), a cambio de no tocar ningún flujo de dinero.
//
// A QUIÉN: solo a la plataforma del anuncio que trajo a la persona (./propietario.ts). A nadie si no vino de un anuncio.
//
// UNA VEZ POR PERSONA: lead, agenda y asistencia llevan como clave el contacto. Quien rellena dos veces el formulario o
// cambia su cita sigue siendo una persona. La venta va por su primer cobro: una segunda compra sí es otra venta.
//
// FUENTES (solo las que tienen un dato fiable):
//   lead         quien deja sus datos en cualquier formulario conectado (./leads.ts) o contacto del CRM sin formulario
//   lead_cualificado  el mismo, si la persona encaja (respuestas guardadas en la ficha: ./perfil.ts)
//   agenda       cita creada y no cancelada
//   asistencia   cita con status «show» (marcada por el closer)
//   venta        PRIMER cobro confirmado de una venta activa; valor = lo cobrado (bruto) en moneda base
// SIN FUENTE (no se inventa): oferta (el closer casi nunca la marca; suponerla enviaría avisos falsos).

export const VENTANA_DIAS = 7
export const MAX_INTENTOS = 5
export const MAX_POR_PASADA = 120
const TIEMPO_MAX_MS = 45_000

/** Motivos de omisión que no cambian con el tiempo: se anotan para no volver a evaluarlos. El resto se reintenta. */
export const OMISIONES_DEFINITIVAS: ReadonlySet<string> = new Set(['mas_de_7_dias', 'consentimiento_denegado'])

export type Candidato = {
  evento: EventoInterno
  /** Contacto (lead, agenda, asistencia) o cobro (venta): lo que cuenta una sola vez. */
  clave: string
  contactId: string
  ocurrioEn: Date
  valor?: ValorConversion | null
  reservaAbierta?: boolean
  canonicalEventId?: string | null
}

export type RegistroEnvio = {
  evento: string
  clave: string
  plataforma: Plataforma
  destinoId: string
  estado: 'enviado' | 'fallido' | 'omitido'
  intentos: number
}

export const claveRegistro = (evento: string, clave: string) => `${evento}|${clave}`

/** Destinos (`plataforma:destinoId`) que ya no necesitan envío para este hecho. */
export function destinosCubiertos(
  registros: readonly RegistroEnvio[],
  c: Pick<Candidato, 'evento' | 'clave'>
): Set<string> {
  const hecho = new Set<string>()
  for (const r of registros) {
    if (r.evento !== c.evento || r.clave !== c.clave) continue
    if (r.estado === 'enviado' || r.estado === 'omitido' || r.intentos >= MAX_INTENTOS) {
      hecho.add(`${r.plataforma}:${r.destinoId}`)
    }
  }
  return hecho
}

/**
 * ¿Hay algo por hacer con este hecho? Sin ningún registro siempre; con registros, solo si hay algún fallo con
 * intentos de sobra. (Los destinos que aún no tienen fila se descubren al despachar.)
 */
export function necesitaEnvio(registros: readonly RegistroEnvio[], c: Pick<Candidato, 'evento' | 'clave'>): boolean {
  const propios = registros.filter((r) => r.evento === c.evento && r.clave === c.clave)
  if (propios.length === 0) return true
  return propios.some((r) => r.estado === 'fallido' && r.intentos < MAX_INTENTOS)
}

export type RegistroNuevo = {
  evento: EventoInterno
  clave: string
  plataforma: Plataforma
  destinoId: string
  estado: 'enviado' | 'fallido' | 'omitido'
  motivo: string | null
  intentos: number
}

/** Traduce los resultados del despachador a las filas que hay que guardar (las omisiones transitorias no se guardan). */
export function registrosDeResultados(
  c: Pick<Candidato, 'evento' | 'clave'>,
  resultados: readonly ResultadoDestino[],
  previos: readonly RegistroEnvio[]
): RegistroNuevo[] {
  const salida: RegistroNuevo[] = []
  for (const r of resultados) {
    const destinoId = r.destinoId ?? ''
    const previo = previos.find(
      (p) => p.evento === c.evento && p.clave === c.clave && p.plataforma === r.plataforma && p.destinoId === destinoId
    )
    const base = { evento: c.evento, clave: c.clave, plataforma: r.plataforma, destinoId }
    if (r.estado === 'enviado')
      salida.push({ ...base, estado: 'enviado', motivo: null, intentos: (previo?.intentos ?? 0) + 1 })
    else if (r.estado === 'fallido')
      salida.push({ ...base, estado: 'fallido', motivo: r.error.slice(0, 300), intentos: (previo?.intentos ?? 0) + 1 })
    else if (OMISIONES_DEFINITIVAS.has(r.motivo))
      salida.push({ ...base, estado: 'omitido', motivo: r.motivo, intentos: (previo?.intentos ?? 0) + 1 })
  }
  return salida
}

// ───────────────────────── lectura de candidatos (servidor) ─────────────────────────

const ES_PRUEBA = /^x{3,}$/i

export async function leerCandidatos(
  sb: SupabaseClient,
  tenantId: string,
  desde: Date,
  reglas: ReglasEncaje = SIN_REGLAS
): Promise<{ candidatos: Candidato[]; huecos: string[]; repetidos?: number }> {
  const huecos: string[] = []
  const candidatos: Candidato[] = []
  // Las fuentes se leen de antigua a reciente: se queda la primera vez de cada persona.
  const vistos = new Set<string>()
  let repetidos = 0
  const anotar = (c: Candidato) => {
    const k = claveRegistro(c.evento, c.clave)
    if (!vistos.has(k)) candidatos.push(c)
    else if (c.evento !== 'lead') repetidos += 1
    vistos.add(k)
  }
  const desdeIso = desde.toISOString()

  const { leads, error: errorLeads } = await leerLeads(sb, tenantId, desde)
  if (errorLeads) huecos.push(`lead: ${errorLeads}`)
  for (const l of leads) {
    if (reglas.fuera.includes(l.form)) continue
    // El mismo hecho puede salir como «lead» o como «lead cualificado»: lo deciden los ajustes, no esta lectura.
    for (const evento of ['lead', 'lead_cualificado'] as const)
      anotar({
        evento,
        clave: l.contactId,
        contactId: l.contactId,
        ocurrioEn: l.en,
        canonicalEventId: l.canonicalEventId,
      })
  }
  // El CRM es la fuente de verdad: un contacto del periodo que no dejó formulario ni reserva también es un lead.
  // Si falló la lectura anterior no se inventan leads por contacto (podría duplicar los que sí existen).
  if (!errorLeads) {
    const contactos = await leerTodas(() =>
      sb
        .from('contacts')
        .select('id, created_at, first_seen_at, first_contact_at')
        .eq('tenant_id', tenantId)
        .or(`created_at.gte.${desdeIso},first_seen_at.gte.${desdeIso},first_contact_at.gte.${desdeIso}`)
        .order('id')
    )
    if (contactos.error) huecos.push(`contactos (leads): ${contactos.error.message}`)
    const conLead = new Set(leads.map((l) => l.contactId))
    for (const c of contactos.data ?? []) {
      const contactId = String(c.id)
      if (conLead.has(contactId)) continue
      const en = new Date(leadDate(c))
      if (!Number.isFinite(en.getTime())) continue
      for (const evento of ['lead', 'lead_cualificado'] as const)
        anotar({ evento, clave: contactId, contactId, ocurrioEn: en, canonicalEventId: null })
    }
  }

  // agenda y asistencia: citas
  const citas = await leerTodas(() =>
    sb
      .from('appointments')
      .select('id, contact_id, status, created_at, appointment_datetime, utm_source')
      .eq('tenant_id', tenantId)
      .not('contact_id', 'is', null)
      .or(`created_at.gte.${desdeIso},appointment_datetime.gte.${desdeIso}`)
      .order('created_at', { ascending: true })
      .order('id')
  )
  if (citas.error) huecos.push(`citas: ${citas.error.message}`)
  const ahora = Date.now()
  for (const r of citas.data ?? []) {
    if (ES_PRUEBA.test(String(r.utm_source ?? '').trim())) continue
    const estado = String(r.status ?? '')
    const persona = String(r.contact_id)
    const creada = new Date(String(r.created_at))
    if (['scheduled', 'confirmed', 'show', 'no_show'].includes(estado) && creada >= desde) {
      anotar({ evento: 'agenda', clave: persona, contactId: persona, ocurrioEn: creada })
    }
    const cuando = new Date(String(r.appointment_datetime))
    if (estado === 'show' && cuando >= desde && cuando.getTime() <= ahora) {
      anotar({ evento: 'asistencia', clave: persona, contactId: persona, ocurrioEn: cuando })
    }
  }

  // venta: primer cobro confirmado de cada venta activa
  const cobros = await sb
    .from('collections')
    .select('id, sale_id, collected_at, gross_amount')
    .eq('tenant_id', tenantId)
    .eq('is_confirmed', true)
    .eq('status', 'collected')
    .not('sale_id', 'is', null)
    .gte('collected_at', desdeIso)
    .order('collected_at', { ascending: true })
    .limit(500)
  if (cobros.error) huecos.push(`cobros: ${cobros.error.message}`)
  const ventaIds = [...new Set((cobros.data ?? []).map((c) => String(c.sale_id)))]
  if (ventaIds.length) {
    const [ventas, todos] = await Promise.all([
      sb
        .from('sales')
        .select('id, contact_id, status, reservation_completed_at, payment_plans(method)')
        .eq('tenant_id', tenantId)
        .in('id', ventaIds),
      leerTodas(() =>
        sb
          .from('collections')
          .select('id, sale_id, collected_at')
          .eq('tenant_id', tenantId)
          .eq('is_confirmed', true)
          .eq('status', 'collected')
          .in('sale_id', ventaIds)
          .order('collected_at', { ascending: true })
          .order('id')
      ),
    ])
    if (ventas.error || todos.error) {
      huecos.push(`ventas: ${ventas.error?.message ?? todos.error?.message}`)
    } else {
      const primero = new Map<string, string>()
      for (const t of todos.data ?? [])
        if (!primero.has(String(t.sale_id))) primero.set(String(t.sale_id), String(t.id))
      const porVenta = new Map((ventas.data ?? []).map((v) => [String(v.id), v]))
      for (const c of cobros.data ?? []) {
        const v = porVenta.get(String(c.sale_id))
        if (!v || !v.contact_id) continue
        if (primero.get(String(c.sale_id)) !== String(c.id)) continue // solo el primer cobro
        if (!ACTIVE_SALE_STATUSES.includes(String(v.status ?? ''))) continue
        const plan = v.payment_plans as { method?: string } | { method?: string }[] | null
        const metodo = Array.isArray(plan) ? plan[0]?.method : plan?.method
        const importe = Number(c.gross_amount)
        anotar({
          evento: 'venta',
          clave: String(c.id),
          contactId: String(v.contact_id),
          ocurrioEn: new Date(String(c.collected_at)),
          // `collections` no guarda moneda: todo lo que se registra ahí está en moneda base (MONEY.md §3).
          valor: Number.isFinite(importe) ? { importe, moneda: MONEDA_BASE.toUpperCase() } : null,
          reservaAbierta: metodo === 'reserva' && !v.reservation_completed_at,
        })
      }
    }
  }
  return { candidatos, huecos, repetidos }
}

/** Contactos de prueba (utm xxxxx): nunca se envían a las plataformas. */
export async function contactosDePrueba(sb: SupabaseClient, tenantId: string, ids: string[]): Promise<Set<string>> {
  const prueba = new Set<string>()
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await leerTodas(() =>
      sb
        .from('contact_attributions')
        .select('contact_id, utm_source, last_utm_source, first_utm_source')
        .eq('tenant_id', tenantId)
        .in('contact_id', ids.slice(i, i + 150))
        .order('id')
    )
    for (const a of data ?? []) {
      const fuentes = [a.utm_source, a.last_utm_source, a.first_utm_source].map((x) => String(x ?? '').trim())
      if (fuentes.some((f) => ES_PRUEBA.test(f))) prueba.add(String(a.contact_id))
    }
  }
  return prueba
}

/** Lo ya intentado con estos hechos, sin límite de fecha: un aviso enviado hace un año tampoco se repite. */
export async function leerRegistros(
  sb: SupabaseClient,
  tenantId: string,
  claves: readonly string[]
): Promise<(RegistroEnvio & { motivo: string | null })[] | string> {
  const unicas = [...new Set(claves)]
  const salida: (RegistroEnvio & { motivo: string | null })[] = []
  for (let i = 0; i < unicas.length; i += 150) {
    const { data, error } = await leerTodas(() =>
      sb
        .from('conversion_envios')
        .select('evento, clave, plataforma, destino_id, estado, intentos, motivo')
        .eq('tenant_id', tenantId)
        .in('evento', [...EVENTOS_INTERNOS_LISTA])
        .in('clave', unicas.slice(i, i + 150))
        .order('id')
    )
    if (error) return error.message
    for (const f of data ?? [])
      salida.push({
        evento: String(f.evento),
        clave: String(f.clave),
        plataforma: f.plataforma as Plataforma,
        destinoId: String(f.destino_id ?? ''),
        estado: f.estado as RegistroEnvio['estado'],
        intentos: Number(f.intentos) || 1,
        motivo: (f.motivo as string | null) ?? null,
      })
  }
  return salida
}

const conValor = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as Partial<T>

// ───────────────────────── ejecución ─────────────────────────

export type ResumenBarrido = {
  activo: boolean
  leidos: number
  pendientes: number
  procesados: number
  enviados: number
  fallidos: number
  omitidos: Record<string, number>
  huecos: string[]
  /** Hechos sin fuente fiable, para que nadie crea que se están enviando. */
  sinFuente: EventoInterno[]
}

type DepsBarrido = {
  sb: SupabaseClient
  tenantId: string
  ahora?: Date
  leerCfg?: (tenantId: string) => Promise<Record<string, string>>
  leer?: typeof leerCandidatos
  pruebas?: typeof contactosDePrueba
  veredictos?: typeof leerVeredictos
  duenos?: typeof resolverDuenos
  identidad?: (sb: SupabaseClient, tenantId: string, contactId: string) => Promise<IdentidadContacto>
  despachar?: (a: Parameters<typeof despacharConversion>[0]) => Promise<ResultadoDespacho>
  limite?: number
  tiempoMaxMs?: number
}

export async function ejecutarBarrido(d: DepsBarrido): Promise<ResumenBarrido> {
  const ahora = d.ahora ?? new Date()
  const resumen: ResumenBarrido = {
    activo: false,
    leidos: 0,
    pendientes: 0,
    procesados: 0,
    enviados: 0,
    fallidos: 0,
    omitidos: {},
    huecos: [],
    sinFuente: ['oferta'],
  }
  const cfg = await (d.leerCfg ?? getTenantConfig)(d.tenantId)
  if (!emisorActivo(cfg)) return resumen
  resumen.activo = true

  const reglas = leerReglas(cfg.CONVERSIONES_REGLAS)
  const desde = new Date(ahora.getTime() - VENTANA_DIAS * 86_400_000)
  const { candidatos, huecos } = await (d.leer ?? leerCandidatos)(d.sb, d.tenantId, desde, reglas)
  resumen.huecos.push(...huecos)
  resumen.leidos = candidatos.length
  if (!candidatos.length) return resumen

  const registros = await leerRegistros(
    d.sb,
    d.tenantId,
    candidatos.map((c) => c.clave)
  )
  if (typeof registros === 'string') {
    // Sin el registro no se sabe qué ya se envió: parar es lo único que no duplica.
    resumen.huecos.push(`No se pudo leer conversion_envios (se detiene el barrido): ${registros}`)
    return resumen
  }
  const indice = new Map<string, RegistroEnvio[]>()
  for (const r of registros) {
    const k = claveRegistro(r.evento, r.clave)
    indice.set(k, [...(indice.get(k) ?? []), r])
  }

  const sinEnviar = candidatos.filter((c) => necesitaEnvio(indice.get(claveRegistro(c.evento, c.clave)) ?? [], c))
  // De quién se avisa. Se decide ANTES del límite por pasada: quien no encaja no gasta turno. No se anota en el
  // registro porque puede cambiar (el closer la marca mañana o se cambia el ajuste).
  const ajustes = { soloCualificados: soloCualificados(cfg), apagados: new Set(pasosApagados(cfg)) }
  const [veredictos, duenos, prueba] = await Promise.all([
    (d.veredictos ?? leerVeredictos)(
      d.sb,
      d.tenantId,
      [...new Set(sinEnviar.filter((c) => c.evento !== 'venta').map((c) => c.contactId))],
      reglas
    ),
    (d.duenos ?? resolverDuenos)(
      d.sb,
      d.tenantId,
      sinEnviar.map((c) => ({ id: claveRegistro(c.evento, c.clave), contactId: c.contactId, ocurrioEn: c.ocurrioEn }))
    ),
    (d.pruebas ?? contactosDePrueba)(d.sb, d.tenantId, [...new Set(sinEnviar.map((c) => c.contactId))]),
  ])
  if (!veredictos)
    resumen.huecos.push('No se pudo leer quién está cualificada: esos avisos esperan a la próxima pasada.')
  if (!duenos) {
    // Sin saber de quién es, enviarlo a todas es justo lo que no se puede hacer.
    resumen.huecos.push('No se pudo leer de qué anuncio vino cada persona: no se envía nada hasta la próxima pasada.')
    return resumen
  }
  const pendientes = sinEnviar.flatMap((c) => {
    const dueno = duenos.get(claveRegistro(c.evento, c.clave))
    const x = { veredicto: veredictos?.get(c.contactId) ?? null, dueno, prueba: prueba.has(c.contactId) }
    const aviso = decidirAviso(c.evento, x, ajustes)
    if ('a' in aviso) return [{ ...c, plataforma: aviso.a, dueno }]
    // El doble aviso lead / lead cualificado es interno: no es una persona que se haya quedado fuera.
    if (aviso.no !== 'solo_cualificados' && aviso.no !== 'paso_apagado')
      resumen.omitidos[aviso.no] = (resumen.omitidos[aviso.no] ?? 0) + 1
    return []
  })
  resumen.pendientes = pendientes.length

  const limite = d.limite ?? MAX_POR_PASADA
  const corte = Date.now() + (d.tiempoMaxMs ?? TIEMPO_MAX_MS)
  const cacheIdentidad = new Map<string, IdentidadContacto>()

  for (const c of pendientes.slice(0, limite)) {
    if (Date.now() > corte) {
      resumen.huecos.push('Tiempo agotado: el resto se envía en la próxima pasada.')
      break
    }
    let id = cacheIdentidad.get(c.contactId)
    if (!id) {
      id = await (d.identidad ?? resolverIdentidadContacto)(d.sb, d.tenantId, c.contactId)
      cacheIdentidad.set(c.contactId, id)
    }
    if (!id.ok) {
      resumen.huecos.push(`${c.evento} ${c.clave}: ${id.error}`)
      continue
    }
    const previos = indice.get(claveRegistro(c.evento, c.clave)) ?? []
    const entrada: EntradaConversion = {
      evento: c.evento,
      eventId: idEventoConversion(c.evento, c.clave),
      ocurrioEn: c.ocurrioEn,
      contacto: id.contacto,
      clics: { ...id.clics, ...conValor(c.dueno ? clicsDelDueno(c.dueno) : {}) },
      valor: c.valor ?? null,
    }
    const { resultados } = await (d.despachar ?? despacharConversion)({
      sb: d.sb,
      tenantId: d.tenantId,
      entrada,
      destinos: [c.plataforma],
      // El consentimiento no se registra en la web: la política de la subcuenta decide (docs/CONVERSIONES.md).
      consentimiento: 'desconocido',
      reservaAbierta: c.reservaAbierta,
      canonicalEventId: c.canonicalEventId ?? null,
      ahora,
      yaCubiertos: destinosCubiertos(previos, c),
    })
    resumen.procesados += 1
    for (const r of resultados) {
      if (r.estado === 'enviado') resumen.enviados += 1
      else if (r.estado === 'fallido') resumen.fallidos += 1
      else resumen.omitidos[r.motivo] = (resumen.omitidos[r.motivo] ?? 0) + 1
    }
    const nuevos = registrosDeResultados(c, resultados, previos)
    if (nuevos.length) {
      const { error: errUp } = await d.sb.from('conversion_envios').upsert(
        nuevos.map((n) => ({
          tenant_id: d.tenantId,
          evento: n.evento,
          clave: n.clave,
          plataforma: n.plataforma,
          destino_id: n.destinoId,
          estado: n.estado,
          motivo: n.motivo,
          intentos: n.intentos,
          ultimo_intento: new Date().toISOString(),
          enviado_en: n.estado === 'enviado' ? new Date().toISOString() : null,
        })),
        { onConflict: 'tenant_id,evento,clave,plataforma,destino_id' }
      )
      if (errUp) resumen.huecos.push(`No se pudo guardar el registro de ${c.evento} ${c.clave}: ${errUp.message}`)
    }
  }
  return resumen
}
