'use client'

import { useEffect, useMemo, useState } from 'react'
import { InfoHint } from '@/components/ui/info-hint'
import { Skeleton } from '@/components/ui/skeleton'
import type { FuenteDicho, Senal } from '@/lib/insights/perfiles'
import type { RespuestaPerfiles } from '@/lib/insights/perfiles-datos'
import { useTenant } from '@/lib/tenant-context'
import { pedir } from '@/lib/ui/pedir'
import { formatNumber, formatPercent } from '@/lib/utils'

const DE: Record<FuenteDicho, string> = { formulario: 'formulario', chat: 'chat', llamada: 'llamada' }

function Linea({ s }: { s: Senal }) {
  const fuentes = (Object.keys(DE) as FuenteDicho[]).filter((f) => s.fuentes[f] > 0)
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">
          {s.texto}
          {s.certeza === 'pista' && (
            <span className="ml-2 rounded border border-border px-1.5 py-0.5 text-2xs font-normal text-muted-foreground">
              Pista
            </span>
          )}
        </p>
        {s.pregunta && <p className="text-xs text-muted-foreground">{s.pregunta}</p>}
        {s.cita && <p className="mt-1 text-xs italic text-muted-foreground">«{s.cita}»</p>}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-lg font-semibold tabular-nums text-foreground">{formatPercent(s.pct, 0)}</p>
        <p className="text-xs tabular-nums text-muted-foreground">
          {formatNumber(s.exitos)} de {formatNumber(s.personas)} · resto {formatPercent(s.restoPct, 0)}
        </p>
        {!s.pregunta && (
          <p className="text-2xs text-muted-foreground">
            {fuentes.map((f) => `${DE[f]} ${formatNumber(s.fuentes[f])}`).join(' · ')}
          </p>
        )}
      </div>
    </li>
  )
}

function Tarjeta({
  titulo,
  base,
  mas,
  menos,
  verbo,
}: {
  titulo: string
  base: string
  mas: Senal[]
  menos: Senal[]
  verbo: string
}) {
  return (
    <div className="dashboard-card p-5">
      <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
      <p className="text-xs text-muted-foreground">{base}</p>
      {mas.length + menos.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Nada de lo que contestan o dicen separa todavía a unos de otros con seguridad.
        </p>
      ) : (
        [
          { nombre: `${verbo} más`, lista: mas },
          { nombre: `${verbo} menos`, lista: menos },
        ].map(
          ({ nombre, lista }) =>
            lista.length > 0 && (
              <div key={nombre} className="mt-4">
                <h4 className="text-xs font-medium text-muted-foreground">{nombre}</h4>
                <ul className="divide-y divide-border">
                  {lista.map((s) => (
                    <Linea key={`${s.pregunta}-${s.texto}`} s={s} />
                  ))}
                </ul>
              </div>
            )
        )
      )}
    </div>
  )
}

/** Qué tienen en común quienes asisten y quienes compran, de las citas que hay filtradas en pantalla. */
export function PerfilesAgendas({ citas }: { citas: readonly { id: string }[] }) {
  const tenant = useTenant()
  const clave = useMemo(
    () =>
      citas
        .map((c) => c.id)
        .sort()
        .join(','),
    [citas]
  )
  const [datos, setDatos] = useState<RespuestaPerfiles | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    setDatos(null)
    setError(null)
    if (!clave) return
    const cancelar = new AbortController()
    // Cambiar de filtro varias veces seguidas pide una sola vez.
    const espera = setTimeout(async () => {
      const r = await pedir<RespuestaPerfiles>(`/api/${tenant}/evergreen/insights/perfiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ citas: clave.split(',') }),
        signal: cancelar.signal,
        timeoutMs: 60_000,
      })
      if (cancelar.signal.aborted) return
      if (r.ok) setDatos(r.data)
      else setError(r.mensaje)
    }, 300)
    return () => {
      clearTimeout(espera)
      cancelar.abort()
    }
  }, [clave, tenant, intento])

  if (!clave) return null
  const { cobertura: c, llamadasPendientes: p, ambas } = datos ?? {}
  const pendientes = p
    ? [
        p.porLeer > 0 && `${formatNumber(p.porLeer)} llamadas por leer (se leen por tandas al abrir esta pantalla)`,
        p.sinAnalizar > 0 && `${formatNumber(p.sinAnalizar)} llamadas aún sin analizar`,
        p.sinHablante > 0 && `${formatNumber(p.sinHablante)} llamadas donde no se distingue quién habla`,
      ].filter(Boolean)
    : []

  return (
    <section aria-label="Quién asiste y quién compra" className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          Quién asiste y quién compra
          <InfoHint text="Recuento de lo que cada persona contestó en el formulario, escribió en el chat y dijo en la llamada. Sin IA. Solo aparece lo que comparten 20 personas o más y que difícilmente es casualidad: menos de 1 entre 100, o menos de 5 entre 100 si pone «Pista». Es una coincidencia, no la causa." />
        </h2>
        {c && (
          <p className="text-xs text-muted-foreground">
            {formatNumber(c.personas)} personas: {formatNumber(c.formulario)} con formulario, {formatNumber(c.llamada)}{' '}
            con llamada leída, {formatNumber(c.chat)} con chat antes de la cita.
            {pendientes.length > 0 && ` Fuera: ${pendientes.join(', ')}.`}
            {datos!.errores.includes('chats') && ' Los chats no se han podido leer.'}
            {datos!.errores.includes('llamadas') && ' Parte de las llamadas no se ha podido leer.'}
          </p>
        )}
      </div>
      {error ? (
        <div role="alert" className="dashboard-card flex flex-wrap items-center gap-3 p-5 text-sm">
          {error}
          <button type="button" className="font-medium underline" onClick={() => setIntento((n) => n + 1)}>
            Reintentar
          </button>
        </div>
      ) : !datos ? (
        <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      ) : (
        <>
          {ambas && ambas.personas > 0 && (
            <div className="dashboard-card p-5">
              <h3 className="text-sm font-semibold text-foreground">Mejor perfil</h3>
              <p className="mt-1 text-sm text-foreground">
                «{ambas.asistencia}» y «{ambas.compra}»
              </p>
              <p className="text-xs text-muted-foreground">
                {ambas.personas < 20
                  ? `Solo ${formatNumber(ambas.personas)} personas cumplen las dos: pocas para dar un porcentaje.`
                  : `${formatNumber(ambas.personas)} personas cumplen las dos: asisten ${formatNumber(ambas.asisten)} y compran ${formatNumber(ambas.compran)}.`}
              </p>
            </div>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Tarjeta
              titulo="Asistencia"
              base={`${formatNumber(datos.asistencia.base)} personas con resultado · asiste el ${formatPercent(datos.asistencia.pct, 0)}`}
              mas={datos.asistencia.mas}
              menos={datos.asistencia.menos}
              verbo="Asisten"
            />
            <Tarjeta
              titulo="Compra"
              base={`${formatNumber(datos.compra.base)} personas que asistieron · compra el ${formatPercent(datos.compra.pct, 0)}`}
              mas={datos.compra.mas}
              menos={datos.compra.menos}
              verbo="Compran"
            />
          </div>
        </>
      )}
    </section>
  )
}
