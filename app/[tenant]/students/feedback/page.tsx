'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { useTenant } from '@/lib/tenant-context'
import { Button } from '@/components/ui/button'
import { FilaFicha, Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, BarraFila, Tarjeta } from '@/components/marketing/graficas'
import { formatNumber, formatPercent } from '@/lib/utils'
import { useFeedback, type RespuestaSinFicha } from '@/components/forms/useFeedback'

const sel = 'rounded-md border border-border bg-card px-2 py-1.5 text-sm text-foreground'

const unDecimal = (n: number) => formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** «2026-11-02» → «Del 2 nov». */
const semana = (lunes: string) =>
  `Del ${new Date(`${lunes}T00:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`

type Contacto = { id: string; full_name: string | null; email: string | null }

// Vincular una respuesta huérfana con su ficha. Se busca por nombre o email (NUNCA se enlaza sola:
// decide una persona) y el PATCH valida que el contacto sea de esta subcuenta.
function AsignarFicha({
  tenantSlug,
  respuesta,
  onClose,
  onVinculada,
}: {
  tenantSlug: string
  respuesta: RespuestaSinFicha
  onClose: () => void
  onVinculada: () => void
}) {
  const [texto, setTexto] = useState(respuesta.email ?? '')
  const [resultados, setResultados] = useState<Contacto[]>([])
  const [buscando, setBuscando] = useState(false)
  const [guardando, setGuardando] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const consulta = texto.trim()
    // Un error de una búsqueda anterior no vale para la siguiente.
    setError('')
    if (consulta.length < 2) {
      setResultados([])
      setBuscando(false)
      return
    }
    const ctl = new AbortController()
    setBuscando(true)
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(
          `/api/${tenantSlug}/evergreen/forms/feedback/contactos?q=${encodeURIComponent(consulta)}`,
          { signal: ctl.signal }
        )
        const j = await r.json().catch(() => ({}))
        if (ctl.signal.aborted) return
        setBuscando(false)
        if (!r.ok) {
          setError(j.error || 'No se pudieron buscar fichas')
          return
        }
        setResultados((j.contactos ?? []) as Contacto[])
      } catch (e) {
        if (ctl.signal.aborted) return
        setBuscando(false)
        setError(e instanceof Error ? e.message : 'No se pudieron buscar fichas')
      }
    }, 300)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [texto, tenantSlug])

  const vincular = async (contactId: string) => {
    setGuardando(contactId)
    setError('')
    try {
      const r = await fetch(`/api/${tenantSlug}/evergreen/forms/${respuesta.form_id}/responses/${respuesta.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact_id: contactId }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(j.error || 'No se pudo vincular')
        return
      }
      onVinculada()
    } catch {
      // Sin esto, un corte de red dejaba `guardando` activo y todos los botones del diálogo deshabilitados.
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando('')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Vincular respuesta con una ficha"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Vincular con una ficha</h2>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              {respuesta.form_name} ·{' '}
              {new Date(respuesta.created_at).toLocaleDateString('es-ES', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">
            Cerrar
          </button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {respuesta.email
            ? 'La respuesta trae este email. Busca su ficha o escribe otro nombre o correo.'
            : 'Esta respuesta no llegó a pedir el email. Busca la ficha por nombre o correo.'}
        </p>
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Nombre o email"
          autoFocus
          className="mt-2 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground"
          aria-label="Buscar contacto"
        />
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        <div className="mt-3 max-h-64 overflow-y-auto">
          {buscando && (
            <p className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando…
            </p>
          )}
          {!buscando && texto.trim().length >= 2 && resultados.length === 0 && (
            <p className="py-2 text-xs text-muted-foreground">Ninguna ficha coincide.</p>
          )}
          {resultados.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => vincular(c.id)}
              disabled={Boolean(guardando)}
              className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
            >
              <span className="text-foreground">{c.full_name || 'Sin nombre'}</span>
              <span className="text-xs text-muted-foreground">
                {guardando === c.id ? 'Vinculando…' : c.email || '—'}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function FeedbackResumenPage() {
  const tenant = useTenant()
  const [days, setDays] = useState('90')
  const [asignar, setAsignar] = useState<RespuestaSinFicha | null>(null)
  const { data, error, recargar } = useFeedback(tenant, days)
  const s = data?.summary
  const bajas = s
    ? Object.entries(s.rating.distribution)
        .filter(([k]) => Number(k) < 4)
        .reduce((a, [, v]) => a + v, 0)
    : 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Feedback de clientes</h1>
          <p className="mt-1 text-sm text-muted-foreground">Qué nota ponen a las clases y si os recomendarían</p>
        </div>
        <select className={sel} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Periodo">
          <option value="30">Últimos 30 días</option>
          <option value="90">Últimos 90 días</option>
          <option value="365">Último año</option>
        </select>
      </div>
      {asignar && (
        <AsignarFicha
          tenantSlug={tenant}
          respuesta={asignar}
          onClose={() => setAsignar(null)}
          onVinculada={() => {
            setAsignar(null)
            recargar()
          }}
        />
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
      {!data && !error && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
        </div>
      )}
      {data && data.forms.length === 0 && (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Aún no hay formularios de feedback. Crea uno desde una plantilla en Marketing › Formularios › Plantillas
          («Feedback de clases en directo», «Feedback de módulos» o «NPS»).
        </p>
      )}
      {s && data && data.forms.length > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Tarjeta
              titulo="Qué nota ponen"
              nota={s.rating.responses === 1 ? '1 valoración' : `${formatNumber(s.rating.responses)} valoraciones`}
            >
              {s.rating.average === null ? (
                <p className="py-14 text-center text-sm text-muted-foreground">Nadie ha puntuado en este periodo.</p>
              ) : (
                <>
                  <p className="mt-3 flex items-baseline gap-2">
                    <span className="text-3xl font-bold tabular-nums tracking-tight">
                      {unDecimal(s.rating.average)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      de 5{bajas > 0 && ` · ${formatPercent((bajas / s.rating.responses) * 100, 0)} por debajo de 4`}
                    </span>
                  </p>
                  <ul className="mt-5 space-y-2.5">
                    {[5, 4, 3, 2, 1].map((n) => {
                      const votos = Number(s.rating.distribution[n] ?? 0)
                      return (
                        <BarraFila
                          key={n}
                          etiqueta={n === 1 ? '1 estrella' : `${n} estrellas`}
                          pct={(votos / s.rating.responses) * 100}
                          apagada={n < 4}
                        >
                          {formatNumber(votos)}
                        </BarraFila>
                      )
                    })}
                  </ul>
                </>
              )}
            </Tarjeta>
            <Tarjeta titulo="¿Nos recomendarían?" nota="NPS, de −100 a 100">
              {s.nps.score === null ? (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  Nadie ha contestado al NPS en este periodo.
                </p>
              ) : (
                <>
                  <p className="mt-3 flex items-baseline gap-2">
                    <span className="text-3xl font-bold tabular-nums tracking-tight">{s.nps.score}</span>
                    <span className="text-sm text-muted-foreground">
                      {s.nps.responses === 1 ? '1 respuesta' : `${formatNumber(s.nps.responses)} respuestas`}
                    </span>
                  </p>
                  <ul className="mt-5 space-y-2.5">
                    {(
                      [
                        ['Sí (9 y 10)', s.nps.promoters],
                        ['Dudan (7 y 8)', s.nps.passives],
                        ['No (0 a 6)', s.nps.detractors],
                      ] as const
                    ).map(([texto, n], i) => (
                      <BarraFila key={texto} etiqueta={texto} pct={(n / s.nps.responses) * 100} apagada={i > 0}>
                        {formatNumber(n)}
                      </BarraFila>
                    ))}
                  </ul>
                </>
              )}
            </Tarjeta>
          </div>
          {data.sinFicha.error && (
            <Aviso
              titulo="No se han podido leer las respuestas sin ficha"
              accion={
                <Button variant="outline" onClick={recargar}>
                  Reintentar
                </Button>
              }
            >
              {data.sinFicha.error}
            </Aviso>
          )}
          {!data.sinFicha.error && data.sinFicha.total > 0 && (
            <section className="space-y-3" aria-labelledby="sin-ficha">
              <h2 id="sin-ficha" className="text-sm font-semibold text-foreground">
                {data.sinFicha.total === 1
                  ? 'Una respuesta no se sabe de quién es'
                  : `${formatNumber(data.sinFicha.total)} respuestas no se sabe de quién son`}
              </h2>
              <Tabla columnas={['Quién', 'Formulario', 'Fecha', 'Nota', '']} minimo="min-w-[640px]">
                {data.sinFicha.rows.map((r) => (
                  <tr key={r.id} className="border-b border-border/50 last:border-0">
                    <td className="p-3">{r.email ?? <span className="text-muted-foreground">Sin correo</span>}</td>
                    <td className="p-3 text-muted-foreground">{r.form_name}</td>
                    <td className="whitespace-nowrap p-3 text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}
                    </td>
                    <td className="p-3 tabular-nums">
                      {r.rating !== null ? `${r.rating} de 5` : r.nps !== null ? `${r.nps} de 10` : '—'}
                    </td>
                    <td className="p-3 text-right">
                      {data.sinFicha.canAssign && (
                        <Button size="sm" variant="outline" onClick={() => setAsignar(r)}>
                          Asignar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </Tabla>
              {data.sinFicha.truncated && (
                <p className="text-xs text-muted-foreground">Se muestran las 50 más recientes.</p>
              )}
            </section>
          )}
          {s.weekly.length > 1 && (
            <Tarjeta titulo="Semana a semana" nota="Nota media, de 1 a 5">
              <ul className="mt-5 space-y-2.5">
                {s.weekly.map((w) => (
                  <BarraFila key={w.week} etiqueta={semana(w.week)} pct={((w.average ?? 0) / 5) * 100}>
                    <span title={w.responses === 1 ? '1 valoración' : `${w.responses} valoraciones`}>
                      {w.average === null ? 'Sin notas' : unDecimal(w.average)}
                    </span>
                  </BarraFila>
                ))}
              </ul>
            </Tarjeta>
          )}
          <section className="space-y-3" aria-labelledby="formularios">
            <h2 id="formularios" className="text-sm font-semibold text-foreground">
              Formularios
            </h2>
            <Tabla columnas={['Formulario', 'Respuestas', 'Nota', 'NPS']} minimo="min-w-[560px]">
              {data.forms.map((f) => {
                const href = `/${tenant}/students/feedback/respuestas?form=${f.id}`
                return (
                  <FilaFicha key={f.id} href={href}>
                    <td className="p-3">
                      <Persona href={href} nombre={f.name} detalle={f.status !== 'published' && 'Borrador'} />
                    </td>
                    <td className="p-3 tabular-nums">{formatNumber(f.responses)}</td>
                    <td className="p-3 tabular-nums">{f.average === null ? '—' : unDecimal(f.average)}</td>
                    <td className="p-3 tabular-nums">{f.nps ?? '—'}</td>
                  </FilaFicha>
                )
              })}
            </Tabla>
          </section>
        </>
      )}
    </div>
  )
}
