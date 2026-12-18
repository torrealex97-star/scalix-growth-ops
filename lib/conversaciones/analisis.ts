// ANÁLISIS DIARIO DE CONVERSACIONES REALES (puro): interpreta lo que devuelve la IA, resume los resultados y los
// agrupa por setter y por canal. No depende de que el agente esté encendido: analiza cualquier conversación con
// mensajes del lead, sea atendida por una IA o por una persona.
//
// Un dato que no se pudo determinar se queda en `null` («sin dato»), nunca se inventa: `es_perfil = null` es duda y
// `agendo = null` es no comprobable.

export type AnalisisIa = {
  es_perfil: boolean | null
  motivo_perfil: string | null
  agendo: boolean | null
  motivo_agenda: string | null
  fase: string | null
  resumen: string | null
  recomendacion: string | null
}

const json = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null

const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

function booleano(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase()
    if (['true', 'si', 'sí', 'yes'].includes(t)) return true
    if (['false', 'no'].includes(t)) return false
  }
  return null
}

/** Lee la respuesta del modelo (JSON, admitiendo vallas de código) sin inventar campos que falten. */
export function interpretarAnalisisIa(entrada: string | null | undefined): AnalisisIa | null {
  if (typeof entrada !== 'string' || !entrada.trim()) return null
  let t = entrada
    .trim()
    .replace(/^```(json)?/i, '')
    .trim()
  t = t.replace(/```$/, '').trim()
  const s = t.indexOf('{')
  const e = t.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  let crudo: unknown
  try {
    crudo = JSON.parse(t.slice(s, e + 1))
  } catch {
    return null
  }
  const o = json(crudo)
  if (!o) return null
  const esPerfil = booleano(o.es_perfil)
  const agendo = booleano(o.agendo)
  // Si no trae ninguna de las dos claves, no es un análisis válido: mejor reintentar que guardar ruido.
  if (!('es_perfil' in o) && !('agendo' in o)) return null
  return {
    es_perfil: esPerfil,
    motivo_perfil: texto(o.motivo_perfil, 300),
    agendo,
    motivo_agenda: texto(o.motivo_agenda, 300),
    fase: texto(o.fase, 80),
    resumen: texto(o.resumen, 600),
    recomendacion: texto(o.recomendacion, 600),
  }
}

export type FilaResumenAnalisis = {
  conversation_id: string
  dia: string
  es_perfil: boolean | null
  agendo: boolean | null
  motivo_agenda: string | null
  canal: string | null
  setter: string | null
}

export type GrupoAnalisis = {
  nombre: string
  total: number
  perfiles: number
  agendan: number
}

export type ResumenAnalisis = {
  total: number
  perfilSi: number
  perfilNo: number
  perfilDuda: number
  agendan: number
  agendanPerfil: number
  noAgendanPerfil: number
  motivosAgenda: { motivo: string; n: number }[]
  motivosNoAgenda: { motivo: string; n: number }[]
  porSetter: GrupoAnalisis[]
  porCanal: GrupoAnalisis[]
}

function motivos(conteo: Map<string, number>): { motivo: string; n: number }[] {
  return [...conteo.entries()]
    .map(([motivo, n]) => ({ motivo, n }))
    .sort((a, b) => b.n - a.n || a.motivo.localeCompare(b.motivo))
    .slice(0, 8)
}

function agrupar(filas: readonly FilaResumenAnalisis[], clave: (f: FilaResumenAnalisis) => string): GrupoAnalisis[] {
  const grupos = new Map<string, GrupoAnalisis>()
  for (const f of filas) {
    const nombre = clave(f)
    const g = grupos.get(nombre) ?? { nombre, total: 0, perfiles: 0, agendan: 0 }
    g.total++
    if (f.es_perfil === true) g.perfiles++
    if (f.agendo === true) g.agendan++
    grupos.set(nombre, g)
  }
  return [...grupos.values()].sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre))
}

/**
 * Resumen del periodo por CONVERSACIÓN (si una conversación se analizó varios días, cuenta la última vez: las
 * filas llegan ordenadas de la más reciente a la más antigua). Así una misma persona no se cuenta dos veces.
 */
export function resumirAnalisis(filas: readonly FilaResumenAnalisis[]): ResumenAnalisis {
  const ultima = new Map<string, FilaResumenAnalisis>()
  for (const f of filas) {
    if (!ultima.has(f.conversation_id)) ultima.set(f.conversation_id, f)
  }
  const unicas = [...ultima.values()]
  const r: ResumenAnalisis = {
    total: unicas.length,
    perfilSi: 0,
    perfilNo: 0,
    perfilDuda: 0,
    agendan: 0,
    agendanPerfil: 0,
    noAgendanPerfil: 0,
    motivosAgenda: [],
    motivosNoAgenda: [],
    porSetter: [],
    porCanal: [],
  }
  const si = new Map<string, number>()
  const no = new Map<string, number>()
  for (const f of unicas) {
    if (f.es_perfil === true) r.perfilSi++
    else if (f.es_perfil === false) r.perfilNo++
    else r.perfilDuda++
    if (f.agendo === true) {
      r.agendan++
      if (f.es_perfil === true) r.agendanPerfil++
      if (f.motivo_agenda) si.set(f.motivo_agenda, (si.get(f.motivo_agenda) ?? 0) + 1)
    } else if (f.agendo === false) {
      if (f.es_perfil === true) r.noAgendanPerfil++
      if (f.motivo_agenda) no.set(f.motivo_agenda, (no.get(f.motivo_agenda) ?? 0) + 1)
    }
  }
  r.motivosAgenda = motivos(si)
  r.motivosNoAgenda = motivos(no)
  r.porSetter = agrupar(unicas, (f) => (f.setter?.trim() ? f.setter.trim() : 'Sin asignar'))
  r.porCanal = agrupar(unicas, (f) => (f.canal?.trim() ? f.canal.trim() : 'chat'))
  return r
}
