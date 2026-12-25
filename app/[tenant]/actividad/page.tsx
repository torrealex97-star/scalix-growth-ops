'use client'

// ACTIVIDAD DEL EQUIPO, para dirección: quién se ha movido esta semana y qué ha hecho cada persona. Se construye con
// hechos que ya existen (agendas, llamadas, ventas y notas). Es solo lectura.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Chips, FilaFicha, FilaVacia, Persona, Tabla, useFicha } from '@/components/cobros/tabla'
import { Aviso, BarraFila, PrimerPaso, Tarjeta } from '@/components/marketing/graficas'
import { STATUS_LABELS } from '@/lib/appointments/status'
import { createClient } from '@/lib/supabase/client'
import { useTenantId } from '@/lib/tenant-context'
import type { AppointmentStatus } from '@/lib/types/database'
import { tenantUsersQuery } from '@/lib/users'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils'

type Tipo = 'agenda' | 'llamada' | 'venta' | 'nota'
type Hecho = {
  id: string
  persona: string | null
  fecha: string
  /** Las ventas guardan el día, no la hora. */
  soloDia?: boolean
  tipo: Tipo
  que: string
  detalle: string
  contactId: string | null
  contacto: string
}
type Relacion = { full_name: string | null } | { full_name: string | null }[] | null

const TIPOS: { key: Tipo; label: string }[] = [
  { key: 'agenda', label: 'Agendas' },
  { key: 'llamada', label: 'Llamadas' },
  { key: 'venta', label: 'Ventas' },
  { key: 'nota', label: 'Notas' },
]
const SEMANA = 7 * 24 * 60 * 60 * 1000
const PAGINA = 30

const nombreDe = (c: Relacion) => (Array.isArray(c) ? c[0]?.full_name : c?.full_name) || 'Sin nombre'
const frase = (s: string | null) => {
  const t = (s ?? '').replaceAll('_', ' ').trim()
  return t && t[0].toUpperCase() + t.slice(1)
}

export default function ActividadPage() {
  const tenantId = useTenantId()
  const ficha = useFicha()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [personas, setPersonas] = useState<{ id: string; full_name: string }[]>([])
  const [hechos, setHechos] = useState<Hecho[]>([])
  const [persona, setPersona] = useState('all')
  const [tipo, setTipo] = useState<Tipo | 'todo'>('todo')
  const [tope, setTope] = useState(PAGINA)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const sb = createClient()
      const corta = signal ?? new AbortController().signal
      const [us, altas, citas, ventas, notas, manuales] = await Promise.all([
        tenantUsersQuery(sb, tenantId, 'id, full_name').order('full_name'),
        sb
          .from('appointments')
          .select('id, created_at, appointment_datetime, setter_id, contact_id, contacts(full_name)')
          .eq('tenant_id', tenantId)
          .not('setter_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(300)
          .abortSignal(corta),
        sb
          .from('appointments')
          .select('id, appointment_datetime, status, closer_id, contact_id, contacts(full_name)')
          .eq('tenant_id', tenantId)
          .not('closer_id', 'is', null)
          .lte('appointment_datetime', new Date().toISOString())
          .order('appointment_datetime', { ascending: false })
          .limit(300)
          .abortSignal(corta),
        sb
          .from('sales')
          .select('id, sale_date, gross_amount, closer_id, setter_id, contact_id, contacts(full_name)')
          .eq('tenant_id', tenantId)
          .in('status', ['active', 'partial_refund'])
          .order('sale_date', { ascending: false })
          .limit(200)
          .abortSignal(corta),
        sb
          .from('contact_notes')
          .select('id, created_at, note, author_id, contact_id, contacts(full_name)')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .limit(200)
          .abortSignal(corta),
        sb
          .from('activities')
          .select('id, activity_datetime, type, result, notes, person_id, contact_id, contacts(full_name)')
          .eq('tenant_id', tenantId)
          .order('activity_datetime', { ascending: false })
          .limit(200)
          .abortSignal(corta),
      ])
      if (signal?.aborted) return
      const lista: Hecho[] = [
        ...(altas.data ?? []).map((a) => ({
          id: `agenda-${a.id}`,
          persona: a.setter_id,
          fecha: a.created_at,
          tipo: 'agenda' as const,
          que: 'Agendó una llamada',
          detalle: `Para el ${formatDateTime(a.appointment_datetime)}`,
          contactId: a.contact_id,
          contacto: nombreDe(a.contacts as Relacion),
        })),
        ...(citas.data ?? []).map((a) => ({
          id: `cita-${a.id}`,
          persona: a.closer_id,
          fecha: a.appointment_datetime,
          tipo: 'llamada' as const,
          que: 'Tenía una llamada',
          detalle: STATUS_LABELS[a.status as AppointmentStatus] ?? frase(a.status),
          contactId: a.contact_id,
          contacto: nombreDe(a.contacts as Relacion),
        })),
        ...(ventas.data ?? []).map((v) => ({
          id: `venta-${v.id}`,
          persona: v.closer_id || v.setter_id,
          fecha: v.sale_date,
          soloDia: true,
          tipo: 'venta' as const,
          que: 'Cerró una venta',
          detalle: formatCurrency(Number(v.gross_amount) || 0),
          contactId: v.contact_id,
          contacto: nombreDe(v.contacts as Relacion),
        })),
        ...(notas.data ?? []).map((n) => ({
          id: `nota-${n.id}`,
          persona: n.author_id,
          fecha: n.created_at,
          tipo: 'nota' as const,
          que: 'Dejó una nota',
          detalle: String(n.note ?? ''),
          contactId: n.contact_id,
          contacto: nombreDe(n.contacts as Relacion),
        })),
        ...(manuales.data ?? []).map((m) => ({
          id: `manual-${m.id}`,
          persona: m.person_id,
          fecha: m.activity_datetime,
          tipo: 'llamada' as const,
          que: m.type === 'llamada' ? 'Llamó' : frase(m.type) || 'Registró una actividad',
          detalle: frase(m.result) || m.notes || '',
          contactId: m.contact_id,
          contacto: nombreDe(m.contacts as Relacion),
        })),
      ]
      setHechos(lista.sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()))
      setPersonas((us.data as unknown as { id: string; full_name: string }[]) ?? [])
      setError([us, altas, citas, ventas, notas, manuales].some((r) => r.error))
      setLoading(false)
    },
    [tenantId]
  )
  useEffect(() => {
    const ac = new AbortController()
    void load(ac.signal)
    return () => ac.abort()
  }, [load])

  const nombres = useMemo(() => new Map(personas.map((p) => [p.id, p.full_name])), [personas])
  const semana = useMemo(() => {
    const desde = Date.now() - SEMANA
    const cuenta = new Map<string, number>()
    for (const h of hechos)
      if (h.persona && new Date(h.fecha).getTime() >= desde) cuenta.set(h.persona, (cuenta.get(h.persona) ?? 0) + 1)
    // Solo quien tiene algo registrado: una cuenta de dirección a cero no dice nada.
    return [...new Set(hechos.map((h) => h.persona).filter((x): x is string => !!x && nombres.has(x)))]
      .map((id) => ({ id, nombre: nombres.get(id)!, n: cuenta.get(id) ?? 0 }))
      .sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre))
  }, [hechos, nombres])
  const maximo = Math.max(1, ...semana.map((s) => s.n))
  const parados = semana.filter((s) => s.n === 0)

  const dePersona = persona === 'all' ? hechos : hechos.filter((h) => h.persona === persona)
  const filtrados = tipo === 'todo' ? dePersona : dePersona.filter((h) => h.tipo === tipo)
  const opciones = [
    { key: 'todo' as const, label: 'Todo', n: dePersona.length },
    ...TIPOS.map((t) => ({ ...t, n: dePersona.filter((h) => h.tipo === t.key).length })),
  ]

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Actividad del equipo</h1>
        <p className="mt-1 text-sm text-muted-foreground">Quién se ha movido esta semana y qué ha hecho</p>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se ha podido cargar toda la actividad"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            Lo que ves puede estar incompleto.
          </Aviso>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-96" />
      ) : hechos.length === 0 ? (
        !error && (
          <PrimerPaso titulo="Aún no hay actividad">
            Cuando el equipo agende, llame, venda o deje notas, lo verás aquí por orden.
          </PrimerPaso>
        )
      ) : (
        <>
          {semana.length > 0 && (
            <Tarjeta titulo="Últimos 7 días" nota="Agendas, llamadas, ventas y notas de cada persona">
              <ul className="mt-4 grid gap-x-10 gap-y-3 lg:grid-cols-2">
                {semana
                  .filter((s) => s.n > 0)
                  .slice(0, 10)
                  .map((s) => (
                    <BarraFila key={s.id} etiqueta={s.nombre} pct={(s.n / maximo) * 100}>
                      <span className="font-medium text-foreground">{s.n}</span>
                    </BarraFila>
                  ))}
              </ul>
              {parados.length > 0 && (
                <p className="mt-4 text-sm text-muted-foreground">
                  Sin nada registrado esta semana: {parados.map((p) => p.nombre).join(', ')}.
                </p>
              )}
            </Tarjeta>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Chips
              etiqueta="Filtrar por tipo"
              opciones={opciones}
              valor={tipo}
              onCambio={(v) => {
                setTipo(v)
                setTope(PAGINA)
              }}
            />
            <Select
              value={persona}
              onValueChange={(v) => {
                setPersona(v)
                setTope(PAGINA)
              }}
            >
              <SelectTrigger className="w-full sm:ml-auto sm:w-56" aria-label="Persona del equipo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todo el equipo</SelectItem>
                {personas.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Tabla columnas={['Quién', 'Qué hizo', 'Con quién', 'Cuándo']} minimo="min-w-[760px]">
            {!filtrados.length && <FilaVacia columnas={4}>Nada registrado con estos filtros.</FilaVacia>}
            {filtrados.slice(0, tope).map((h) => (
              <FilaFicha key={h.id} href={ficha(h.contactId, 'timeline')}>
                <td className="max-w-48 truncate p-3 font-medium">
                  {(h.persona && nombres.get(h.persona)) || 'Sin asignar'}
                </td>
                <td className="max-w-72 p-3">
                  <Persona href={null} nombre={<span className="font-normal">{h.que}</span>} detalle={h.detalle} />
                </td>
                <td className="max-w-56 p-3">
                  <Persona href={ficha(h.contactId, 'timeline')} nombre={h.contacto} />
                </td>
                <td className="whitespace-nowrap p-3 text-muted-foreground">
                  {h.soloDia ? formatDate(h.fecha) : formatDateTime(h.fecha)}
                </td>
              </FilaFicha>
            ))}
          </Tabla>
          {filtrados.length > tope && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => setTope((t) => t + PAGINA)}>
                Ver más
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
