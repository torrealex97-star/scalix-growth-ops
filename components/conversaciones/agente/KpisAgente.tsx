'use client'

import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Skeleton } from '@/components/ui/skeleton'
import { ETIQUETA_ORIGEN, proporcion, type DiaEmbudo, type PasosEmbudo } from '@/lib/conversaciones/embudo'
import { pct, SIN_DATOS } from '@/lib/conversaciones/formato-metricas'
import { formatNumber } from '@/lib/utils'
import ImportarDm from './ImportarDm'
import { useEmbudoAgente } from './useEmbudoAgente'

// KPIs del agente, DÍA A DÍA: conversaciones iniciadas → mensajes respondidos → enlace de agenda enviado → agendados
// → ventas. Un hueco se enseña como «Sin datos» (nunca 0). Colores por tokens de la subcuenta (nunca hex) y leyenda con
// texto y total: el color no es el único encoding. La misma serie va debajo como tabla.
const PERIODOS = [7, 30, 90] as const

const CANALES = [
  { valor: '', texto: 'Todos' },
  { valor: 'instagram', texto: 'Instagram' },
  { valor: 'tiktok', texto: 'TikTok' },
] as const

const COLOR_INICIADAS = 'hsl(var(--brand-300) / 0.9)'
const COLOR_RESPONDIDOS = 'hsl(var(--brand-500) / 0.9)'
const COLOR_ENLACES = 'hsl(var(--brand-700) / 0.9)'
const COLOR_AGENDADOS = 'hsl(var(--brand-900) / 0.95)'

const diaCorto = (f: string) =>
  new Date(`${f}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

const num = (v: number | null) => (v === null ? SIN_DATOS : formatNumber(v))
const sumar = (d: readonly DiaEmbudo[], f: (x: DiaEmbudo) => number | null): number | null => {
  let t = 0
  for (const x of d) {
    const v = f(x)
    if (v === null) return null
    t += v
  }
  return t
}

type Serie = { fecha: string; iniciadas: number; respondidos: number; enlaces: number | null; agendados: number | null }

export default function KpisAgente() {
  const [dias, setDias] = useState<(typeof PERIODOS)[number]>(7)
  const [canal, setCanal] = useState('')
  const [version, setVersion] = useState(0)
  const { datos, error } = useEmbudoAgente(dias, canal, version)

  return (
    <section aria-labelledby="kpis-agente" className="dashboard-card space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="kpis-agente" className="text-base font-semibold text-foreground">
            KPIs de setting, día a día
          </h2>
          <p className="text-xs text-muted-foreground">
            De la primera conversación a la agenda y la venta. Horario de Madrid.
          </p>
        </div>
        <ImportarDm onImportado={() => setVersion((v) => v + 1)} />
        <select
          aria-label="Canal"
          value={canal}
          onChange={(e) => setCanal(e.target.value)}
          className="rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
        >
          {CANALES.map((c) => (
            <option key={c.valor} value={c.valor}>
              {c.texto}
            </option>
          ))}
        </select>
        <div role="group" aria-label="Periodo" className="flex gap-1">
          {PERIODOS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={dias === p}
              onClick={() => setDias(p)}
              className={`rounded-md border px-3 py-1 text-xs font-medium ${
                dias === p
                  ? 'border-brand-500 bg-brand-500/15 text-foreground'
                  : 'border-border text-muted-foreground hover:bg-muted/40'
              }`}
            >
              {p} días
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!datos && !error && <Skeleton className="h-64 w-full" />}
      {datos && <Contenido datos={datos} />}
    </section>
  )
}

function Contenido({ datos }: { datos: NonNullable<ReturnType<typeof useEmbudoAgente>['datos']> }) {
  const { dias: serieDias, embudo, porOrigen, publicaciones } = datos
  const respondidos = sumar(serieDias, (d) => d.respondidosIA + d.respondidosEquipo)
  const totalIA = sumar(serieDias, (d) => d.respondidosIA)
  const totalEquipo = sumar(serieDias, (d) => d.respondidosEquipo)
  const sinClasificar = porOrigen.find((o) => o.origen === 'apertura')?.iniciadas ?? 0

  const tarjetas: { titulo: string; valor: number | null; sobre: number | null; ayuda: string }[] = [
    {
      titulo: 'Conversaciones iniciadas',
      valor: embudo.iniciadas,
      sobre: null,
      ayuda: 'Personas con su primera conversación en el periodo',
    },
    {
      titulo: 'Mensajes respondidos',
      valor: respondidos,
      sobre: null,
      ayuda: `IA ${num(totalIA)} · equipo ${num(totalEquipo)}`,
    },
    {
      titulo: 'Cualificadas',
      valor: embudo.cualificadas,
      sobre: embudo.iniciadas,
      ayuda: 'con la etiqueta «cualificada»',
    },
    {
      titulo: 'Enlace de agenda enviado',
      valor: embudo.conEnlace,
      sobre: embudo.iniciadas,
      ayuda: '% de las iniciadas',
    },
    { titulo: 'Agendados', valor: embudo.agendadas, sobre: embudo.iniciadas, ayuda: '% de las iniciadas' },
    {
      titulo: 'Ventas',
      valor: embudo.ventas,
      sobre: embudo.iniciadas,
      ayuda: '% de las iniciadas · importe en Finanzas',
    },
  ]

  const grafica: Serie[] = serieDias.map((d) => ({
    fecha: d.fecha,
    iniciadas: d.iniciadas,
    respondidos: d.respondidosIA + d.respondidosEquipo,
    enlaces: d.enlaces,
    agendados: d.agendados,
  }))

  return (
    <div className="space-y-5">
      {datos.parcial && (
        <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-foreground">
          Hay más actividad de la que se carga de una vez: estas cifras pueden quedarse cortas. Prueba con un periodo
          más corto.
        </p>
      )}
      {datos.sinEnlaceAgenda && (
        <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-foreground">
          «Enlace de agenda enviado» solo cuenta los enlaces personales de setter y closer: pon tu enlace general de
          agenda en el guion del agente (sección «Prompt y guion») para contarlo también.
        </p>
      )}

      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {tarjetas.map((t) => (
          <li key={t.titulo} className="rounded-lg border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">{t.titulo}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{num(t.valor)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t.sobre !== null && t.valor !== null ? `${pct(proporcion(t.valor, t.sobre), 0)} · ` : ''}
              {t.ayuda}
            </p>
          </li>
        ))}
      </ul>

      <div>
        <p className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Leyenda color={COLOR_INICIADAS} texto={`Iniciadas: ${num(embudo.iniciadas)}`} />
          <Leyenda color={COLOR_RESPONDIDOS} texto={`Respondidos: ${num(respondidos)}`} />
          <Leyenda color={COLOR_ENLACES} texto={`Enlace enviado: ${num(embudo.conEnlace)}`} />
          <Leyenda color={COLOR_AGENDADOS} texto={`Agendados: ${num(embudo.agendadas)}`} />
        </p>
        <div className="h-56" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={grafica} margin={{ top: 4, right: 8, bottom: 0, left: -16 }} barGap={1}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="fecha"
                tickFormatter={diaCorto}
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                tickLine={false}
                axisLine={false}
                minTickGap={16}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{ fill: 'hsl(var(--muted) / 0.5)' }}
                labelFormatter={(f) => diaCorto(String(f))}
                formatter={(v, nombre) => [formatNumber(Number(v)), String(nombre)]}
                contentStyle={{
                  background: 'hsl(var(--card))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: 8,
                  fontSize: 12,
                  color: 'hsl(var(--foreground))',
                }}
              />
              <Bar dataKey="iniciadas" name="Iniciadas" fill={COLOR_INICIADAS} radius={[3, 3, 0, 0]} maxBarSize={14} />
              <Bar
                dataKey="respondidos"
                name="Respondidos"
                fill={COLOR_RESPONDIDOS}
                radius={[3, 3, 0, 0]}
                maxBarSize={14}
              />
              <Bar dataKey="enlaces" name="Enlace enviado" fill={COLOR_ENLACES} radius={[3, 3, 0, 0]} maxBarSize={14} />
              <Bar dataKey="agendados" name="Agendados" fill={COLOR_AGENDADOS} radius={[3, 3, 0, 0]} maxBarSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-foreground">Del primer mensaje a la venta, por origen</h3>
        <p className="mb-2 text-xs text-muted-foreground">
          Cada paso es un % de las iniciadas de ese origen. Los pasos no van anidados: alguien puede agendar sin que
          hayamos mandado el enlace por aquí.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Origen</th>
                {COLUMNAS.map((c) => (
                  <th key={c.clave} className="px-2 py-1.5 text-right font-medium">
                    {c.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[{ origen: null, ...embudo }, ...porOrigen].map((f) => (
                <tr key={f.origen ?? 'total'} className="border-b border-border/60">
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium text-foreground">
                    {f.origen ? ETIQUETA_ORIGEN[f.origen] : 'Total'}
                  </th>
                  {COLUMNAS.map((c) => {
                    const v = f[c.clave]
                    return (
                      <td key={c.clave} className="px-2 py-1.5 text-right tabular-nums">
                        {num(v)}
                        {c.clave !== 'iniciadas' && v !== null && f.iniciadas > 0 && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            {pct(proporcion(v, f.iniciadas), 0)}
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sinClasificar > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {formatNumber(sinClasificar)} conversaciones sin clasificar: las abrimos nosotros y el flujo de GHL no dijo
            de dónde venían. Para separar «responde a un comentario» de «seguidor al que se abre», el flujo de GHL tiene
            que mandar el campo <code className="rounded bg-muted px-1">origen</code> (comentario, seguidor o privado).
          </p>
        )}
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-foreground">Rendimiento por publicación</h3>
        <p className="mb-2 text-xs text-muted-foreground">
          Qué publicaciones traen conversaciones, agendas y ventas. Cada paso es un % de las iniciadas por esa
          publicación en el periodo.
        </p>
        {publicaciones.filas.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
            Todavía no hay conversaciones con publicación. Para medirlas, el flujo de GHL tiene que mandar el campo{' '}
            <code className="rounded bg-muted px-1">publicacion</code> (el enlace o el nombre del post que comentó la
            persona) en el webhook de mensajes.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-1.5 pr-3 font-medium">Publicación</th>
                  {COLUMNAS.map((c) => (
                    <th key={c.clave} className="px-2 py-1.5 text-right font-medium">
                      {c.titulo}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {publicaciones.filas.map((f) => (
                  <tr key={f.publicacion} className="border-b border-border/60">
                    <th scope="row" className="max-w-[260px] py-1.5 pr-3 text-left font-medium text-foreground">
                      <EtiquetaPublicacion valor={f.publicacion} />
                    </th>
                    {COLUMNAS.map((c) => {
                      const v = f[c.clave]
                      return (
                        <td key={c.clave} className="px-2 py-1.5 text-right tabular-nums">
                          {num(v)}
                          {c.clave !== 'iniciadas' && v !== null && f.iniciadas > 0 && (
                            <span className="ml-1 text-xs text-muted-foreground">
                              {pct(proporcion(v, f.iniciadas), 0)}
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(publicaciones.sinPublicacion > 0 || publicaciones.total > publicaciones.filas.length) && (
          <p className="mt-2 text-xs text-muted-foreground">
            {publicaciones.sinPublicacion > 0 &&
              `${formatNumber(publicaciones.sinPublicacion)} personas iniciadas sin publicación declarada. `}
            {publicaciones.total > publicaciones.filas.length &&
              `Se muestran las ${formatNumber(publicaciones.filas.length)} con más conversaciones de ${formatNumber(publicaciones.total)}.`}
          </p>
        )}
      </div>

      <details className="rounded-lg border border-border">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-foreground">Tabla día a día</summary>
        <div className="overflow-x-auto px-3 pb-3">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Día</th>
                <th className="px-2 py-1.5 text-right font-medium">Iniciadas</th>
                <th className="px-2 py-1.5 text-right font-medium">Mensajes del lead</th>
                <th className="px-2 py-1.5 text-right font-medium">Resp. IA</th>
                <th className="px-2 py-1.5 text-right font-medium">Resp. equipo</th>
                <th className="px-2 py-1.5 text-right font-medium">Enlace</th>
                <th className="px-2 py-1.5 text-right font-medium">Agendados</th>
                <th className="px-2 py-1.5 text-right font-medium">Ventas</th>
              </tr>
            </thead>
            <tbody>
              {[...serieDias].reverse().map((d) => (
                <tr key={d.fecha} className="border-b border-border/60">
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium text-foreground">
                    {diaCorto(d.fecha)}
                  </th>
                  <Celda v={d.iniciadas} />
                  <Celda v={d.mensajesLead} />
                  <Celda v={d.respondidosIA} />
                  <Celda v={d.respondidosEquipo} />
                  <Celda v={d.enlaces} />
                  <Celda v={d.agendados} />
                  <Celda v={d.ventas} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <p className="text-xs text-muted-foreground">
        Fuente: conversaciones de GHL y citas/ventas de Scalix · cohorte: personas cuya primera conversación cae en el
        periodo · [D] dato, sin estimaciones. «Agendado» y «venta» son recuentos de personas; los importes y el cobrado
        están en Finanzas. «% de las iniciadas» no es la «Tasa de agenda» canónica (agendas / leads cualificados).
      </p>
    </div>
  )
}

const COLUMNAS: { clave: keyof PasosEmbudo; titulo: string }[] = [
  { clave: 'iniciadas', titulo: 'Iniciadas' },
  { clave: 'leadEscribio', titulo: 'Escribió' },
  { clave: 'atendidas', titulo: 'Atendidas' },
  { clave: 'continuaron', titulo: 'Siguió (2+)' },
  { clave: 'cualificadas', titulo: 'Cualificadas' },
  { clave: 'conEnlace', titulo: 'Enlace' },
  { clave: 'agendadas', titulo: 'Agendadas' },
  { clave: 'ventas', titulo: 'Ventas' },
]

/** Un enlace de publicación se enseña como dominio + ruta y se abre en otra pestaña; un nombre se enseña tal cual. */
function EtiquetaPublicacion({ valor }: { valor: string }) {
  if (!valor.startsWith('https://')) return <span className="block truncate">{valor}</span>
  const corto = valor.replace(/^https:\/\/(www\.)?/, '')
  return (
    <a
      href={valor}
      target="_blank"
      rel="noopener noreferrer"
      className="block truncate underline-offset-2 hover:underline"
      title={valor}
    >
      {corto}
    </a>
  )
}

function Celda({ v }: { v: number | null }) {
  return <td className="px-2 py-1.5 text-right tabular-nums">{num(v)}</td>
}

function Leyenda({ color, texto }: { color: string; texto: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {texto}
    </span>
  )
}
