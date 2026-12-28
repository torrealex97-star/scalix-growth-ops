'use client'

import { useEffect, useMemo, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { createClient } from '@/lib/supabase/client'
import { ClipboardList, MessageSquareQuote } from 'lucide-react'
import { extraerRespuestas, tieneRespuestasEstructuradas } from '@/lib/metrics/respuestas-formulario'
import { labelFor, mapKey } from '@/lib/qualification'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { useTenantId } from '@/lib/tenant-context'

// Panel del dashboard: "Qué responde la gente".
// FUENTE DE VERDAD (2026-09-17): `appointments.raw_payload` — el mismo lugar del que lee el drawer
// de cada agenda, así que el panel cuenta EXACTAMENTE lo que la persona ve al abrir una ficha.
// Antes leía `contacts.qualification`, columna que está vacía en la práctica (0 de 559 citas), y el
// panel mostraba "Sin respuestas de formulario todavía" con datos reales delante.
//
//   - Calendly (473 de 559): Q&A estructurado en `invitee.questions_and_answers` → distribución
//     por pregunta y % sobre el total de agendas CON formulario (no sobre leads, que mezclaría
//     agendas sin formulario en el denominador).
//   - GHL (86): texto libre en `notes`/`description`, sin pares pregunta/respuesta. NO se parte
//     por líneas fingiendo estructura: se lista el texto tal cual, etiquetado.
//
// Las claves reconocidas (ingresos, motivo, compromiso…) se agrupan con las etiquetas del negocio
// vía `mapKey`; las preguntas desconocidas (el formulario cambia de redacción) se agrupan tal cual.

type Row = {
  id: string
  contactName: string | null
  contactId: string | null
  source: string | null
  payload: unknown
  qualification: { respuestas?: { q?: unknown; a?: unknown }[] } | null
}

type FilaCita = {
  id: string
  source: string | null
  raw_payload: unknown
  qualification: { respuestas?: { q?: unknown; a?: unknown }[] } | null
  contacts: { id: string; full_name: string | null } | { id: string; full_name: string | null }[] | null
}

// Respuestas normalizadas en `appointments.qualification` (webhook y reparaciones) o, para el
// histórico que solo tiene el volcado, extraídas de `raw_payload` con el mismo parser del drawer.
// La columna normalizada manda cuando trae respuestas porque puede incluir la fusión con Typeform.
function respuestasDeCita(fila: Pick<Row, 'qualification' | 'payload' | 'source'>) {
  const normalizadas = fila.qualification?.respuestas
  if (Array.isArray(normalizadas) && normalizadas.length > 0) {
    return normalizadas
      .filter((r) => r && typeof r.q === 'string' && typeof r.a === 'string' && r.a.trim())
      .map((r) => ({ pregunta: String(r.q), respuesta: String(r.a) }))
  }
  return extraerRespuestas(fila.payload, fila.source)
}

// Preguntas que se muestran como distribución (categóricas). "motivo" va aparte (texto libre).
const DISTRIBUCION_KEYS = ['situacion', 'ingresos', 'compromiso', 'inversion', 'confirma_asistencia', 'vio_vsl']

function normVal(v: string): string {
  const s = v.trim()
  if (!s) return '—'
  return s.length > 40 ? s.slice(0, 40) + '…' : s
}

export function QualificationInsights({
  desde = null,
  hasta = null,
  personId = null,
}: {
  /** Límites ISO del periodo activo de la página. Sin ellos se conserva «todo el histórico». */
  desde?: string | null
  hasta?: string | null
  personId?: string | null
} = {}) {
  const tenantId = useTenantId()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[]>([])

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      const supabase = createClient()
      // Solo las columnas que se consumen y SOLO las agendas del rango/filtro que rige la página.
      // Se pagina completo: un corte silencioso a 1.000 filas cambiaría el denominador de los %.
      const res = await fetchAllRows<FilaCita>(() => {
        let query = supabase
          .from('appointments')
          .select('id, source, raw_payload, qualification, contacts:contact_id ( id, full_name )')
          .eq('tenant_id', tenantId)
          .order('appointment_datetime', { ascending: false })
          .order('id', { ascending: false })
        if (desde) query = query.gte('appointment_datetime', desde)
        if (hasta) query = query.lte('appointment_datetime', hasta)
        if (personId) query = query.or(`closer_id.eq.${personId},setter_id.eq.${personId}`)
        return query
      })
      if (!mounted) return
      if (res.error || res.truncated) {
        setError(res.error ?? 'La lectura se cortó antes de terminar')
        setLoading(false)
        return
      }
      // El cliente Supabase no va tipado con `Database` (deuda documentada): la forma de la fila se
      // declara aquí y la relación `contacts` llega como objeto o como array según PostgREST.
      setRows(
        res.rows.map((r) => {
          const contacto = Array.isArray(r.contacts) ? (r.contacts[0] ?? null) : r.contacts
          return {
            id: String(r.id),
            contactName: contacto?.full_name ?? null,
            contactId: contacto?.id ?? null,
            source: r.source ?? null,
            payload: r.raw_payload,
            qualification: r.qualification ?? null,
          }
        })
      )
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
  }, [tenantId, desde, hasta, personId])

  // Agregación: distribución por pregunta (pares pregunta/respuesta) + lista de textos libres (GHL).
  const { distribuciones, motivosLibres, conFormulario, estructuradas, total } = useMemo(() => {
    const distribuciones: { key: string; label: string; bars: { label: string; count: number }[]; total: number }[] = []
    const motivosLibres: { name: string; text: string }[] = []
    let conFormulario = 0
    let estructuradas = 0

    for (const r of rows) {
      const respuestas = respuestasDeCita(r)
      if (respuestas.length === 0) continue
      conFormulario++
      const estructurada = tieneRespuestasEstructuradas(respuestas)
      if (estructurada) estructuradas++

      for (const { pregunta, respuesta } of respuestas) {
        if (!respuesta.trim()) continue
        const key = mapKey(pregunta)
        if (key === 'motivo') {
          if (motivosLibres.length < 12) motivosLibres.push({ name: r.contactName || '—', text: respuesta.trim() })
          continue
        }
        if (key && DISTRIBUCION_KEYS.includes(key)) {
          let dist = distribuciones.find((d) => d.key === key)
          if (!dist) {
            dist = { key, label: labelFor(key), bars: [], total: 0 }
            distribuciones.push(dist)
            // Mantener el orden de DISTRIBUCION_KEYS
            distribuciones.sort(
              (a, b) => DISTRIBUCION_KEYS.indexOf(a.key as never) - DISTRIBUCION_KEYS.indexOf(b.key as never)
            )
          }
          const label = normVal(respuesta)
          const bar = dist.bars.find((b) => b.label === label)
          if (bar) bar.count++
          else dist.bars.push({ label, count: 1 })
          dist.total++
        }
        // Claves no categóricas (telefono, instagram, edad…) no se grafican: son identificadores.
      }
    }

    for (const d of distribuciones) {
      d.bars.sort((a, b) => b.count - a.count)
      // Si hay más de 6 opciones, el resto se agrupa en «Otros» para que los % sumen el 100% del total.
      if (d.bars.length > 6) {
        const resto = d.bars.slice(6)
        const count = resto.reduce((sum, b) => sum + b.count, 0)
        d.bars = [...d.bars.slice(0, 6), { label: `Otros (${resto.length} opciones)`, count }]
      }
    }
    return { distribuciones, motivosLibres, conFormulario, estructuradas, total: rows.length }
  }, [rows])

  const contextoPeriodo = desde || hasta || personId ? 'del periodo seleccionado' : 'del histórico completo'

  if (loading) return <Skeleton className="h-48 bg-muted" />

  if (error) {
    return (
      <div>
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold text-foreground">
          <ClipboardList className="w-4 h-4 text-muted-foreground" /> Qué responde la gente
        </h2>
        <div className="dashboard-card p-6 text-sm text-red-400">
          No se pudieron leer las respuestas ({error}).{' '}
          <button className="underline hover:text-red-300" onClick={() => window.location.reload()}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  if (conFormulario === 0) {
    return (
      <div>
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold text-foreground">
          <ClipboardList className="w-4 h-4 text-muted-foreground" /> Qué responde la gente
        </h2>
        <p className="text-muted-foreground text-xs mb-4">
          Respuestas del formulario de agendamiento (GHL, Calendly, Typeform) {contextoPeriodo}. {total} agendas en el
          alcance y ninguna con formulario.
        </p>
        <div className="dashboard-card p-8 text-center text-sm text-muted-foreground">
          Sin respuestas de formulario en este alcance.
        </div>
      </div>
    )
  }

  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0)

  return (
    <div>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold text-foreground">
        <ClipboardList className="w-4 h-4 text-muted-foreground" /> Qué responde la gente
      </h2>
      <p className="text-muted-foreground text-xs mb-4">
        Respuestas del formulario de agendamiento (GHL, Calendly, Typeform) {contextoPeriodo}. {conFormulario} de{' '}
        {total} citas registradas traen formulario ({pct(conFormulario, total)}%); aquí también cuentan las
        reprogramadas y las repetidas
        {estructuradas < conFormulario
          ? ` · ${estructuradas} estructuradas + ${conFormulario - estructuradas} texto libre`
          : ''}
        . Cada % es sobre las respuestas de esa pregunta dentro de este alcance.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {distribuciones.map((d) => (
          <div key={d.key} className="dashboard-card p-4">
            <h3 className="text-sm font-medium text-foreground mb-3">
              {d.label} <span className="text-muted-foreground text-xs">({d.total} respuestas)</span>
            </h3>
            <div className="space-y-2">
              {d.bars.map((b) => {
                const p = pct(b.count, d.total)
                return (
                  <div key={b.label}>
                    <div className="flex justify-between text-xs mb-0.5">
                      <span className="text-foreground truncate pr-2" title={b.label}>
                        {b.label}
                      </span>
                      <span className="text-muted-foreground shrink-0">
                        {b.count} · {p}%
                      </span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${p}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}

        {motivosLibres.length > 0 && (
          <div className="dashboard-card p-4 lg:col-span-2">
            <h3 className="text-sm font-medium text-foreground mb-3 flex items-center gap-2">
              <MessageSquareQuote className="w-4 h-4 text-muted-foreground" /> Últimos motivos (por qué quieren la
              llamada)
            </h3>
            <ul className="space-y-2.5">
              {motivosLibres.map((m, i) => (
                <li key={i} className="text-sm">
                  <span className="text-muted-foreground">{m.name}: </span>
                  <span className="text-foreground">&ldquo;{m.text}&rdquo;</span>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground text-xs mt-3">
              De {estructuradas} agendas con formulario estructurado y {conFormulario - estructuradas} con texto libre
              (GHL no da pares pregunta/respuesta).
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
