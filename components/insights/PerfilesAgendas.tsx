'use client'

import { useEffect, useMemo, useState } from 'react'
import { InfoHint } from '@/components/ui/info-hint'
import { Skeleton } from '@/components/ui/skeleton'
import type { FuenteDicho, Senal } from '@/lib/insights/perfiles'
import type { CitaPedida, RespuestaPerfiles } from '@/lib/insights/perfiles-datos'
import { useTenant } from '@/lib/tenant-context'
import { pedir } from '@/lib/ui/pedir'
import { formatNumber, formatPercent } from '@/lib/utils'

const DE: Record<FuenteDicho, string> = { formulario: 'formulario', chat: 'chat', llamada: 'llamada' }

type Grupo = { titulo: string; personas: number; base: number; nota?: string; senales: Senal[]; alReves?: boolean }

/** Una línea por rasgo; la pregunta, la frase y las cuentas salen al abrirla. */
function Linea({ s, alReves }: { s: Senal; alReves?: boolean }) {
  // En «no compran» y «no asisten» el porcentaje es el de quienes acabaron en ese grupo.
  const n = alReves ? s.personas - s.exitos : s.exitos
  const pct = alReves ? 100 - s.pct : s.pct
  const resto = alReves ? 100 - s.restoPct : s.restoPct
  const fuentes = (Object.keys(DE) as FuenteDicho[]).filter((f) => s.fuentes[f] > 0)
  return (
    <li>
      <details className="group">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-3 rounded px-1 text-sm hover:bg-muted [&::-webkit-details-marker]:hidden">
          <span className="line-clamp-2 min-w-0 group-open:line-clamp-none" title={s.texto}>
            {s.texto}
            {s.certeza === 'pista' && <span className="ml-1.5 text-2xs text-muted-foreground">Pista</span>}
          </span>
          <span className="shrink-0 tabular-nums">
            <span className="font-semibold">{formatPercent(pct, 0)}</span>{' '}
            <span className="text-xs text-muted-foreground">vs {formatPercent(resto, 0)}</span>
          </span>
        </summary>
        <div className="space-y-1 px-1 pb-2 text-xs text-muted-foreground">
          {s.pregunta && <p>{s.pregunta}</p>}
          {s.cita && <p className="italic">«{s.cita}»</p>}
          <p>
            {formatNumber(n)} de {formatNumber(s.personas)} personas. El resto: {formatPercent(resto, 0)} de{' '}
            {formatNumber(s.restoPersonas)}.
            {!s.pregunta && ` Lo dicen en: ${fuentes.map((f) => `${DE[f]} ${formatNumber(s.fuentes[f])}`).join(', ')}.`}
          </p>
        </div>
      </details>
    </li>
  )
}

function Tarjeta({ titulo, personas, base, nota, senales, alReves }: Grupo) {
  return (
    <div className="dashboard-card p-4">
      <h3 className="text-sm text-muted-foreground">{titulo}</h3>
      <p className="text-xl font-semibold tabular-nums">
        {formatNumber(personas)}{' '}
        <span className="text-xs font-normal text-muted-foreground">
          {base > 0 && formatPercent((personas / base) * 100, 0)}
          {nota && ` ${nota}`}
        </span>
      </p>
      {senales.length > 0 ? (
        <ul className="-mx-1 mt-2">
          {senales.map((s) => (
            <Linea key={`${s.pregunta}-${s.texto}`} s={s} alReves={alReves} />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">Nada los distingue todavía con seguridad.</p>
      )}
    </div>
  )
}

/** Qué tienen en común quienes asisten y quienes compran, de las citas que hay filtradas en pantalla. */
export function PerfilesAgendas({ citas }: { citas: readonly CitaPedida[] }) {
  const tenant = useTenant()
  const clave = useMemo(
    () =>
      JSON.stringify(
        citas.map(({ id, fuente, campana }) => ({ id, fuente, campana })).sort((a, b) => a.id.localeCompare(b.id))
      ),
    [citas]
  )
  const vacio = citas.length === 0
  const [datos, setDatos] = useState<RespuestaPerfiles | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    setDatos(null)
    setError(null)
    if (vacio) return
    const cancelar = new AbortController()
    // Cambiar de filtro varias veces seguidas pide una sola vez.
    const espera = setTimeout(async () => {
      const r = await pedir<RespuestaPerfiles>(`/api/${tenant}/evergreen/insights/perfiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: `{"citas":${clave}}`,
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
  }, [clave, vacio, tenant, intento])

  if (vacio) return null
  const { cobertura: c, llamadasPendientes: p, ambas } = datos ?? {}
  const pendientes = p
    ? [
        p.porLeer > 0 && `${formatNumber(p.porLeer)} llamadas por leer (se leen por tandas al abrir esta pantalla)`,
        p.sinAnalizar > 0 && `${formatNumber(p.sinAnalizar)} llamadas aún sin analizar`,
        p.sinHablante > 0 && `${formatNumber(p.sinHablante)} llamadas donde no se distingue quién habla`,
      ].filter(Boolean)
    : []

  const grupos: Grupo[] = datos
    ? [
        {
          titulo: 'Compran',
          personas: datos.grupos.compran,
          base: datos.compra.base,
          nota: 'de quienes asisten',
          senales: datos.compra.mas,
        },
        {
          titulo: 'Asisten y no compran',
          personas: datos.grupos.asistenSinComprar,
          base: datos.compra.base,
          nota: 'de quienes asisten',
          senales: datos.compra.menos,
          alReves: true,
        },
        {
          titulo: 'Asisten',
          personas: datos.compra.base,
          base: datos.asistencia.base,
          nota: 'de quienes tienen resultado',
          senales: datos.asistencia.mas,
        },
        {
          titulo: 'No asisten nunca',
          personas: datos.grupos.noAsisten,
          base: datos.asistencia.base,
          nota:
            datos.grupos.noAsistenVariasCitas > 0
              ? `· ${formatNumber(datos.grupos.noAsistenVariasCitas)} con 2 faltas o más`
              : undefined,
          senales: datos.asistencia.menos,
          alReves: true,
        },
      ]
    : []

  return (
    <section aria-label="Quién asiste y quién compra" className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          Quién asiste y quién compra
          <InfoHint text="Recuento de lo que cada persona contestó en el formulario, escribió en el chat y dijo en la llamada, más la fuente, la campaña y la fecha de su cita. Sin IA. Solo aparece lo que comparten 20 personas o más y que difícilmente es casualidad: menos de 1 entre 100, o menos de 5 entre 100 si pone «Pista». Es una coincidencia, no la causa." />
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
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-40" />
          ))}
        </div>
      ) : (
        <>
          {ambas && ambas.personas > 0 && (
            <p className="dashboard-card px-4 py-3 text-sm">
              <span className="text-muted-foreground">Mejor perfil: </span>
              <span className="font-medium">{ambas.rasgos.join(' + ')}</span>
              <span className="text-muted-foreground">
                {ambas.personas < 20
                  ? ` · ${formatNumber(ambas.personas)} personas, pocas para dar un porcentaje`
                  : ` · de ${formatNumber(ambas.personas)} personas asisten ${formatNumber(ambas.asisten)} y compran ${formatNumber(ambas.compran)}`}
              </span>
            </p>
          )}
          <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {grupos.map((g) => (
              <Tarjeta key={g.titulo} {...g} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
